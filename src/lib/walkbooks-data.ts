/**
 * File-to-walkbook (W1), the database half. Staff bring an authorized file
 * (every column is stored for 30 days, never shown to workers: src/lib/walkbooks.ts), cut its addresses into
 * numbered walkbooks on a job, and hand each book to a worker hired on that
 * job. Who holds a book is append-only history (WalkbookAssignment): a new
 * row each time it changes hands or is taken back; the newest row is who
 * holds it now.
 *
 * Lock order: the file (cutting, splitting, joining, deleting), then the
 * job's walkbooks (cutting, splitting, joining), then a walkbook (assigning,
 * splitting; joining takes both, lower id first), then the engagement it
 * is handed to (`walkbook-worker:`).
 * Locks are keyed on ids as the database returns them (lower case), never
 * as they arrived, so "ABC…" and "abc…" can't take two different locks.
 *
 * Callers own authorization: `Staff` is trusted as given. The server actions
 * (src/app/jobs/[jobId]/walkbooks/actions.ts) build it from requireArea("field").
 */
import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addressSql, withVoterData } from "@/lib/voter-data-guard";
import { boundsOf, GEOCODE_CHUNK, geocodeAddresses, insideRing, type GeocodePoint, type GeocodeRow } from "@/lib/census";
import { readTurf, type TurfPolygon } from "@/lib/field-day";
import { canScheduleShift, readDisclosure, UUID_RE } from "@/lib/jobs";
import { loadJobProgress, loadStopStates } from "@/lib/stop-outcomes-data";
import { flat, HIRED, holders, STOP_SELECT } from "@/lib/walkbook-shared";

import { UNVISITED } from "@/lib/stop-outcomes";

import { PARTIES_AT_DOOR, PARTY_FILTERS, partyLabel, partySideFor, partyVerdict, type PartyFilter, type PartySide, bookName, HAND_OUT_AT_ONCE, bookSizes, cutBooks, readCutPlan, MAX_STOPS_PER_BOOK, handOutPlan, stranded, NEEDS_STATE_ACK, readAddressFile, type AddressFile, RETENTION_DAYS, validateImportMeta, walkOrderByMap } from "@/lib/walkbooks";

type Tx = Prisma.TransactionClient;
type Fail = { ok: false; reason: string; errors?: Record<string, string> };
export type Staff = { profileId: string; orgId: string };

const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
/** The same lock, shared: waits for a cut, deletion or edit holding it, but not for another reader (a cut's preview). */
const lockShared = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${key}))`;
/** Confirmed workers: hired on the job (accepted offer or instant claim). */
/** Walkbook.number's ceiling in the database (Walkbook_number). */
const MAX_BOOK_NUMBER = 100_000;
/** Imports listed on a job's walkbook page. */
const IMPORTS_SHOWN = 50;

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/**
 * Stores an authorized file for the organization: each row's address, its
 * source record ID and every other column (names, party, vote history: the
 * most sensitive data in the system, which never leaves the importer, the
 * purge and the staff export). `meta` is what the uploader states: where the
 * file came from, what it is for, its license, and that they are authorized
 * to use it. The names and addresses are deleted 30 days later, or sooner.
 */
/** The importer writes every column of the file: it is one of the three places allowed to touch them (voter-data-guard). */
export function importAddresses(...a: Parameters<typeof importAddressesInScope>): ReturnType<typeof importAddressesInScope> {
  return withVoterData("importer", () => importAddressesInScope(...a));
}
async function importAddressesInScope(actor: Staff, meta: Record<string, unknown>, text: string, now = new Date()): Promise<{ ok: true; importId: string; kept: number; skipped: number; partyColumn: string | null; partyCounts: AddressFile["partyCounts"] } | Fail> {
  const m = validateImportMeta(meta);
  if (!m.ok) return { ok: false, reason: "Fix the highlighted fields.", errors: m.errors };
  const read = readAddressFile(text);
  if (!read.ok) return { ok: false, reason: read.reason, errors: { file: read.reason } };
  const { file } = read;
  // Arizona restricts voter-list data online (A.R.S. 16-168): a file with Arizona addresses needs its own acknowledgement.
  if (file.states.some((st) => (NEEDS_STATE_ACK as readonly string[]).includes(st)) && meta.ackAZ !== "on") {
    return { ok: false, reason: "Fix the highlighted fields.", errors: { ackAZ: "This file has Arizona addresses: confirm you may upload it here." } };
  }
  try {
  return await db().$transaction(
    async (tx) => {
      const imp = await tx.addressImport.create({
        data: {
          orgId: actor.orgId,
          uploadedById: actor.profileId,
          ...m.value,
          deleteAfter: new Date(now.getTime() + RETENTION_DAYS * 86_400_000),
          rowCount: file.rowCount,
          keptCount: file.rows.length,
          // Already cleaned and capped by mapColumns (names at most 100 characters; at most 200 of them plus a "+N more").
          droppedColumns: file.dropped,
          createdAt: now,
        },
      });
      await tx.importedAddress.createMany({
        data: file.rows.map((r) => ({
          importId: imp.id,
          rowNumber: r.rowNumber,
          line1: r.line1,
          unit: r.unit,
          city: r.city,
          state: r.state,
          zip: r.zip,
          lat: r.lat,
          lng: r.lng,
          sourceRecordId: r.sourceRecordId,
          sourceData: r.sourceData ?? Prisma.DbNull,
        })),
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.profileId,
          action: "address_import.created",
          entityType: "AddressImport",
          entityId: imp.id,
          // The uploader confirmed their organization is authorized to use the file for the stated purpose.
          metadata: { rowCount: file.rowCount, kept: file.rows.length, skipped: file.skipped.length, droppedColumns: file.dropped.length, storedColumns: file.storedColumns.length, recordIdColumn: !!file.recordIdColumn, sourceSystem: m.value.sourceSystem, states: file.states, authorized: true },
          createdAt: now,
        },
      });
      return { ok: true as const, importId: imp.id, kept: file.rows.length, skipped: file.skipped.length, partyColumn: file.partyColumn ?? null, partyCounts: file.partyCounts ?? null };
    },
    { timeout: 30_000 }
  );
  } catch (e) {
    // A database refusal can quote the failing row (names, phone numbers, party) in its message. That text must never reach a log or an error report, so only its code does, and the person is told nothing was saved.
    console.error("[turfcut] address import failed", e instanceof Prisma.PrismaClientKnownRequestError ? e.code : "error");
    return { ok: false, reason: "The file couldn't be saved, so nothing was imported. Check it and try again." };
  }
}

// ---------------------------------------------------------------------------
// Cut
// ---------------------------------------------------------------------------

/**
 * Address `a` is not on one of the job's walkbooks as a door: the same first
 * line and unit (ignoring case) and ZIP, from this file or another. An
 * address's own stop always matches itself, so no separate id test. Plain
 * equalities only: an OR here stops Postgres hashing the comparison (38 s at
 * 10,000 stops). The one definition of a repeat; the cut and the counts use it.
 */
const notOnJob = (jobId: string) => Prisma.sql`NOT EXISTS (
  SELECT 1 FROM "public"."WalkbookStop" s
  JOIN "public"."Walkbook" w ON w."id" = s."walkbookId"
  JOIN "public"."ImportedAddress" b ON b."id" = s."addressId"
  WHERE w."jobId" = ${jobId}::uuid
    AND b."zip" = a."zip" AND upper(b."line1") = upper(a."line1") AND upper(coalesce(b."unit", '')) = upper(coalesce(a."unit", '')))`;

type Door = { id: string; line1: string; unit: string | null; zip: string; lat: number | null; lng: number | null };

/** What a cut would take from a file, and why the rest stays: the one rule shared by the preview and the cut. */
type Picked = {
  /** The doors the cut takes, in no order yet. */
  free: Door[];
  /** Doors of the file left out because the same door is already on one of the job's walkbooks (inside the area, with one). */
  booked: number;
  /** Doors of the file not yet on a walkbook that have no map point: with an area they can't be said to be inside it and stay; with none they are cut, but not drawn. */
  noPoint: number;
  /** Doors of the file not yet on a walkbook whose map point is outside the area. */
  outside: number;
  /** Same door as one on the job but from another file (the whole file, for the cut's own message). */
  repeats: number;
  /** Doors not yet on a walkbook that the cut leaves for later (no point, outside, or left out by party). */
  left: number;
  /** With a party filter: doors where everyone listed is registered with another party. */
  notParty: number;
  /** With a party filter: doors where no one has a party listed. */
  noParty: number;
};

/**
 * Exactly what a preview showed: which doors, the first book's number, and each book's size. Any change (a door
 * joins or leaves, another cut takes the numbers, the sizing changed) gives another key, so a stale preview is never cut.
 */
const cutKey = (doors: readonly { id: string }[], firstNumber: number, sizes: readonly number[] | null) =>
  createHash("sha256").update(`${doors.map((d) => d.id).sort().join(",")}|${firstNumber}|${(sizes ?? []).join(",")}`).digest("hex").slice(0, 32);

/** The inputs a preview and a cut share, checked the same way. */
function readCutInput(jobId: string, importId: string, perBookRaw: unknown, areaRaw: unknown, sizing: CutSizing) {
  if (!UUID_RE.test(jobId)) return { ok: false as const, reason: "Job not found." };
  let area: TurfPolygon | null = null;
  // Anything given as an area that isn't a drawn shape (empty text included) is refused: only "no area at all" means the whole file.
  if (areaRaw !== null && areaRaw !== undefined) {
    try {
      area = typeof areaRaw === "string" ? readTurf(JSON.parse(areaRaw)) : null;
    } catch {
      area = null;
    }
    if (!area) return { ok: false as const, reason: "That area didn't come through. Draw it again." };
  }
  if (!UUID_RE.test(importId)) return { ok: false as const, reason: "Pick a file to cut from." };
  const read = readCutPlan(sizing.by, perBookRaw, sizing.count);
  if (!read.ok) return { ok: false as const, reason: read.reason, errors: { [read.field]: read.reason } };
  // Nothing sent is everyone (a cut from before the filter existed); anything else must be one of the choices.
  const partyRaw = sizing.party === undefined || sizing.party === null || sizing.party === "" ? "off" : sizing.party;
  if (!(PARTY_FILTERS as readonly unknown[]).includes(partyRaw)) return { ok: false as const, reason: "Pick who the walkbooks are for." };
  return { ok: true as const, area, plan: read.plan, party: partyRaw as PartyFilter };
}

/**
 * How a cut is sized, and (Caden, Dec 15 2026) who it is for: `party` "off" takes every door; "party" only doors where
 * someone is registered with the party the job's campaign disclosed; "with_unaffiliated" those and doors where
 * someone is registered with no party.
 */
type CutSizing = { by?: unknown; count?: unknown; party?: unknown };

/** Why a file can't be cut now, or null. Checked by the preview and again, under the file's lock, by the cut. */
function fileProblem(f: { purgedAt: Date | null; deleteAfter: Date } | null, now: Date): string | null {
  if (!f) return "Pick a file to cut from.";
  if (f.purgedAt) return "This file's data has been deleted. Its doors already on this job can't be told apart from new ones any more, so don't import it again for this job while its walkbooks are in use.";
  if (f.deleteAfter.getTime() <= now.getTime()) return "This file is past its 30 days and is being deleted.";
  return null;
}

/** The most doors a preview draws, coloured by the book it would go in. */
const PREVIEW_POINTS_SHOWN = 1500;

export type CutPreview = {
  /** Doors the cut would take: exactly these, or the cut refuses. */
  doors: number;
  booked: number;
  noPoint: number;
  outside: number;
  /** Doors in each walkbook, largest first; empty when there is nothing to cut. */
  sizes: number[];
  firstNumber: number;
  /** Hand this back to the cut: it refuses if the doors changed since. */
  key: string;
  /** A point per door (up to PREVIEW_POINTS_SHOWN, spread over every book) with the number of the book it would be in. Coordinates and a number only. */
  points: Array<{ lat: number; lng: number; book: number }>;
  /** Too many doors for the sizing asked: what to change. */
  problem: string | null;
  /** The party the cut keeps doors for, or null for everyone. */
  party: PartySide | null;
  /** With a party filter: doors left out because everyone there is registered with another party. */
  notParty: number;
  /** With a party filter: doors left out because no one there has a party listed. */
  noParty: number;
};

/**
 * What a cut would make, without making it: `cutWalkbooks` itself, run to the point of writing and stopped there,
 * so the preview and the cut can't take different doors. Hand `key` to the cut so it refuses if anything changed.
 */
export function previewCut(actor: Staff, jobId: string, importId: string, perBookRaw: unknown, now = new Date(), areaRaw: unknown = null, sizing: CutSizing = {}): Promise<({ ok: true } & CutPreview) | Fail> {
  return cutWalkbooks(actor, jobId, importId, perBookRaw, now, areaRaw, sizing, { preview: true });
}

type CutDone = { ok: true; books: number; stops: number; repeats: number; left: number; /** Of `left`, the doors the party filter left out. */ byParty: number; jobId: string; firstNumber: number };
type CutMode = { /** The preview's `key`: the cut refuses unless it would take exactly the doors that preview showed. */ expectKey?: string | null; preview?: false };

/**
 * Cuts an import's addresses into numbered walkbooks on a job, in walking
 * order. Addresses already on one of the job's walkbooks are left out, so
 * cutting the same file again only picks up what's left; numbering carries on
 * from the job's last book. Any job status: walkbooks are preparation (a
 * draft can be readied before it publishes, a closed job keeps working for
 * the people already hired), and only hired workers can be handed one.
 */
export function cutWalkbooks(actor: Staff, jobId: string, importId: string, perBookRaw: unknown, now?: Date, areaRaw?: unknown, sizing?: CutSizing, mode?: CutMode): Promise<CutDone | (Fail & { changed?: true })>;
export function cutWalkbooks(actor: Staff, jobId: string, importId: string, perBookRaw: unknown, now: Date, areaRaw: unknown, sizing: CutSizing, mode: { preview: true }): Promise<({ ok: true } & CutPreview) | Fail>;
export async function cutWalkbooks(
  actor: Staff,
  jobId: string,
  importId: string,
  perBookRaw: unknown,
  now = new Date(),
  /** A drawn area (the map's GeoJSON, as text): only the file's doors with a map point inside it are cut; the rest stay for a later cut. */
  areaRaw: unknown = null,
  /** Sized by number of walkbooks instead of doors per walkbook: `{ by: "books", count }` as the form sent them. */
  sizing: CutSizing = {},
  /** `preview`: stop before writing and say what would be made. `expectKey`: refuse unless the doors are the ones that preview showed. */
  mode: CutMode | { preview: true } = {}
): Promise<CutDone | (Fail & { changed?: true }) | ({ ok: true } & CutPreview)> {
  const preview = mode.preview === true;
  const expectKey = !mode.preview ? (mode.expectKey ?? null) : null;
  const input = readCutInput(jobId, importId, perBookRaw, areaRaw, sizing);
  if (!input.ok) return input;
  const { area, plan, party } = input;
  // Which of a file's doors a cut takes. One rule, in SQL, for what is left to cut (not on one of the job's books
  // already, by id or as the same door from another file), then, with an area, only doors with a map point inside it.
  // It lives here, in the cut, so the preview (the cut stopped short of writing) can't use another.
  const pickDoors = async (tx: Tx, jobId: string, importId: string, area: TurfPolygon | null): Promise<Picked> => {
    // In the file's own order, so doors that tie in walking order fall in the same book in the preview and the cut.
    const all = await tx.$queryRaw<Door[]>(addressSql`
      SELECT a."id", a."line1", a."unit", a."zip", a."lat", a."lng" FROM "public"."ImportedAddress" a
      WHERE a."importId" = ${importId}::uuid AND ${notOnJob(jobId)} ORDER BY a."rowNumber"`);
    const unused = await tx.importedAddress.count({ where: { importId, stops: { none: { walkbook: { jobId } } } } });
    const repeats = unused - all.length;
    const ring = area?.coordinates[0];
    const placed = all.filter((a) => a.lat !== null && a.lng !== null);
    // With no area every door is cut, placed or not (an unplaced one is in its book, not on the map).
    if (!ring) {
      const total = preview ? await tx.importedAddress.count({ where: { importId } }) : all.length;
      return { free: all, booked: total - all.length, noPoint: all.length - placed.length, outside: 0, repeats, left: 0, notParty: 0, noParty: 0 };
    }
    // Doors of the file already on the job (by id, or the same door from another file), only their points: for the
    // preview to say how many inside the area were left out. The cut itself doesn't need it.
    const onJob = preview
      ? await tx.$queryRaw<Array<{ lat: number; lng: number }>>(addressSql`
          SELECT a."lat", a."lng" FROM "public"."ImportedAddress" a
          WHERE a."importId" = ${importId}::uuid AND a."lat" IS NOT NULL AND a."lng" IS NOT NULL AND NOT (${notOnJob(jobId)})`)
      : [];
    const free = placed.filter((a) => insideRing(a.lng!, a.lat!, ring));
    return {
      free,
      booked: onJob.filter((a) => insideRing(a.lng, a.lat, ring)).length,
      noPoint: all.length - placed.length,
      outside: placed.length - free.length,
      repeats,
      left: all.length - free.length,
      notParty: 0,
      noParty: 0,
    };
  };
  // Then, with a party filter, only the doors where someone is registered with the job's party. The parties at each
  // door are read for these doors alone, as text, inside the voter-data scope, and nothing but the verdict leaves here.
  const byParty = async (tx: Tx, picked: Picked, side: PartySide): Promise<Picked | { none: true }> => {
    if (!picked.free.length) return picked;
    const rows = await withVoterData("party filter", () =>
      tx.$queryRaw<Array<{ id: string; parties: string | null }>>(addressSql`
        SELECT a."id", a."sourceData"->>${PARTIES_AT_DOOR} AS "parties" FROM "public"."ImportedAddress" a
        WHERE a."id" = ANY(${picked.free.map((d) => d.id)}::uuid[])`)
    );
    // A file with no party column we know (or imported before the filter existed) has the key on no door: say so,
    // never cut it as if no one there were registered.
    if (rows.every((r) => r.parties === null)) return { none: true };
    const verdict = new Map(rows.map((r) => [r.id, partyVerdict(r.parties, side, party === "with_unaffiliated")]));
    const free = picked.free.filter((d) => verdict.get(d.id) === "keep");
    const notParty = picked.free.filter((d) => verdict.get(d.id) === "other").length;
    const noParty = picked.free.length - free.length - notParty;
    return { ...picked, free, notParty, noParty, left: picked.left + notParty + noParty };
  };
  return db().$transaction(
    async (tx) => {
      const job = await tx.job.findFirst({ where: { id: jobId, orgId: actor.orgId }, select: { id: true, campaignDisclosure: true } });
      if (!job) return { ok: false as const, reason: "Job not found." };
      // The party comes from what the job's campaign disclosed, never from the form: the form only says whether to use it.
      const side = party === "off" ? null : partySideFor(readDisclosure(job.campaignDisclosure)?.affiliation);
      if (party !== "off" && !side) return { ok: false as const, reason: "Only a job whose campaign is disclosed as Democratic or Republican can keep doors by party. Take everyone." };
      const imp = await tx.addressImport.findFirst({ where: { id: importId, orgId: actor.orgId }, select: { id: true } });
      if (!imp) return { ok: false as const, reason: "Pick a file to cut from." };
      // Cutting and deleting a file's addresses take the same lock, in this order: the file's, then the job's.
      // A preview takes the same locks shared: it waits for a cut or deletion under way, so its counts are whole, but not for another preview.
      await (preview ? lockShared : lock)(tx, `import:${imp.id}`);
      const problem = fileProblem(await tx.addressImport.findUnique({ where: { id: imp.id }, select: { purgedAt: true, deleteAfter: true } }), now);
      if (problem) return { ok: false as const, reason: problem };
      // The lock is keyed on job.id as read back from the database, not on jobId as it arrived.
      await (preview ? lockShared : lock)(tx, `walkbooks:${job.id}`);
      const unfiltered = await pickDoors(tx, job.id, imp.id, area);
      const filtered = side ? await byParty(tx, unfiltered, side) : unfiltered;
      if ("none" in filtered)
        return { ok: false as const, reason: "This file has no party registration column Turfcut recognizes (or it was imported before party filtering, Dec 15 2026: import it again). Take everyone instead." };
      const picked = filtered;
      const { free, repeats, left } = picked;
      const last = await tx.walkbook.aggregate({ where: { jobId: job.id }, _max: { number: true } });
      const firstNumber = (last._max.number ?? 0) + 1;
      const sizes = free.length ? bookSizes(free.length, plan) : null;
      const books = sizes ? cutBooks(walkOrderByMap(free), sizes, firstNumber) : [];
      const tooMany = books.length > 0 && books[books.length - 1].number > MAX_BOOK_NUMBER;
      if (preview) {
        const base = { doors: free.length, booked: picked.booked, noPoint: picked.noPoint, outside: picked.outside, firstNumber, key: cutKey(free, firstNumber, sizes), party: side, notParty: picked.notParty, noParty: picked.noParty };
        if (!free.length) return { ok: true as const, ...base, sizes: [], points: [], problem: null };
        if (!sizes) return { ok: true as const, ...base, sizes: [], points: [], problem: `That would put more than ${MAX_STOPS_PER_BOOK} doors in a walkbook. Ask for more walkbooks.` };
        if (tooMany) return { ok: true as const, ...base, sizes, points: [], problem: "That's more walkbooks than one job can hold." };
        // Up to PREVIEW_POINTS_SHOWN dots, each book thinned evenly along its walk, then (past one dot a book) every
        // k-th of those, so every part of the cut shows. Only doors with a map point: an unplaced door is in its book,
        // not on the map. Coordinates and a book number only.
        const share = Math.max(1, Math.floor(PREVIEW_POINTS_SHOWN / books.length));
        const each = books.flatMap((bk) => {
          const placed = bk.stops.filter((d) => d.lat !== null && d.lng !== null);
          const step = Math.max(1, Math.ceil(placed.length / share));
          return placed.filter((_, i) => i % step === 0).map((d) => ({ lat: Math.round(d.lat! * 1e5) / 1e5, lng: Math.round(d.lng! * 1e5) / 1e5, book: bk.number }));
        });
        const every = Math.max(1, Math.ceil(each.length / PREVIEW_POINTS_SHOWN));
        return { ok: true as const, ...base, sizes, points: each.filter((_, i) => i % every === 0), problem: null };
      }
      // A preview that no longer holds (another cut took doors or numbers, a second press, the sizing changed since) is
      // refused, never cut as something else.
      if (expectKey !== null && cutKey(free, firstNumber, sizes) !== expectKey)
        return { ok: false as const, changed: true as const, reason: free.length ? "Things changed since your preview, so nothing was made. Here is the new one: check it, then create." : "Nothing is left to cut here: those doors are on walkbooks now. Nothing was made twice." };
      if (!free.length) {
        if (side && picked.notParty + picked.noParty > 0) return { ok: false as const, reason: `No door left here has anyone registered ${partyLabel(side)}${party === "with_unaffiliated" ? " or with no party" : ""}.` };
        if (free.length + left > 0) return { ok: false as const, reason: "No door of this file with a map point is inside that area." };
        return { ok: false as const, reason: "Every address in this file is already on one of this job's walkbooks." };
      }
      if (!sizes) return { ok: false as const, reason: `That would put more than ${MAX_STOPS_PER_BOOK} doors in a walkbook. Ask for more walkbooks.`, errors: { bookCount: "Ask for more walkbooks." } };
      if (tooMany) return { ok: false as const, reason: plan.by === "books" ? "That's more walkbooks than one job can hold. Ask for fewer." : "That's more walkbooks than one job can hold. Use more doors per walkbook." };
      // Two statements however many books: ids are made here so the stops can name their book.
      const made = books.map((b) => ({ ...b, id: randomUUID() }));
      await tx.walkbook.createMany({ data: made.map((b) => ({ id: b.id, jobId: job.id, importId: imp.id, number: b.number, name: b.name, createdById: actor.profileId, createdAt: now })) });
      await tx.walkbookStop.createMany({ data: made.flatMap((b) => b.stops.map((s, i) => ({ walkbookId: b.id, addressId: s.id, stopNumber: i + 1 }))) });
      await tx.auditEvent.create({
        data: { actorId: actor.profileId, action: "walkbook.cut", entityType: "Job", entityId: job.id, metadata: { importId, books: books.length, stops: free.length, repeats, largestBook: sizes[0], smallestBook: sizes[sizes.length - 1], ...(plan.by === "books" ? { booksAsked: plan.books } : { doorsAsked: plan.doors }), firstNumber: books[0].number, ...(expectKey !== null ? { fromPreview: true } : {}), ...(side ? { partyFilter: { party: side, withUnaffiliated: party === "with_unaffiliated", notParty: picked.notParty, noParty: picked.noParty } } : {}), ...(area ? { insideDrawnArea: true, leftForLater: left, area: JSON.parse(JSON.stringify(area)) as Prisma.InputJsonValue } : {}) }, createdAt: now },
      });
      return { ok: true as const, books: books.length, stops: free.length, repeats, left, byParty: picked.notParty + picked.noParty, jobId: job.id, firstNumber: books[0].number };
    },
    { timeout: 30_000 }
  );
}

// ---------------------------------------------------------------------------
// Assign
// ---------------------------------------------------------------------------

/**
 * Hands a walkbook to a worker hired on its job, or takes it back
 * (engagementId empty). A new row every time; nothing is overwritten.
 */
export async function assignWalkbook(
  actor: Staff,
  walkbookIdRaw: string,
  engagementIdRaw: unknown,
  now = new Date(),
  /** onlyIfFree (the bulk hand-out): never take a book from someone, never give a second book; such a pair is skipped, not refused. */
  opts: { onlyIfFree?: boolean; /** Take back only if this engagement still holds it (the bulk take-back): a book handed on meanwhile stays put. */ onlyFrom?: string } = {}
): Promise<{ ok: true; jobId: string; changed: boolean; skipped?: boolean } | Fail> {
  const walkbookId = String(walkbookIdRaw ?? "").trim().toLowerCase();
  if (!UUID_RE.test(walkbookId)) return { ok: false, reason: "Walkbook not found." };
  const engagementId = String(engagementIdRaw ?? "").trim().toLowerCase() || null;
  if (engagementId && !UUID_RE.test(engagementId)) return { ok: false, reason: "Pick a worker hired on this job." };
  return db().$transaction(async (tx) => {
    await lock(tx, `walkbook:${walkbookId}`);
    const wb = await tx.walkbook.findFirst({ where: { id: walkbookId, job: { orgId: actor.orgId } }, include: { job: { include: { jurisdiction: true } }, import: { select: { purgedAt: true } } } });
    if (!wb) return { ok: false as const, reason: "Walkbook not found." };
    // A book whose addresses were deleted (its file's 30 days, or the file deleted by hand) has nothing to walk either.
    if (engagementId && wb.import.purgedAt) return opts.onlyIfFree ? { ok: true as const, jobId: wb.jobId, changed: false, skipped: true } : { ok: false as const, reason: "This walkbook's addresses were deleted: there is nothing to walk." };
    const current = await tx.walkbookAssignment.findFirst({ where: { walkbookId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { engagementId: true, createdAt: true } });
    // A book whose stops were joined onto another has nothing to walk: it is handed to nobody.
    if (engagementId && !(await tx.walkbookStop.findFirst({ where: { walkbookId }, select: { id: true } }))) return opts.onlyIfFree ? { ok: true as const, jobId: wb.jobId, changed: false, skipped: true } : { ok: false as const, reason: "This walkbook has no stops: they were joined onto another one." };
    if (opts.onlyFrom !== undefined) {
      // The bulk take-back: only while that same person still holds it, and only if they are still not hired
      // (looked at again here, under the book's lock, not trusted from the page).
      if (current?.engagementId !== opts.onlyFrom) return { ok: true as const, jobId: wb.jobId, changed: false, skipped: true };
      const holder = await tx.engagement.findUnique({ where: { id: opts.onlyFrom }, select: { status: true, worker: { select: { closedAt: true } } } });
      if (holder && (HIRED as readonly string[]).includes(holder.status) && !holder.worker.closedAt) return { ok: true as const, jobId: wb.jobId, changed: false, skipped: true };
    }
    if ((current?.engagementId ?? null) === engagementId) return { ok: true as const, jobId: wb.jobId, changed: false };
    // Someone handed this book over since the plan was drawn: it stays where it is.
    if (opts.onlyIfFree && current?.engagementId) return { ok: true as const, jobId: wb.jobId, changed: false, skipped: true };
    let toTell: string | null = null;
    if (engagementId) {
      const e = await tx.engagement.findFirst({ where: { id: engagementId, jobId: wb.jobId }, select: { status: true, worker: { select: { closedAt: true, profileId: true } } } });
      // In the bulk hand-out a worker who left since the plan was drawn is passed over; the rest still get their books.
      const left = !e || !(HIRED as readonly string[]).includes(e.status) || !!e.worker.closedAt;
      if (left && opts.onlyIfFree) return { ok: true as const, jobId: wb.jobId, changed: false, skipped: true };
      if (!e || !(HIRED as readonly string[]).includes(e.status)) return { ok: false as const, reason: "Only workers hired on this job can hold its walkbooks." };
      if (e.worker.closedAt) return { ok: false as const, reason: "This worker has closed their account." };
      // Jurisdiction hard stop: handing out work freezes with scheduling.
      const freeze = canScheduleShift(wb.job.jurisdiction, now);
      if (!freeze.ok) return { ok: false as const, reason: `Handing out work is frozen: ${freeze.reasons.join(" ")}` };
      // Never a notice to oneself (a staff member who is also the worker).
      if (e.worker.profileId !== actor.profileId) toTell = e.worker.profileId;
      // One hand-over to a worker's engagement at a time, whichever book it is (always taken after the book's own
      // lock): the look for a book they already hold, and for an unread notice, are then one step with the insert.
      await lock(tx, `walkbook-worker:${engagementId}`);
      if (opts.onlyIfFree) {
        const has = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT w."id" FROM "public"."Walkbook" w
          WHERE w."jobId" = ${wb.jobId}::uuid
            AND (SELECT a."engagementId" FROM "public"."WalkbookAssignment" a WHERE a."walkbookId" = w."id" ORDER BY a."createdAt" DESC, a."id" DESC LIMIT 1) = ${engagementId}::uuid
          LIMIT 1`;
        if (has.length) return { ok: true as const, jobId: wb.jobId, changed: false, skipped: true };
      }
    }
    // History reads newest-first by time: never stamp a row at or before the one it supersedes.
    const at = current && current.createdAt >= now ? new Date(current.createdAt.getTime() + 1) : now;
    await tx.walkbookAssignment.create({ data: { walkbookId, engagementId, actorId: actor.profileId, createdAt: at } });
    // The worker is told there is a book to walk: which job, never an address (the words are drawn when it is read).
    // One unread notice per job is enough: twenty books handed over are not twenty lines.
    if (toTell && engagementId && !(await tx.notification.findFirst({ where: { recipientId: toTell, kind: "WALKBOOK_ASSIGNED", engagementId, readAt: null }, select: { id: true } }))) {
      await tx.notification.create({ data: { recipientId: toTell, kind: "WALKBOOK_ASSIGNED", engagementId, createdAt: at } });
    }
    await tx.auditEvent.create({
      data: {
        actorId: actor.profileId,
        action: engagementId ? "walkbook.assigned" : "walkbook.returned",
        entityType: "Walkbook",
        entityId: walkbookId,
        metadata: { jobId: wb.jobId, engagementId, previousEngagementId: current?.engagementId ?? null },
        createdAt: at,
      },
    });
    return { ok: true as const, jobId: wb.jobId, changed: true };
    // One hand-over waits for a split, join or move that holds this book's lock (up to 30 seconds) rather than fail
    // at the default five. The bulk presses keep the short wait: fifty in a row share one request's minute, and a
    // book that is busy is reported as "stopped part-way, press again".
  }, { timeout: opts.onlyIfFree || opts.onlyFrom !== undefined ? 5_000 : 35_000 });
}

/**
 * Hands out the books nobody holds, one each, to the hired workers who hold none (handOutPlan), at most
 * HAND_OUT_AT_ONCE a press. Each hand-over is assignWalkbook's own, with its checks, its history row and its
 * notice, and only if the book is still unheld and the worker still holds none when its turn comes: what another
 * staff member did meanwhile is left alone and counted as skipped. The first refusal or failure stops the rest and
 * is returned with how many were given before it, so the page can show what did happen.
 *
 * `only` narrows it to the books numbered in a range (the ones a cut just made, so "hand them out" on the cut form
 * never sends out an older book someone was holding back) and can lower the most given in one go.
 */
export async function handOutRest(actor: Staff, jobId: string, now = new Date(), only: { from?: number; to?: number; max?: number } = {}): Promise<{ ok: true; given: number; skipped: number; jobId: string; stopped: string | null } | Fail> {
  const data = await loadJobWalkbooks(actor.orgId, jobId);
  if (!data) return { ok: false, reason: "Job not found." };
  const { from, to: upTo } = only;
  const offered = (n: number) => from === undefined || upTo === undefined || (n >= from && n <= upTo);
  // Held books all stay in (a worker holding an older book is not free); of the unheld, only the range is offered.
  const plan = handOutPlan(data.books.filter((b) => b.holder || offered(b.number)), data.hired, Math.max(1, Math.min(only.max ?? HAND_OUT_AT_ONCE, HAND_OUT_AT_ONCE)));
  let given = 0;
  let skipped = 0;
  for (const { book, to } of plan) {
    let r: Awaited<ReturnType<typeof assignWalkbook>>;
    try {
      r = await assignWalkbook(actor, book.id, to.engagementId, now, { onlyIfFree: true });
    } catch (e) {
      console.error("[walkbook hand-out] stopped part-way", e);
      return { ok: true, given, skipped, jobId: data.job.id, stopped: "It stopped part-way. Press again for the rest." };
    }
    if (!r.ok) return { ok: true, given, skipped, jobId: data.job.id, stopped: r.reason };
    if (r.changed) given++;
    else if (r.skipped) skipped++;
  }
  return { ok: true, given, skipped, jobId: data.job.id, stopped: null };
}

/**
 * Splits a walkbook in two after one of its stops: the stops after it move to a new book with the job's next
 * number, numbered from 1, and both books are named again from their own streets. Only a book nobody holds: a
 * worker's book never changes under them (take it back first). The stops keep their ids, so every outcome and poll
 * answer stays with its door; nothing in the history tables is touched. Never a book whose addresses are deleted
 * or past their date: its results are keyed by book and stop number, the only key they have left.
 */
export async function splitWalkbook(actor: Staff, walkbookIdRaw: string, afterRaw: unknown, now = new Date()): Promise<{ ok: true; jobId: string; newId: string; newNumber: number; moved: number } | Fail> {
  const walkbookId = String(walkbookIdRaw ?? "").trim().toLowerCase();
  if (!UUID_RE.test(walkbookId)) return { ok: false, reason: "Walkbook not found." };
  const afterText = String(afterRaw ?? "").trim();
  const after = /^\d{1,6}$/.test(afterText) ? Number(afterText) : NaN;
  if (!Number.isInteger(after) || after < 1) return { ok: false, reason: "Pick the last stop that stays in this walkbook." };
  return db().$transaction(async (tx) => {
    const head = await tx.walkbook.findFirst({ where: { id: walkbookId, job: { orgId: actor.orgId } }, select: { id: true, jobId: true, importId: true } });
    if (!head) return { ok: false as const, reason: "Walkbook not found." };
    // The file first (its deletion takes the same lock, so the two never meet on a stop), then the job's walkbooks
    // (for the next number), then this walkbook: the documented order.
    await lock(tx, `import:${head.importId}`);
    const file = await tx.addressImport.findUnique({ where: { id: head.importId }, select: { purgedAt: true, deleteAfter: true } });
    if (!file || file.purgedAt) return { ok: false as const, reason: "This walkbook's addresses have been deleted, so it can't be split." };
    if (file.deleteAfter.getTime() <= now.getTime()) return { ok: false as const, reason: "This walkbook's file is past its 30 days and is being deleted, so it can't be split." };
    await lock(tx, `walkbooks:${head.jobId}`);
    await lock(tx, `walkbook:${head.id}`);
    const wb = await tx.walkbook.findUniqueOrThrow({ where: { id: head.id }, select: { id: true, jobId: true, importId: true, number: true, createdAt: true, stops: { orderBy: { stopNumber: "asc" }, select: STOP_SELECT } } });
    if (wb.stops.some((s) => !s.address)) return { ok: false as const, reason: "This walkbook's addresses have been deleted, so it can't be split." };
    const current = await tx.walkbookAssignment.findFirst({ where: { walkbookId: wb.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { engagementId: true } });
    if (current?.engagementId) return { ok: false as const, reason: "A worker holds this walkbook. Take it back first, then split it." };
    if (wb.stops.length < 2) return { ok: false as const, reason: "A walkbook with one stop can't be split." };
    if (after >= wb.stops.length) return { ok: false as const, reason: `Pick a stop from 1 to ${wb.stops.length - 1}: at least one stop has to move.` };
    // Stops are numbered 1 to n with no gaps (cutting numbers them so and nothing removes one); the move below leans on it.
    if (wb.stops.some((s, i) => s.stopNumber !== i + 1)) return { ok: false as const, reason: "This walkbook's stops aren't numbered in order. Tell support." };
    const stay = wb.stops.slice(0, after);
    const move = wb.stops.slice(after);
    const last = await tx.walkbook.aggregate({ where: { jobId: wb.jobId }, _max: { number: true } });
    const newNumber = (last._max.number ?? 0) + 1;
    if (newNumber > MAX_BOOK_NUMBER) return { ok: false as const, reason: "This job can't hold another walkbook." };
    // Each half is named from its own streets (every stop has its address: checked above).
    const named = (number: number, stops: typeof wb.stops) => bookName(number, stops.flatMap((s) => (s.address ? [{ id: s.id, line1: s.address.line1, unit: s.address.unit, zip: s.address.zip }] : [])));
    const newId = randomUUID();
    // The new book carries the old one's date: a split is not a fresh cut, and must not put off the file's deletion.
    await tx.walkbook.create({ data: { id: newId, jobId: wb.jobId, importId: wb.importId, number: newNumber, name: named(newNumber, move), createdById: actor.profileId, createdAt: wb.createdAt } });
    // One statement: every stop after the cut moves to the new book and counts from 1 there.
    const movedRows = await tx.walkbookStop.updateMany({ where: { walkbookId: wb.id, stopNumber: { gt: after } }, data: { walkbookId: newId, stopNumber: { decrement: after } } });
    // Anything else is a surprise: the throw undoes all of it.
    if (movedRows.count !== move.length) throw new Error(`splitWalkbook: moved ${movedRows.count} stops, expected ${move.length}`);
    await tx.walkbook.update({ where: { id: wb.id }, data: { name: named(wb.number, stay) }, select: { id: true } });
    await tx.auditEvent.create({
      data: { actorId: actor.profileId, action: "walkbook.split", entityType: "Walkbook", entityId: wb.id, metadata: { jobId: wb.jobId, afterStop: after, newWalkbookId: newId, newNumber, moved: move.length, stayed: stay.length }, createdAt: now },
    });
    return { ok: true as const, jobId: wb.jobId, newId, newNumber, moved: move.length };
  }, { timeout: 30_000 });
}

/**
 * Joins one walkbook onto the end of another: every stop of `from` moves to
 * `into` and counts on from its last stop, in the order it had. Both must be
 * books of the same job, cut from the same file, that nobody holds. Outcomes
 * and poll answers stay with their doors. The emptied book keeps its number
 * and its history (who held it) and no longer shows in the job's list; a
 * number is never used twice.
 */
export async function joinWalkbooks(actor: Staff, intoRaw: string, fromRaw: string, now = new Date()): Promise<{ ok: true; jobId: string; intoNumber: number; fromNumber: number; moved: number; total: number } | Fail> {
  const intoId = String(intoRaw ?? "").trim().toLowerCase();
  const fromId = String(fromRaw ?? "").trim().toLowerCase();
  if (!UUID_RE.test(intoId)) return { ok: false, reason: "Walkbook not found." };
  if (!UUID_RE.test(fromId) || fromId === intoId) return { ok: false, reason: "Pick the walkbook to join onto this one." };
  return db().$transaction(async (tx) => {
    const heads = await tx.walkbook.findMany({ where: { id: { in: [intoId, fromId] }, job: { orgId: actor.orgId } }, select: { id: true, jobId: true, importId: true } });
    const intoHead = heads.find((h) => h.id === intoId);
    const fromHead = heads.find((h) => h.id === fromId);
    if (!intoHead) return { ok: false as const, reason: "Walkbook not found." };
    if (!fromHead || fromHead.jobId !== intoHead.jobId) return { ok: false as const, reason: "Pick the walkbook to join onto this one." };
    if (fromHead.importId !== intoHead.importId) return { ok: false as const, reason: "These walkbooks were cut from different files, so they can't be joined." };
    // The documented order: the file, the job's walkbooks, then each walkbook (the two always in the same order, so two joins never wait on each other).
    await lock(tx, `import:${intoHead.importId}`);
    const file = await tx.addressImport.findUnique({ where: { id: intoHead.importId }, select: { purgedAt: true, deleteAfter: true } });
    if (!file || file.purgedAt) return { ok: false as const, reason: "These walkbooks' addresses have been deleted, so they can't be joined." };
    if (file.deleteAfter.getTime() <= now.getTime()) return { ok: false as const, reason: "These walkbooks' file is past its 30 days and is being deleted, so they can't be joined." };
    await lock(tx, `walkbooks:${intoHead.jobId}`);
    for (const id of [intoId, fromId].sort()) await lock(tx, `walkbook:${id}`);
    const read = (id: string) => tx.walkbook.findUniqueOrThrow({ where: { id }, select: { id: true, jobId: true, importId: true, number: true, stops: { orderBy: { stopNumber: "asc" }, select: STOP_SELECT } } });
    const into = await read(intoId);
    const from = await read(fromId);
    // Read again under the locks: neither may have changed job or file (they can't today; this keeps it true).
    if (into.jobId !== from.jobId || into.importId !== from.importId) return { ok: false as const, reason: "Pick the walkbook to join onto this one." };
    if (!from.stops.length) return { ok: false as const, reason: "That walkbook has no stops left to join." };
    if (!into.stops.length) return { ok: false as const, reason: "This walkbook's stops were joined onto another one." };
    if ([...into.stops, ...from.stops].some((s) => !s.address)) return { ok: false as const, reason: "These walkbooks' addresses have been deleted, so they can't be joined." };
    for (const b of [into, from]) {
      const current = await tx.walkbookAssignment.findFirst({ where: { walkbookId: b.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { engagementId: true } });
      if (current?.engagementId) return { ok: false as const, reason: `A worker holds Book ${b.number}. Take it back first, then join them.` };
    }
    const total = into.stops.length + from.stops.length;
    if (total > MAX_STOPS_PER_BOOK) return { ok: false as const, reason: `Together they would have ${total.toLocaleString("en-US")} stops. A walkbook holds ${MAX_STOPS_PER_BOOK} at most.` };
    // Stops are numbered 1 to n with no gaps; the move below leans on it.
    if ([into, from].some((b) => b.stops.some((s, i) => s.stopNumber !== i + 1))) return { ok: false as const, reason: "A walkbook's stops aren't numbered in order. Tell support." };
    // One statement: each stop keeps its place among its own and counts on from the other book's last stop.
    const movedRows = await tx.walkbookStop.updateMany({ where: { walkbookId: from.id }, data: { walkbookId: into.id, stopNumber: { increment: into.stops.length } } });
    // Anything else is a surprise: the throw undoes all of it.
    if (movedRows.count !== from.stops.length) throw new Error(`joinWalkbooks: moved ${movedRows.count} stops, expected ${from.stops.length}`);
    const all = [...into.stops, ...from.stops].flatMap((s) => (s.address ? [{ id: s.id, line1: s.address.line1, unit: s.address.unit, zip: s.address.zip }] : []));
    await tx.walkbook.update({ where: { id: into.id }, data: { name: bookName(into.number, all) }, select: { id: true } });
    // The emptied book says where its stops went, and no street: its name outlives everything else about it.
    await tx.walkbook.update({ where: { id: from.id }, data: { name: `Book ${from.number} · joined onto Book ${into.number}` }, select: { id: true } });
    await tx.auditEvent.create({
      data: { actorId: actor.profileId, action: "walkbook.joined", entityType: "Walkbook", entityId: into.id, metadata: { jobId: into.jobId, fromWalkbookId: from.id, fromNumber: from.number, moved: from.stops.length, total }, createdAt: now },
    });
    return { ok: true as const, jobId: into.jobId, intoNumber: into.number, fromNumber: from.number, moved: from.stops.length, total };
  }, { timeout: 30_000 });
}

/**
 * Moves one stop to the end of another walkbook (trimming a book's edge
 * onto its neighbour). Both must be books of the same job, cut from the
 * same file, that nobody holds. The stops left behind close the gap and
 * keep their order; the door's outcomes and poll answers stay with it. A
 * book's last stop can't be moved this way: that is a join.
 */
export async function moveStop(actor: Staff, fromRaw: string, stopIdRaw: unknown, toRaw: string, now = new Date()): Promise<{ ok: true; jobId: string; toNumber: number; toStopNumber: number } | Fail> {
  const fromId = String(fromRaw ?? "").trim().toLowerCase();
  const toId = String(toRaw ?? "").trim().toLowerCase();
  if (!UUID_RE.test(fromId)) return { ok: false, reason: "Walkbook not found." };
  if (!UUID_RE.test(toId) || toId === fromId) return { ok: false, reason: "Pick the walkbook the stop moves to." };
  // The stop by its id, never its number: a number names a different door once a move has gone through, and a
  // press sent twice (or from a page that is out of date) must not move the neighbour.
  const stopId = String(stopIdRaw ?? "").trim().toLowerCase();
  if (!UUID_RE.test(stopId)) return { ok: false, reason: "Pick the stop to move." };
  return db().$transaction(async (tx) => {
    const heads = await tx.walkbook.findMany({ where: { id: { in: [fromId, toId] }, job: { orgId: actor.orgId } }, select: { id: true, jobId: true, importId: true } });
    const fromHead = heads.find((h) => h.id === fromId);
    const toHead = heads.find((h) => h.id === toId);
    if (!fromHead) return { ok: false as const, reason: "Walkbook not found." };
    if (!toHead || toHead.jobId !== fromHead.jobId) return { ok: false as const, reason: "Pick the walkbook the stop moves to." };
    if (toHead.importId !== fromHead.importId) return { ok: false as const, reason: "These walkbooks were cut from different files, so a stop can't move between them." };
    // The documented order: the file, the job's walkbooks, then each walkbook, lower id first.
    await lock(tx, `import:${fromHead.importId}`);
    const file = await tx.addressImport.findUnique({ where: { id: fromHead.importId }, select: { purgedAt: true, deleteAfter: true } });
    if (!file || file.purgedAt) return { ok: false as const, reason: "These walkbooks' addresses have been deleted, so a stop can't be moved." };
    if (file.deleteAfter.getTime() <= now.getTime()) return { ok: false as const, reason: "These walkbooks' file is past its 30 days and is being deleted, so a stop can't be moved." };
    await lock(tx, `walkbooks:${fromHead.jobId}`);
    for (const id of [fromId, toId].sort()) await lock(tx, `walkbook:${id}`);
    const read = (id: string) => tx.walkbook.findUniqueOrThrow({ where: { id }, select: { id: true, jobId: true, importId: true, number: true, stops: { orderBy: { stopNumber: "asc" }, select: STOP_SELECT } } });
    const from = await read(fromId);
    const to = await read(toId);
    if (from.jobId !== to.jobId || from.importId !== to.importId) return { ok: false as const, reason: "Pick the walkbook the stop moves to." };
    if (!to.stops.length) return { ok: false as const, reason: "That walkbook has no stops: they were joined onto another one." };
    if ([...from.stops, ...to.stops].some((s) => !s.address)) return { ok: false as const, reason: "These walkbooks' addresses have been deleted, so a stop can't be moved." };
    for (const b of [from, to]) {
      const current = await tx.walkbookAssignment.findFirst({ where: { walkbookId: b.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { engagementId: true } });
      if (current?.engagementId) return { ok: false as const, reason: `A worker holds Book ${b.number}. Take it back first, then move the stop.` };
    }
    const n = from.stops.findIndex((st) => st.id === stopId) + 1;
    if (n < 1) return { ok: false as const, reason: "That stop isn't in this walkbook any more. Open the walkbook again." };
    if (from.stops.length < 2) return { ok: false as const, reason: "This is the walkbook's only stop. Join the walkbook onto the other one instead." };
    if (to.stops.length + 1 > MAX_STOPS_PER_BOOK) return { ok: false as const, reason: `That walkbook is full: a walkbook holds ${MAX_STOPS_PER_BOOK} stops at most.` };
    // Stops are numbered 1 to n with no gaps; the moves below lean on it.
    if ([from, to].some((b) => b.stops.some((s, i) => s.stopNumber !== i + 1))) return { ok: false as const, reason: "A walkbook's stops aren't numbered in order. Tell support." };
    const moving = from.stops[n - 1];
    const toStopNumber = to.stops.length + 1;
    const moved = await tx.walkbookStop.updateMany({ where: { id: moving.id, walkbookId: from.id, stopNumber: n }, data: { walkbookId: to.id, stopNumber: toStopNumber } });
    if (moved.count !== 1) throw new Error(`moveStop: moved ${moved.count} stops, expected 1`);
    // The stops after it close the gap. Never in one statement: the database checks each row's number as it changes
    // it, in no promised order, so one step down could meet the number its neighbour has not left yet.
    const tail = from.stops.length - n;
    // Stop numbers run 1 to MAX_STOPS_PER_BOOK (a check in the database), so "out of the way" has to fit under it.
    const room = MAX_STOPS_PER_BOOK - from.stops.length;
    if (room >= 2 && 2 * Math.ceil(tail / room) < tail) {
      // A block at a time, lowest first: up past the book's last number, where nothing is, then back down into the
      // numbers just freed. A book with room for all of them takes one block.
      for (let first = n + 1; first <= from.stops.length; first += room) {
        const last = Math.min(first + room - 1, from.stops.length);
        const up = from.stops.length + 1 - first;
        const out = await tx.walkbookStop.updateMany({ where: { walkbookId: from.id, stopNumber: { gte: first, lte: last } }, data: { stopNumber: { increment: up } } });
        const back = await tx.walkbookStop.updateMany({ where: { walkbookId: from.id, stopNumber: { gt: from.stops.length } }, data: { stopNumber: { decrement: up + 1 } } });
        // Anything else is a surprise: the throw undoes all of it.
        if (out.count !== last - first + 1 || back.count !== out.count) throw new Error(`moveStop: renumbered ${out.count} then ${back.count} stops, expected ${last - first + 1}`);
      }
    } else {
      // A full book has no such room, and a short tail doesn't need it: one stop at a time, lowest first, each into the number just freed.
      for (let k = n + 1; k <= from.stops.length; k++) {
        const one = await tx.walkbookStop.updateMany({ where: { walkbookId: from.id, stopNumber: k }, data: { stopNumber: k - 1 } });
        if (one.count !== 1) throw new Error(`moveStop: stop ${k} renumbered ${one.count} times`);
      }
    }
    const walk = (stops: typeof from.stops) => stops.flatMap((s) => (s.address ? [{ id: s.id, line1: s.address.line1, unit: s.address.unit, zip: s.address.zip }] : []));
    await tx.walkbook.update({ where: { id: from.id }, data: { name: bookName(from.number, walk(from.stops.filter((s) => s.id !== moving.id))) }, select: { id: true } });
    await tx.walkbook.update({ where: { id: to.id }, data: { name: bookName(to.number, walk([...to.stops, moving])) }, select: { id: true } });
    await tx.auditEvent.create({
      data: { actorId: actor.profileId, action: "walkbook.stop_moved", entityType: "Walkbook", entityId: from.id, metadata: { jobId: from.jobId, stopId: moving.id, fromNumber: from.number, fromStopNumber: n, toWalkbookId: to.id, toNumber: to.number, toStopNumber }, createdAt: now },
    });
    return { ok: true as const, jobId: from.jobId, toNumber: to.number, toStopNumber };
  }, { timeout: 30_000 });
}

/**
 * Takes back every book held by someone no longer hired on the job (released, withdrew, or closed their account):
 * they can't see or work it, and until it is taken back nobody else can either. Each is assignWalkbook's own
 * take-back, and only while that same person still holds it; at most HAND_OUT_AT_ONCE a press.
 */
export async function takeBackFromLeft(actor: Staff, jobId: string, now = new Date()): Promise<{ ok: true; taken: number; skipped: number; jobId: string; stopped: string | null } | Fail> {
  const data = await loadJobWalkbooks(actor.orgId, jobId);
  if (!data) return { ok: false, reason: "Job not found." };
  let taken = 0;
  let skipped = 0;
  for (const book of stranded(data.books)) {
    let r: Awaited<ReturnType<typeof assignWalkbook>>;
    try {
      r = await assignWalkbook(actor, book.id, "", now, { onlyFrom: book.holder!.engagementId });
    } catch (e) {
      console.error("[walkbook take-back] stopped part-way", e);
      return { ok: true, taken, skipped, jobId: data.job.id, stopped: "It stopped part-way. Press again for the rest." };
    }
    if (!r.ok) return { ok: true, taken, skipped, jobId: data.job.id, stopped: r.reason };
    if (r.changed) taken++;
    else if (r.skipped) skipped++;
  }
  return { ok: true, taken, skipped, jobId: data.job.id, stopped: null };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------


/** Everything the job's walkbook page shows staff. */
export async function loadJobWalkbooks(
  orgId: string,
  jobId: string,
  opts: {
    /** Also list each file's first rows without a map point (the walkbooks page). */
    unplaced?: boolean;
    /** Also give, per file, the map points of its doors still to cut (the page's "inside an area" map): points only, no address. */
    /** The one file whose uncut doors the cut-by-area map dots (the file the organizer switched the map on for). */
    cutPointsFor?: string | null;
    /** Also give where each book's doors are (the page's map of the walkbooks): the book's number and a point, nothing else. */
    bookPoints?: boolean;
  } = {}
) {
  if (!UUID_RE.test(jobId)) return null;
  const found = await db().job.findFirst({ where: { id: jobId, orgId }, select: { id: true, title: true, status: true, type: true, campaignDisclosure: true } });
  if (!found) return null;
  // The party a cut may keep doors for: the one the campaign disclosed, if it is one of the two (see partySideFor).
  const { campaignDisclosure, ...rest } = found;
  const job = { ...rest, partySide: partySideFor(readDisclosure(campaignDisclosure)?.affiliation) };
  const [books, imports, hired, stateRows] = await Promise.all([
    db().walkbook.findMany({
      // A book emptied by joining it onto another is history, not a book to hand out or print.
      where: { jobId, stops: { some: {} } },
      orderBy: { number: "asc" },
      select: { id: true, number: true, name: true, createdAt: true, importId: true, import: { select: { purgedAt: true } }, _count: { select: { stops: true } } },
    }),
    // The file list shows the dropped headers' count to the staff who imported it (the header names, not data).
    withVoterData("staff file list", () => db().addressImport.findMany({
      where: { orgId },
      orderBy: { createdAt: "desc" },
      take: IMPORTS_SHOWN,
      select: {
        id: true,
        fileName: true,
        recordSource: true,
        purpose: true,
        license: true,
        rowCount: true,
        keptCount: true,
        droppedColumns: true,
        sourceSystem: true,
        deleteAfter: true,
        purgedAt: true,
        createdAt: true,
      },
    })),
    db().engagement.findMany({
      where: { jobId, status: { in: [...HIRED] }, worker: { closedAt: null } },
      // The order they joined the job (applied, were invited, or claimed it); the id settles a tie the same way every time.
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, worker: { select: { displayName: true } } },
    }),
    // Which states this job's doors are in (for the notices some states' rules call for). Addresses already deleted say nothing.
    db().importedAddress.findMany({ where: { stops: { some: { walkbook: { jobId } } } }, distinct: ["state"], select: { state: true }, orderBy: { state: "asc" } }),
  ]);
  const left = imports.length
    ? await db().$queryRaw<Array<{ importId: string; n: number }>>(addressSql`
        SELECT a."importId", count(*)::int AS n FROM "public"."ImportedAddress" a
        WHERE a."importId" = ANY(${imports.map((i) => i.id)}::uuid[]) AND ${notOnJob(job.id)}
        GROUP BY a."importId"`)
    : [];
  const leftBy = new Map(left.map((r) => [r.importId, r.n]));
  const unpurged = imports.filter((i) => !i.purgedAt).map((i) => i.id);
  const noPointRows = unpurged.length
    ? await db().importedAddress.groupBy({ by: ["importId"], where: { importId: { in: unpurged }, lat: null, state: { notIn: [...NEVER_GEOCODED] } }, _count: { _all: true } })
    : [];
  const noPoint = new Map(noPointRows.map((r) => [r.importId, r._count._all]));
  // Which files have any map point at all: only those offer the cut-by-area map.
  const placedRows = unpurged.length ? await db().importedAddress.groupBy({ by: ["importId"], where: { importId: { in: unpurged }, lat: { not: null }, lng: { not: null } } }) : [];
  const placed = new Set(placedRows.map((r) => r.importId));
  // The first few of them per file, by row of the file, so staff can find the typo in their own copy. Staff only,
  // like every address on this page; the address and its row number, no other column.
  // Only where the page asks, and never for a file past its date (deleted yet or not).
  const live = new Set(imports.filter((i) => !i.purgedAt && i.deleteAfter.getTime() > Date.now()).map((i) => i.id));
  const noPointFiles = opts.unplaced ? [...noPoint.keys()].filter((id) => live.has(id)) : [];
  // Each file's first rows come straight off its (importId, rowNumber) index: no sort of the whole file.
  const firstWithout = noPointFiles.length
    ? await db().$queryRaw<Array<{ importId: string; rowNumber: number; line1: string; unit: string | null; city: string; state: string; zip: string }>>(addressSql`
        SELECT x."importId", x."rowNumber", x."line1", x."unit", x."city", x."state", x."zip"
        FROM unnest(${noPointFiles}::uuid[]) AS i(id)
        CROSS JOIN LATERAL (
          SELECT a."importId", a."rowNumber", a."line1", a."unit", a."city", a."state", a."zip"
          FROM "public"."ImportedAddress" a
          WHERE a."importId" = i.id AND a."lat" IS NULL AND NOT (a."state" = ANY(${[...NEVER_GEOCODED]}::text[]))
          ORDER BY a."rowNumber" LIMIT ${UNPLACED_SHOWN}
        ) x ORDER BY x."importId", x."rowNumber"`)
    : [];
  // Dots for the cut-by-area map: where a file's uncut doors are. Latitude and longitude only, capped per file.
  // One file only, the one the organizer switched the map on for: a page load carries no points otherwise.
  const toCut = opts.cutPointsFor && live.has(opts.cutPointsFor) && (leftBy.get(opts.cutPointsFor) ?? 0) > 0 ? opts.cutPointsFor : null;
  const cutPointRows = toCut
    ? await db().$queryRaw<Array<{ importId: string; lat: number; lng: number }>>(addressSql`
        SELECT a."importId", a."lat", a."lng" FROM "public"."ImportedAddress" a
        WHERE a."importId" = ${toCut}::uuid AND a."lat" IS NOT NULL AND a."lng" IS NOT NULL AND ${notOnJob(job.id)}
        ORDER BY a."rowNumber" LIMIT ${CUT_POINTS_SHOWN + 1}`)
    : [];
  const cutPointsBy = new Map<string, Array<{ lat: number; lng: number }>>();
  for (const r of cutPointRows) cutPointsBy.set(r.importId, [...(cutPointsBy.get(r.importId) ?? []), { lat: r.lat, lng: r.lng }]);
  // Dots for the map of the walkbooks: a book number and a point (to about a metre), nothing else. Every book gets
  // its share of the cap, its doors taken evenly along the walk, so a large job shows all its books thinly and not
  // its first few in full. Never a file past its date, deleted yet or not: the 30 days are a promise, not a schedule.
  const perBook = Math.max(1, Math.floor(BOOK_POINTS_SHOWN / Math.max(1, books.length)));
  const bookPointRows = opts.bookPoints && books.length
    ? await db().$queryRaw<Array<{ number: number; lat: number; lng: number; thinned: boolean }>>(addressSql`
        SELECT x."number", x."lat", x."lng", (x.n > ${perBook}) AS "thinned" FROM (
          SELECT w."number", round(a."lat"::numeric, 5)::float8 AS "lat", round(a."lng"::numeric, 5)::float8 AS "lng",
                 row_number() OVER (PARTITION BY w."id" ORDER BY s."stopNumber") AS rn,
                 count(*) OVER (PARTITION BY w."id") AS n
          FROM "public"."WalkbookStop" s
          JOIN "public"."Walkbook" w ON w."id" = s."walkbookId"
          JOIN "public"."ImportedAddress" a ON a."id" = s."addressId"
          JOIN "public"."AddressImport" i ON i."id" = a."importId" AND i."purgedAt" IS NULL AND i."deleteAfter" > now()
          WHERE w."jobId" = ${job.id}::uuid AND a."lat" IS NOT NULL AND a."lng" IS NOT NULL
        ) x
        WHERE (x.rn - 1) % GREATEST(1, ceil(x.n::numeric / ${perBook})::int) = 0
        ORDER BY x."number", x.rn LIMIT ${BOOK_POINTS_SHOWN}`)
    : [];
  const withoutBy = new Map<string, typeof firstWithout>();
  for (const r of firstWithout) withoutBy.set(r.importId, [...(withoutBy.get(r.importId) ?? []), r]);
  const progress = await loadJobProgress(job.id, new Map(books.map((b) => [b.id, b._count.stops])));
  const held = await holders(books.map((b) => b.id));
  const engIds = [...new Set([...held.values()].map((h) => h.engagementId).filter((x): x is string => !!x))];
  const holderEngagements = engIds.length
    ? await db().engagement.findMany({ where: { id: { in: engIds } }, select: { id: true, status: true, worker: { select: { displayName: true, closedAt: true } } } })
    : [];
  const byEng = new Map(holderEngagements.map((e) => [e.id, e]));
  return {
    job,
    hired: hired.map((e) => ({ engagementId: e.id, name: e.worker.displayName })),
    // overdue: more than a day and a half past its date and still here (the deletion runs once a day), which means it did not run.
    states: stateRows.map((r) => r.state),
    bookPoints: bookPointRows.map((r) => ({ number: r.number, lat: r.lat, lng: r.lng })),
    // Some book has more doors with a point than its share of the map: its doors are drawn thinned.
    bookPointsThinned: bookPointRows.some((r) => r.thinned),
    // How many of each file's addresses have no map point yet (Arizona's are never sent for one, so they don't count).
    // A file past its date offers nothing to place or cut (both would be refused): its counts read as none.
    imports: imports.map((i) => ({ ...i, withoutPoint: live.has(i.id) ? (noPoint.get(i.id) ?? 0) : 0, firstWithoutPoint: (withoutBy.get(i.id) ?? []).map((r) => ({ rowNumber: r.rowNumber, line1: r.line1, unit: r.unit, city: r.city, state: r.state, zip: r.zip })), unassigned: live.has(i.id) ? (leftBy.get(i.id) ?? 0) : 0, expired: !i.purgedAt && !live.has(i.id), hasPoints: live.has(i.id) && placed.has(i.id), cutPoints: (cutPointsBy.get(i.id) ?? []).slice(0, CUT_POINTS_SHOWN), cutPointsMore: (cutPointsBy.get(i.id)?.length ?? 0) > CUT_POINTS_SHOWN, overdue: !i.purgedAt && i.deleteAfter.getTime() < Date.now() - 36 * 3_600_000 })),
    books: books.map((b) => {
      const h = held.get(b.id);
      const e = h?.engagementId ? byEng.get(h.engagementId) : undefined;
      return {
        id: b.id,
        number: b.number,
        name: b.name,
        stops: b._count.stops,
        importId: b.importId,
        // The file's addresses are deleted: the stops remain, with nothing to walk to.
        addressesGone: !!b.import.purgedAt,
        progress: progress.get(b.id)!,
        holder: e ? { engagementId: e.id, name: e.worker.displayName, stillHired: (HIRED as readonly string[]).includes(e.status) && !e.worker.closedAt, since: h!.at } : null,
      };
    }),
  };
}

/** One walkbook for staff: its stops in order and who has held it. */
export async function loadWalkbookForStaff(orgId: string, walkbookId: string, now = new Date(), opts: { /** Also list the books that could be joined onto this one, or take one of its stops (the walkbook's own page, for staff who can). */ joinable?: boolean } = {}) {
  if (!UUID_RE.test(walkbookId)) return null;
  const wb = await db().walkbook.findFirst({
    where: { id: walkbookId, job: { orgId } },
    select: {
      id: true,
      number: true,
      name: true,
      jobId: true,
      importId: true,
      job: { select: { title: true } },
      import: { select: { fileName: true, recordSource: true, purpose: true, license: true, deleteAfter: true } },
      stops: { orderBy: { stopNumber: "asc" }, select: STOP_SELECT },
      assignments: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
        select: { id: true, createdAt: true, engagementId: true, engagement: { select: { worker: { select: { displayName: true } } } } },
      },
    },
  });
  if (!wb) return null;
  const states = await loadStopStates(wb.stops.map((s) => s.id));
  const expired = !!wb.import && wb.import.deleteAfter.getTime() <= now.getTime();
  // The books that could be joined onto this one: the same job and file, with stops, held by nobody, and small enough together.
  const held = !!wb.assignments[0]?.engagementId;
  const askJoin = !!opts.joinable && !held && !expired && wb.stops.length > 0 && wb.stops.every((st) => st.address);
  const others = !askJoin ? [] : await db().walkbook.findMany({ where: { jobId: wb.jobId, importId: wb.importId, id: { not: wb.id }, stops: { some: {} } }, orderBy: { number: "asc" }, select: { id: true, number: true, name: true, _count: { select: { stops: true } } } });
  const otherHolders = await holders(others.map((o) => o.id));
  return {
    ...wb,
    // A file past its date shows no address even if its deletion hasn't run yet: the 30 days are a promise, not a schedule.
    stops: wb.stops.map((s) => ({ id: s.id, stopNumber: s.stopNumber, ...flat(expired ? null : s.address), result: states.get(s.id) ?? UNVISITED })),
    history: wb.assignments.map((a) => ({ id: a.id, at: a.createdAt, name: a.engagement?.worker.displayName ?? null })),
    // Whether someone holds it now: the newest row names an engagement.
    held,
    joinable: others.filter((o) => !otherHolders.get(o.id)?.engagementId && o._count.stops + wb.stops.length <= MAX_STOPS_PER_BOOK).map((o) => ({ id: o.id, number: o.number, name: o.name, stops: o._count.stops })),
    // …and the ones a single stop could move to: the same, but only room for one more is needed.
    movable: others.filter((o) => !otherHolders.get(o.id)?.engagementId && o._count.stops < MAX_STOPS_PER_BOOK).map((o) => ({ id: o.id, number: o.number, name: o.name, stops: o._count.stops })),
  };
}


// ---------------------------------------------------------------------------
// Deleting names and addresses
// ---------------------------------------------------------------------------

export type PurgeReason = "requested" | "expired" | "jobs_closed";

/** Days after the last job a file was cut for closes before its data is deleted: time to export the return file. */
export const CLOSED_GRACE_DAYS = 7;

/**
 * Deletes an import's addresses: the rows of ImportedAddress, and with them
 * the record IDs and every other column of the file. The stops stay
 * (addressId goes null), with their outcomes and poll answers, keyed by book
 * and stop number. It is the one place a file's personal data is removed, so
 * the three ways in (the organization's button, the 30 days running out,
 * every job it was cut for closing) all come through here. Safe to call twice.
 */
/** The purge deletes the file's rows and marks it purged: the second place allowed (voter-data-guard). */
export function purgeImport(...a: Parameters<typeof purgeImportInScope>): ReturnType<typeof purgeImportInScope> {
  return withVoterData("purge", () => purgeImportInScope(...a));
}

/**
 * What makes a file due for a scheduled purge: its 30 days are up, or it was cut for at least one job and for every
 * one of them the work is over (the job is closed AND its end date passed more than the grace ago; CLOSED alone only
 * means hiring has closed, and the people already hired keep walking; a job with no end date waits for the 30 days),
 * and no book was cut from it within the grace (someone has just been given it to walk). The one rule the daily
 * run's query and the purge's re-check under the lock both use.
 */
function dueNow(now: Date): Prisma.AddressImportWhereInput {
  const graceEnds = new Date(now.getTime() - CLOSED_GRACE_DAYS * 86_400_000);
  return {
    purgedAt: null,
    OR: [
      { deleteAfter: { lte: now } },
      {
        walkbooks: { some: {} },
        NOT: {
          walkbooks: {
            some: {
              OR: [
                { createdAt: { gt: graceEnds } },
                { job: { OR: [{ status: { not: "CLOSED" } }, { updatedAt: { gt: graceEnds } }, { endsAt: null }, { endsAt: { gt: graceEnds } }] } },
              ],
            },
          },
        },
      },
    ],
  };
}

async function purgeImportInScope(importId: string, reason: PurgeReason, actorId: string | null, now = new Date(), refresh = true): Promise<{ ok: true; addresses: number; already: boolean; notDue?: true } | Fail> {
  if (!UUID_RE.test(importId)) return { ok: false, reason: "File not found." };
  const out = await deleteImportRows(importId, reason, actorId, now);
  if (refresh && out.ok && out.addresses > 0) await refreshStatisticsInScope();
  return out;
}

/** After a run of purges (the daily one), the statistics refresh once rather than once per file. */
export function refreshImportStatistics(): Promise<void> {
  return withVoterData("purge", refreshStatisticsInScope);
}

/**
 * Postgres keeps samples of a table's values for its planner (pg_statistic), names and record IDs included. ANALYZE
 * replaces them with samples of the rows left, so after a purge the deleted rows' values go from there too, but only
 * while rows are left: when the table ends up empty, Postgres keeps the old samples (WALKBOOKS.md, Known limits). Only
 * a schema change clears those: turning off statistics on the stored columns, which is Caden's to approve. ANALYZE
 * runs outside the purge's transaction (it can't run inside one), and a failure doesn't undo the purge. Without owning
 * the table Postgres skips it with only a warning, so that is checked and said.
 */
async function refreshStatisticsInScope(): Promise<void> {
  try {
    const [own] = await db().$queryRaw<Array<{ owns: boolean }>>`
      SELECT pg_has_role(current_user, c.relowner, 'USAGE') AS owns FROM pg_class c WHERE c.oid = '"public"."ImportedAddress"'::regclass`;
    if (!own?.owns) {
      console.error("[turfcut] statistics refresh after a purge skipped: the app's database role doesn't own ImportedAddress");
      return;
    }
    await db().$executeRaw`ANALYZE "public"."ImportedAddress"`;
  } catch (e) {
    console.error("[turfcut] statistics refresh after a purge failed", (e as { code?: unknown })?.code ?? "error");
  }
}

async function deleteImportRows(importId: string, reason: PurgeReason, actorId: string | null, now: Date): Promise<{ ok: true; addresses: number; already: boolean; notDue?: true } | Fail> {
  return db().$transaction(
    async (tx) => {
    const imp = await tx.addressImport.findUnique({ where: { id: importId.toLowerCase() }, select: { id: true, purgedAt: true } });
    if (!imp) return { ok: false as const, reason: "File not found." };
    // Under the lock cutting takes, so a book can't be cut from addresses in the middle of being deleted.
    await lock(tx, `import:${imp.id}`);
    const again = await tx.addressImport.findUnique({ where: { id: imp.id }, select: { purgedAt: true } });
    if (again?.purgedAt) return { ok: true as const, addresses: 0, already: true };
    // A scheduled purge checks again, under the lock, that the file is still due: the daily run chose it earlier, and a
    // cut onto an open job since then (which takes this lock) means its addresses are in use. The organization's own
    // "delete now" is not a schedule: it always goes ahead.
    if (reason !== "requested" && !(await tx.addressImport.count({ where: { id: imp.id, ...dueNow(now) } }))) {
      return { ok: true as const, addresses: 0, already: false, notDue: true as const };
    }
    const gone = await tx.importedAddress.deleteMany({ where: { importId: imp.id } });
    await tx.addressImport.update({ where: { id: imp.id }, data: { purgedAt: now } });
    await tx.auditEvent.create({ data: { actorId, action: "address_import.purged", entityType: "AddressImport", entityId: imp.id, metadata: { reason, addresses: gone.count }, createdAt: now } });
    return { ok: true as const, addresses: gone.count, already: false };
    },
    // A purge waiting on a long cut's lock must not time out at the 5-second default.
    { timeout: PURGE_TX_TIMEOUT_MS, maxWait: PURGE_TX_WAIT_MS }
  );
}

/** The organization deletes one of its own files now, instead of waiting for the 30 days. */
export async function purgeOwnImport(actor: Staff, importId: string, now = new Date()): Promise<{ ok: true; addresses: number; already: boolean } | Fail> {
  if (!UUID_RE.test(importId)) return { ok: false, reason: "File not found." };
  const own = await db().addressImport.findFirst({ where: { id: importId.toLowerCase(), orgId: actor.orgId }, select: { id: true } });
  if (!own) return { ok: false, reason: "File not found." };
  return purgeImport(own.id, "requested", actor.profileId, now);
}

/** States whose voter-list law bars sending the data over the internet (Arizona, A.R.S. 16-168 F): their addresses are never sent to the geocoder. */
const NEVER_GEOCODED: readonly string[] = NEEDS_STATE_ACK;

/**
 * Map points for a file's addresses that have none, from the Census Bureau's geocoder (Caden, Dec 8 2026). Up to
 * GEOCODE_CHUNK addresses a call, in file order; the page asks again for the rest. What leaves Turfcut is the
 * street line, city, state and ZIP of each address: never a name, a unit, a record ID or another column, and
 * never an Arizona address. An address the service can't place is left without a point. Each call carries on
 * after the last row the call before it asked about (kept in that call's audit event), so a file whose first
 * addresses can't be placed still gets through to the rest; once a pass reaches the end, the next press starts
 * over and asks again about the ones still without a point.
 */
export async function geocodeImport(
  actor: Staff,
  importId: string,
  startAfter: number | null = null,
  geocode: (rows: readonly GeocodeRow[]) => Promise<Map<number, GeocodePoint> | null> = geocodeAddresses
): Promise<{ ok: true; placed: number; unplaced: number; left: number; skippedStates: number; next: number } | Fail> {
  if (!UUID_RE.test(importId)) return { ok: false, reason: "File not found." };
  const own = await db().addressImport.findFirst({ where: { id: importId.toLowerCase(), orgId: actor.orgId }, select: { id: true, purgedAt: true, deleteAfter: true } });
  if (!own) return { ok: false, reason: "File not found." };
  if (own.purgedAt) return { ok: false, reason: "This file's data has been deleted." };
  // Past its date nothing of it leaves Turfcut, deleted yet or not.
  if (own.deleteAfter.getTime() <= Date.now()) return { ok: false, reason: "This file is past its 30 days and is being deleted." };
  const missing = { importId: own.id, lat: null };
  // Where the last call stopped, unless it finished the file.
  let after = startAfter ?? 0;
  if (startAfter === null) {
    const last = await db().auditEvent.findFirst({ where: { action: "address_import.geocoded", entityId: own.id }, orderBy: { createdAt: "desc" }, select: { metadata: true } });
    const m = (last?.metadata ?? {}) as { next?: unknown; done?: unknown };
    if (typeof m.next === "number" && Number.isInteger(m.next) && m.next > 0 && m.done !== true) after = m.next;
  }
  const [skippedStates, batch] = await Promise.all([
    db().importedAddress.count({ where: { ...missing, state: { in: [...NEVER_GEOCODED] } } }),
    // In file order, from where the last call stopped, so addresses the service couldn't place aren't asked about again in the same run.
    db().importedAddress.findMany({ where: { ...missing, state: { notIn: [...NEVER_GEOCODED] }, rowNumber: { gt: after } }, orderBy: { rowNumber: "asc" }, take: GEOCODE_CHUNK, select: { id: true, rowNumber: true, line1: true, city: true, state: true, zip: true } }),
  ]);
  if (!batch.length) return { ok: true, placed: 0, unplaced: 0, left: 0, skippedStates, next: after };
  const points = await geocode(batch.map((b) => ({ line1: b.line1, city: b.city, state: b.state, zip: b.zip })));
  if (!points) return { ok: false, reason: "The Census Bureau's service didn't answer. Nothing was changed; try again in a moment." };
  let placed = 0;
  // One statement however many points: each goes to the row it was asked for, and only while that row still has none.
  const found = [...points].filter(([i]) => batch[i]);
  if (found.length) {
    placed = await db().$executeRaw(addressSql`
      UPDATE "public"."ImportedAddress" a SET "lat" = v.lat, "lng" = v.lng
      FROM unnest(${found.map(([i]) => batch[i].id)}::uuid[], ${found.map(([, pt]) => pt.lat)}::float8[], ${found.map(([, pt]) => pt.lng)}::float8[]) AS v(id, lat, lng)
      WHERE a."id" = v.id AND a."importId" = ${own.id}::uuid AND a."lat" IS NULL`);
  }
  const next = batch[batch.length - 1].rowNumber;
  const left = await db().importedAddress.count({ where: { ...missing, state: { notIn: [...NEVER_GEOCODED] }, rowNumber: { gt: next } } });
  await db().auditEvent.create({ data: { actorId: actor.profileId, action: "address_import.geocoded", entityType: "AddressImport", entityId: own.id, metadata: { asked: batch.length, placed, next, done: left === 0, service: "census-geocoder" } } });
  return { ok: true, placed, unplaced: batch.length - placed, left, skippedStates, next };
}

/** How many of a file's uncut doors the cut-by-area map dots. */
const CUT_POINTS_SHOWN = 1500;
/** The most dots the map of a job's walkbooks draws. */
const BOOK_POINTS_SHOWN = 2000;
/** How many of a file's addresses without a map point the walkbooks page lists. */
const UNPLACED_SHOWN = 20;

/** The most doors looked at for one area's count: past it, no number is given rather than a wrong one. */
const MAX_AREA_DOORS = 20_000;

/**
 * How many of an organization's doors that have a map point and are on one of its walkbooks lie inside a drawn
 * area (a door that is in two files counts once): the other half of "about 1,186 homes here, 412 on your walkbooks". A count and nothing else: only the two
 * coordinates are read, and only this organization's. Null when there are too many to count in one go.
 */
export async function countDoorsInArea(orgId: string, turf: TurfPolygon): Promise<number | null> {
  const box = boundsOf(turf);
  const rows = await db().$queryRaw<Array<{ lat: number; lng: number }>>(addressSql`
    SELECT DISTINCT ON (upper(a."line1"), upper(coalesce(a."unit", '')), a."zip") a."lat", a."lng" FROM "public"."ImportedAddress" a
    JOIN "public"."AddressImport" i ON i."id" = a."importId"
    WHERE i."orgId" = ${orgId}::uuid
      AND a."lat" BETWEEN ${box.south} AND ${box.north} AND a."lng" BETWEEN ${box.west} AND ${box.east}
      AND EXISTS (SELECT 1 FROM "public"."WalkbookStop" s WHERE s."addressId" = a."id")
    ORDER BY upper(a."line1"), upper(coalesce(a."unit", '')), a."zip", a."id"
    LIMIT ${MAX_AREA_DOORS + 1}`);
  if (rows.length > MAX_AREA_DOORS) return null;
  return rows.filter((r) => insideRing(r.lng, r.lat, turf.coordinates[0])).length;
}

/**
 * The 30 days, kept even when the daily run isn't (no CRON_SECRET, or it keeps failing): when staff open an
 * organization's walkbooks, that organization's files past their date are deleted there and then. Only the plain
 * expiry, never the early "jobs closed" rule, which is the daily run's. A few at a time, so the page isn't held up;
 * a failure is logged by its code and the page still loads (the overdue notice shows once a file is a day and a half late).
 */
export async function purgeExpiredForOrg(orgId: string, now = new Date(), max = 3): Promise<number> {
  let purged = 0;
  try {
    const due = await db().addressImport.findMany({ where: { orgId, purgedAt: null, deleteAfter: { lte: now } }, orderBy: { deleteAfter: "asc" }, select: { id: true }, take: max });
    const started = Date.now();
    for (const d of due) {
      // The page is waiting: stop after a few seconds and leave the rest to the next load or the daily run.
      if (Date.now() - started > 8_000) break;
      const r = await purgeImport(d.id, "expired", null, now, false);
      // A file found not due under the lock (its date was moved, say) is passed over, not counted.
      if (r.ok && !r.already && !r.notDue) purged++;
    }
    // One refresh of the planner's statistics for the lot, not one per file.
    if (purged > 0) await refreshImportStatistics();
  } catch (e) {
    console.error("[turfcut] expired address import not deleted on page load", (e as { code?: unknown })?.code ?? "error");
  }
  return purged;
}

/** One purge's transaction: up to this long waiting for a connection, and this long to run (it can wait on a cut's lock). */
export const PURGE_TX_WAIT_MS = 10_000;
export const PURGE_TX_TIMEOUT_MS = 30_000;
/**
 * How long the daily run starts new purges for. It is checked before each one, and one can then take up to
 * PURGE_TX_WAIT_MS + PURGE_TX_TIMEOUT_MS more, so the run's whole time stays inside the route's maxDuration (60 s):
 * a budget of 45 s could run to 85 s and be cut off with nothing reported. What is left goes the next day.
 */
export const PURGE_BUDGET_MS = 15_000;

/**
 * Deletes the names and addresses of every import that is due: its 30 days
 * are up, or every job it was cut for is closed and ended at least CLOSED_GRACE_DAYS ago
 * (time to export the return file). Run daily by the cron route. Oldest
 * first, in batches, within a time budget; one import failing is skipped for
 * this run and doesn't hold up the rest.
 */
export async function purgeDueImports(now = new Date(), budgetMs = PURGE_BUDGET_MS): Promise<{ purged: number; addresses: number; failed: number }> {
  const started = Date.now();
  const skip: string[] = [];
  // Chosen as due, then found not due under the lock (a cut since): passed over this run, not counted as failed.
  const passed: string[] = [];
  let purged = 0;
  let addresses = 0;
  for (;;) {
    if (Date.now() - started > budgetMs) break;
    const due = await db().addressImport.findMany({
      where: { ...dueNow(now), id: { notIn: [...skip, ...passed] } },
      orderBy: { deleteAfter: "asc" },
      select: { id: true, deleteAfter: true },
      take: 100,
    });
    if (!due.length) break;
    for (const d of due) {
      if (Date.now() - started > budgetMs) break;
      try {
        const r = await purgeImport(d.id, d.deleteAfter <= now ? "expired" : "jobs_closed", null, now, false);
        if (r.ok && r.notDue) passed.push(d.id);
        else if (r.ok && !r.already) {
          purged++;
          addresses += r.addresses;
        } else skip.push(d.id);
      } catch (e) {
        skip.push(d.id);
        console.error("[turfcut] address import purge failed", d.id, (e as { code?: unknown })?.code ?? "error");
      }
    }
  }
  if (addresses > 0) await refreshImportStatistics();
  return { purged, addresses, failed: skip.length ? await failedCount(skip) : 0 };
}

/** Of the ids skipped in a run, how many are still not purged (those that failed rather than were already done). */
async function failedCount(ids: string[]): Promise<number> {
  return db().addressImport.count({ where: { id: { in: ids }, purgedAt: null } });
}
