"use server";

import { revalidatePath } from "next/cache";
import { requireArea } from "@/lib/employer-session";
import { assignWalkbook, cutWalkbooks, previewCut, type CutPreview, geocodeImport, handOutRest, importAddresses, joinWalkbooks, moveStop, purgeOwnImport, splitWalkbook, takeBackFromLeft } from "@/lib/walkbooks-data";
import { HAND_OUT_AT_ONCE, MAX_FILE_BYTES } from "@/lib/walkbooks";
import { UUID_RE } from "@/lib/jobs";
import { check } from "@/lib/rate-limit";
import type { ActionState } from "@/app/jobs/actions";
import { orTryAgain, TRY_AGAIN } from "@/lib/try-again";

export interface WalkbookFormState {
  ok: boolean;
  message: string;
  errors: Record<string, string>;
  /** The doors changed since the preview the cut was sent with: nothing was made; preview again. */
  changed?: boolean;
}

export type CutPreviewState = { ok: true; preview: CutPreview } | { ok: false; message: string; errors: Record<string, string> };

/**
 * What "Create walkbooks" would make from these inputs, made by nothing: the cut itself, stopped before writing.
 * Sent when the organizer asks (never while drawing), with the same fields the cut form sends.
 */
export async function previewCutAction(raw: { jobId?: unknown; importId?: unknown; cutBy?: unknown; stopsPerBook?: unknown; bookCount?: unknown; turfArea?: unknown; partyFilter?: unknown }): Promise<CutPreviewState> {
  const actor = await staff();
  const input = raw && typeof raw === "object" ? raw : {};
  const verdict = await check("walkbook-preview", actor.profileId);
  if (verdict === "unavailable") return { ok: false, message: "Previews are unavailable right now. Try again in a moment.", errors: {} };
  if (verdict === "limited") return { ok: false, message: "That's a lot of previews in a minute. Wait a moment, then preview again.", errors: {} };
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const area = input.turfArea === null || input.turfArea === undefined ? null : text(input.turfArea);
  if (area === "") return { ok: false, message: "Draw the area first: three or more corners.", errors: {} };
  const r = await orTryAgain("walkbook preview", () => previewCut(actor, text(input.jobId), text(input.importId), text(input.stopsPerBook), new Date(), area, { by: text(input.cutBy), count: text(input.bookCount), party: text(input.partyFilter) }));
  if (!r) return { ok: false, message: TRY_AGAIN, errors: {} };
  if (!r.ok) return { ok: false, message: r.reason, errors: r.errors ?? {} };
  return { ok: true, preview: { doors: r.doors, booked: r.booked, noPoint: r.noPoint, outside: r.outside, sizes: r.sizes, firstNumber: r.firstNumber, key: r.key, points: r.points, problem: r.problem, party: r.party, notParty: r.notParty, noParty: r.noParty } };
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Running the field (owners and supervisors, or a custom role granted it) is who prepares walkbooks. */
async function staff() {
  const s = await requireArea("field");
  return { profileId: s.userId, orgId: s.orgId };
}

const changed = (jobId: string) => {
  revalidatePath(`/jobs/${jobId}/walkbooks`, "layout");
  revalidatePath("/walkbooks");
};

export async function importAddressesAction(_prev: WalkbookFormState, fd: FormData): Promise<WalkbookFormState> {
  const actor = await staff();
  const jobId = str(fd, "jobId");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a CSV file.", errors: { file: "Choose a CSV file." } };
  // Next has already parsed the body (capped by serverActions.bodySizeLimit); this keeps the reader to the file limit.
  if (file.size > MAX_FILE_BYTES) return { ok: false, message: "The file is over 2 MB.", errors: { file: "The file is over 2 MB. Split it, or keep only the address columns." } };
  const verdict = await check("address-file", actor.orgId);
  if (verdict === "unavailable") return { ok: false, message: "Imports are unavailable right now. Try again in a moment.", errors: {} };
  if (verdict === "limited") return { ok: false, message: "Your organization has imported a lot of files today. Try again tomorrow.", errors: {} };
  const text = await file.text();
  const r = await importAddresses(actor, { fileName: file.name, recordSource: fd.get("recordSource"), purpose: fd.get("purpose"), license: fd.get("license"), authorized: fd.get("authorized"), sourceSystem: fd.get("sourceSystem"), ackAZ: fd.get("ackAZ") }, text);
  if (!r.ok) return { ok: false, message: r.reason, errors: r.errors ?? {} };
  if (UUID_RE.test(jobId)) changed(jobId);
  // Said at import, so a party column read wrong (codes Turfcut doesn't know, the wrong column) shows now, not at the cut.
  const c = r.partyCounts;
  const n = (k: number) => k.toLocaleString("en-US");
  const party = !r.partyColumn || !c
    ? ""
    : c.democratic + c.republican === 0
      ? ` Party column "${r.partyColumn}" found, but no door reads as Democratic or Republican: check its codes before cutting by party.`
      : ` Party column "${r.partyColumn}": ${n(c.democratic)} ${c.democratic === 1 ? "door" : "doors"} with a Democrat, ${n(c.republican)} with a Republican, ${n(c.none)} with no party listed.`;
  return { ok: true, message: `Imported ${r.kept.toLocaleString("en-US")} ${r.kept === 1 ? "address" : "addresses"}${r.skipped ? `; ${r.skipped.toLocaleString("en-US")} ${r.skipped === 1 ? "row" : "rows"} skipped` : ""}.${party} Cut them into walkbooks below.`, errors: {} };
}

/** The most books "hand them out" gives straight after a cut: the cut has used part of the request's minute. */
const HAND_OUT_WITH_CUT = 20;

export async function cutWalkbooksAction(_prev: WalkbookFormState, fd: FormData): Promise<WalkbookFormState> {
  const actor = await staff();
  // "Only doors inside an area I draw": the map's drawing travels as text. Ticked with nothing drawn is a mistake, never a whole-file cut.
  const area = fd.get("inArea") === "on" ? str(fd, "turfArea") : null;
  if (area === "") return { ok: false, message: "Draw the area first: tap the map at three or more corners.", errors: {} };
  // From a preview, always: the cut takes exactly the doors it showed, or refuses. Without one nothing is cut.
  const expectKey = str(fd, "previewKey");
  if (!expectKey) return { ok: false, message: "Preview first: the cut makes exactly what the preview shows.", errors: {} };
  const r = await orTryAgain("walkbook cut", () => cutWalkbooks(actor, str(fd, "jobId"), str(fd, "importId"), str(fd, "stopsPerBook"), new Date(), area, { by: str(fd, "cutBy"), count: str(fd, "bookCount"), party: str(fd, "partyFilter") }, { expectKey }));
  if (!r) return { ok: false, message: TRY_AGAIN, errors: {} };
  if (!r.ok) return { ok: false, message: r.reason, errors: r.errors ?? {}, ...("changed" in r && r.changed ? { changed: true } : {}) };
  changed(r.jobId);
  const repeats = r.repeats ? ` ${r.repeats.toLocaleString("en-US")} ${r.repeats === 1 ? "address was" : "addresses were"} already on this job's walkbooks and left out.` : "";
  const elsewhere = r.left - r.byParty;
  const left = elsewhere ? ` ${elsewhere.toLocaleString("en-US")} outside the area or without a map point ${elsewhere === 1 ? "is" : "are"} left for a later cut.` : "";
  const byParty = r.byParty ? ` ${r.byParty.toLocaleString("en-US")} left out by party ${r.byParty === 1 ? "stays" : "stay"} in the file.` : "";
  // "Hand them out": only the books this cut made, by the page's own rule (one each, to hired workers holding
  // none, in the order they joined), and fewer at once than the page's button since the cut shares the request.
  // A cut that worked stays a success whatever the hand-out did; what it did is said.
  let handed = "";
  if (fd.get("handOut") === "on") {
    const h = await orTryAgain("walkbook hand-out", () => handOutRest(actor, r.jobId, new Date(), { from: r.firstNumber, to: r.firstNumber + r.books - 1, max: HAND_OUT_WITH_CUT }));
    if (!h || !h.ok) handed = " Not handed out: use Hand out above.";
    else {
      changed(r.jobId);
      const more = !h.stopped && h.given >= HAND_OUT_WITH_CUT && r.books > h.given ? " Use Hand out above for the rest." : "";
      const meanwhile = h.skipped ? ` ${h.skipped} left as ${h.skipped === 1 ? "it was" : "they were"}: things changed while this ran.` : "";
      if (h.stopped) handed = ` ${h.given ? `${h.given} handed out, then it stopped` : "None handed out"}: ${h.stopped}${meanwhile}`;
      else if (h.given) handed = ` ${h.given} handed out.${meanwhile}${more}`;
      else handed = h.skipped ? meanwhile : " Nobody free to take one: hire, or take a book back, then use Hand out above.";
    }
  }
  return { ok: true, message: `Made ${r.books} ${r.books === 1 ? "walkbook" : "walkbooks"} from ${r.stops.toLocaleString("en-US")} ${r.stops === 1 ? "door" : "doors"}.${repeats}${left}${byParty}${handed}`, errors: {} };
}

export async function assignWalkbookAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const engagementId = str(fd, "engagementId");
  const r = await orTryAgain("walkbook hand-out", () => assignWalkbook(actor, str(fd, "walkbookId"), engagementId));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  if (r.changed) changed(r.jobId);
  return { ok: true, message: !r.changed ? "No change." : engagementId ? "Handed over. It's on their phone now." : "Taken back. Nobody holds it now." };
}

/** Every book held by someone no longer hired on the job comes back, so it can be handed out again. */
export async function takeBackLeftAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const r = await orTryAgain("walkbook take-back", () => takeBackFromLeft(actor, str(fd, "jobId")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  changed(r.jobId);
  const n = `${r.taken} ${r.taken === 1 ? "walkbook" : "walkbooks"}`;
  const meanwhile = r.skipped ? ` ${r.skipped} ${r.skipped === 1 ? "was left as it was" : "were left as they were"}: things changed while this ran.` : "";
  const more = r.taken + r.skipped >= HAND_OUT_AT_ONCE ? " Press again for any left." : "";
  if (r.stopped) return { ok: false, message: `${r.taken ? `Took back ${n}, then stopped` : "Nothing taken back"}: ${r.stopped}${meanwhile}` };
  return { ok: true, message: `${r.taken ? `Took back ${n}.` : "No change."}${meanwhile}${more}` };
}

/** One walkbook becomes two: the stops after the chosen one move to a new book. Only a book nobody holds. */
export async function splitWalkbookAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const r = await orTryAgain("walkbook split", () => splitWalkbook(actor, str(fd, "walkbookId"), str(fd, "after")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  changed(r.jobId);
  return { ok: true, message: `Split. ${r.moved} ${r.moved === 1 ? "stop is" : "stops are"} now Book ${r.newNumber}.` };
}

/** Another walkbook's stops onto the end of this one. */
export async function joinWalkbooksAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const r = await orTryAgain("walkbook join", () => joinWalkbooks(actor, str(fd, "walkbookId"), str(fd, "fromId")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  changed(r.jobId);
  return { ok: true, message: `Joined. Book ${r.fromNumber}'s ${r.moved} ${r.moved === 1 ? "stop is" : "stops are"} now at the end of this walkbook (${r.total} in all).` };
}

/** One stop to the end of another walkbook. */
export async function moveStopAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const r = await orTryAgain("walkbook stop move", () => moveStop(actor, str(fd, "walkbookId"), str(fd, "stopId"), str(fd, "toId")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  changed(r.jobId);
  return { ok: true, message: `Moved. It is now stop ${r.toStopNumber} of Book ${r.toNumber}.` };
}

/** The unheld books, one each, to the hired workers who hold none, in the order they joined the job. */
export async function handOutRestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const r = await orTryAgain("walkbook hand-out", () => handOutRest(actor, str(fd, "jobId")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  // Always: a press that only skipped or stopped still means the page's plan was out of date.
  changed(r.jobId);
  const n = `${r.given} ${r.given === 1 ? "walkbook" : "walkbooks"}`;
  const meanwhile = r.skipped ? ` ${r.skipped} ${r.skipped === 1 ? "was" : "were"} left as ${r.skipped === 1 ? "it was" : "they were"}: things changed while this ran.` : "";
  if (r.stopped) return { ok: false, message: `${r.given ? `Handed out ${n}, then stopped` : "Nothing handed out"}: ${r.stopped}${meanwhile}` };
  return { ok: true, message: `${r.given ? `Handed out ${n}. Each is on its worker's phone now.` : "No change."}${meanwhile}` };
}

/** The organization deletes a file's names and addresses now, instead of waiting for the 30 days. Stops, outcomes and poll answers stay. */
export async function deleteFileDataAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const r = await orTryAgain("file delete", () => purgeOwnImport(actor, str(fd, "importId")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  const jobId = str(fd, "jobId").toLowerCase();
  if (UUID_RE.test(jobId)) revalidatePath(`/jobs/${jobId}/walkbooks`, "layout");
  revalidatePath("/walkbooks");
  return { ok: true, message: r.already ? "Already deleted." : `Deleted ${r.addresses.toLocaleString("en-US")} ${r.addresses === 1 ? "address" : "addresses"} and everything stored with them.` };
}

/**
 * Map points for a file's addresses that have none, from the Census Bureau's geocoder: up to 1,000 a press, in file
 * order. Street, city, state and ZIP are sent; never a name or another column, and never an Arizona address.
 */
export async function geocodeFileAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await staff();
  const verdict = await check("census-geocode", actor.orgId);
  if (verdict !== "ok") return { ok: false, message: verdict === "limited" ? "That's a lot of requests this hour. Try again later." : TRY_AGAIN };
  const r = await orTryAgain("file geocode", () => geocodeImport(actor, str(fd, "importId")));
  if (!r) return { ok: false, message: TRY_AGAIN };
  if (!r.ok) return { ok: false, message: r.reason };
  const jobId = str(fd, "jobId").toLowerCase();
  if (UUID_RE.test(jobId)) revalidatePath(`/jobs/${jobId}/walkbooks`, "layout");
  revalidatePath("/walkbooks");
  const n = (x: number) => x.toLocaleString("en-US");
  if (r.placed === 0 && r.unplaced === 0) return { ok: true, message: r.skippedStates ? "Nothing to place: the rest are Arizona addresses, which aren't sent." : "Every address already has a map point." };
  return { ok: true, message: `Placed ${n(r.placed)}${r.unplaced ? `; ${n(r.unplaced)} couldn't be found` : ""}.${r.left ? ` ${n(r.left)} more to go: press again.` : ""}` };
}
