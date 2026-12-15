/* W1 acceptance checks: file-to-walkbook on real Postgres. Every column and the record ID are kept (names, party, vote history: never shown to a worker or staff screen), a few risk columns never are, and the names and addresses are deleted after 30 days, on request, or when the jobs close (stops and outcomes stay); cutting numbers books and never puts an address on two of a job's books; only hired workers hold books; holding is append-only history; the jurisdiction hard stop freezes handing out work; workers see only what they hold now (tests/acceptance/run.sh). */
import { db } from "@/lib/db";
import { withVoterData } from "@/lib/voter-data-guard";
import { createJob, publishJob } from "@/lib/jobs-data";
import { validateJob } from "@/lib/jobs";
import { claimJob } from "@/lib/engagements-data";
import { randomUUID } from "node:crypto";
import { handOutPlan } from "@/lib/walkbooks";
import { assignWalkbook, countDoorsInArea, cutWalkbooks, previewCut, geocodeImport, handOutRest, importAddresses, joinWalkbooks, loadJobWalkbooks, loadWalkbookForStaff, moveStop, purgeDueImports, purgeExpiredForOrg, purgeImport, purgeOwnImport, splitWalkbook, takeBackFromLeft } from "@/lib/walkbooks-data";
import { loadWorkerWalkbooks } from "@/lib/walkbooks-worker-data";
import { recordStopOutcome } from "@/lib/stop-outcomes-data";
import { loadConsole, loadExportRows, loadStopHistory } from "@/lib/stop-console-data";
import { exportCsv, parseConsoleQuery } from "@/lib/stop-console";

const ORG = "00000000-0000-0000-0000-000000000001";
const OTHER_ORG = "00000000-0000-0000-0000-0000000000ff";
const OWNER = "00000000-0000-0000-0000-0000000000aa";
const W = ["00000000-0000-0000-0000-000000000101", "00000000-0000-0000-0000-000000000102", "00000000-0000-0000-0000-000000000103"];
const JOB = "00000000-0000-0000-0000-000000000011";
let fails = 0;
/** A check that looks at what was stored: allowed to read the import's columns, like the importer (voter-data-guard). */
const inspect = <T,>(fn: () => PromiseLike<T>) => withVoterData("acceptance check", fn);
const check = (l: string, c: unknown, d?: unknown) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}`, d ?? ""); } };

const FILE = [
  "Voter ID,First Name,Last Name,Party,Residence Address,Apt,City,State,Zip,2024 General,SSN,Latitude,Longitude",
  "V1,Ada,Lovelace,DEM,12 Elm St,,Denver,CO,80202,Y,123-45-6789,39.75,-104.99",
  "V2,Alan,Turing,REP,11 Elm St,,Denver,CO,80202,N,222-33-4444,,",
  "V3,Grace,Hopper,UNA,13 Elm St,Unit 2,Denver,CO,80202,Y,333-22-1111,,",
  "V4,Linus,T,LIB,5 Ash Ave,,Denver,CO,80202,Y,444-55-6666,,",
  "V5,No,Address,DEM,,,Denver,CO,80202,Y,555-66-7777,,",
].join("\n");
const META = { fileName: "county.csv", recordSource: "County voter file, Oct 2026", purpose: "Door canvassing on this job", license: "County public-records terms", authorized: "on" };

(async () => {
  const p = db();
  await p.profile.createMany({ data: [{ id: OWNER, role: "OWNER", orgId: ORG, displayName: "Maya Chen" }] });
  await p.organization.update({ where: { id: ORG }, data: { approved: true, contractorTermsSignedAt: new Date(), classificationReviewedAt: new Date() } });
  await p.organization.create({ data: { id: OTHER_ORG, name: "Other org" } });
  const seeded = await p.job.findUniqueOrThrow({ where: { id: JOB } });
  const year = new Date().getUTCFullYear() + 1;
  const job = await createJob(ORG, OWNER, (() => {
    const v = validateJob({
      type: "CANVASS", title: "Walkbook test", jurisdictionId: seeded.jurisdictionId, startsAt: `${year}-03-01`, endsAt: `${year}-04-01`, city: "Denver", state: "CO",
      compensationMethod: "HOURLY", payRate: "24", headcount: "40", hiringModes: ["instant_claim"], campaignType: "ballot_measure", affiliation: "nonpartisan",
      message: "Talk to voters.", contactEmergency: "a", contactDisputes: "b", contactLostMaterials: "c", launchMode: "SELF",
    });
    if (!v.ok) throw new Error(JSON.stringify(v.errors));
    return v.value;
  })());
  check("the job publishes", (await publishJob(job.id, ORG, OWNER)).ok);
  const owner = { profileId: OWNER, orgId: ORG };

  // --- Import: the address, the record ID and every other column ---
  const noMeta = await importAddresses(owner, { fileName: "x.csv" }, FILE);
  check("an import needs a source, purpose, license and the authorization box", !noMeta.ok && ["recordSource", "purpose", "license", "authorized"].every((k) => noMeta.errors?.[k]), noMeta);
  const imp = await importAddresses(owner, META, FILE);
  check("an authorized file imports: four addresses kept, one row skipped", imp.ok && imp.kept === 4 && imp.skipped === 1, imp);
  const importId = imp.ok ? imp.importId : "";
  const stored = await inspect(() => p.importedAddress.findMany({ where: { importId } }));
  const addrOnly = JSON.stringify(stored.map((a) => ({ line1: a.line1, unit: a.unit, city: a.city, state: a.state, zip: a.zip, lat: a.lat, lng: a.lng })));
  check("the address fields carry no name, party or ID: those live in the row's own data", !/Ada|Lovelace|Turing|Hopper|DEM|REP|UNA|LIB|V1|V2|123-45/.test(addrOnly), addrOnly);
  const ada = stored.find((r) => r.line1 === "12 Elm St")!;
  check("the source record ID is kept, and every other column with it (names, party, vote history), and the parties at the door", ada.sourceRecordId === "V1" && JSON.stringify(Object.entries(ada.sourceData as Record<string, string>).sort()) === JSON.stringify(Object.entries({ "First Name": "Ada", "Last Name": "Lovelace", Party: "DEM", "2024 General": "Y", __turfcut_parties__: "democratic" }).sort()), ada);
  check("a government ID column is never stored: the SSN is nowhere in the database", !JSON.stringify(stored).includes("123-45") && (await inspect(() => p.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "ImportedAddress" WHERE "sourceData"::text LIKE '%-45-%' OR "sourceData"::text LIKE '%SSN%'`)))[0].n === 0);
  const rec = await inspect(() => p.addressImport.findUniqueOrThrow({ where: { id: importId } }));
  check("the import says what it left out by name: just the SSN column", JSON.stringify(rec.droppedColumns) === JSON.stringify(["SSN"]), rec.droppedColumns);
  check("it will be deleted in 30 days, and nothing has been deleted yet", rec.purgedAt === null && Math.abs(rec.deleteAfter.getTime() - rec.createdAt.getTime() - 30 * 86_400_000) < 1000, [rec.deleteAfter, rec.createdAt]);
  check("the point is kept only where the file gave it", stored.filter((s) => s.lat !== null).length === 1);
  const az = await importAddresses(owner, META, "address,city,state,zip\n1 Cactus Rd,Phoenix,AZ,85001\n");
  check("a file with Arizona addresses needs its own acknowledgement (A.R.S. 16-168)", !az.ok && !!az.errors?.ackAZ, az);
  check("…and imports once it is given", (await importAddresses(owner, { ...META, ackAZ: "on" }, "address,city,state,zip\n1 Cactus Rd,Phoenix,AZ,85001\n")).ok);
  const sys = await importAddresses(owner, { ...META, sourceSystem: "NGP" }, FILE);
  check("a source system outside the list is refused", !sys.ok && !!sys.errors?.sourceSystem, sys);
  check("importing is audited", !!(await p.auditEvent.findFirst({ where: { entityId: importId, action: "address_import.created" } })));

  // --- Cut ---
  const otherCut = await cutWalkbooks({ profileId: OWNER, orgId: OTHER_ORG }, job.id, importId, "2");
  check("another organization can't cut on the job", !otherCut.ok && /not found/.test(otherCut.reason), otherCut);
  const badPer = await cutWalkbooks(owner, job.id, importId, "0");
  check("stops per book is checked", !badPer.ok && !!badPer.errors?.stopsPerBook, badPer);
  const cut = await cutWalkbooks(owner, job.id, importId, "2");
  check("cutting four addresses two to a book makes books 1 and 2", cut.ok && cut.books === 2 && cut.stops === 4, cut);
  const again = await cutWalkbooks(owner, job.id, importId, "2");
  check("cutting the same file again finds nothing left", !again.ok && /already on one/.test(again.reason), again);
  const page = await loadJobWalkbooks(ORG, job.id);
  check("books are numbered and named in walking order", page?.books.map((b) => `${b.number}:${b.name}:${b.stops}`).join("|") === "1:Book 1 · Ash Ave to Elm St:2|2:Book 2 · Elm St:2", page?.books);
  const b1 = await loadWalkbookForStaff(ORG, page!.books[0].id);
  check("stops go odd side up, then even: 5 Ash, 11 Elm, then 13 Elm and 12 Elm", b1?.stops.map((s) => s.line1).join("|") === "5 Ash Ave|11 Elm St" && (await loadWalkbookForStaff(ORG, page!.books[1].id))?.stops.map((s) => s.line1).join("|") === "13 Elm St|12 Elm St", b1?.stops);
  check("another organization can't read a walkbook", (await loadWalkbookForStaff(OTHER_ORG, page!.books[0].id)) === null && (await loadJobWalkbooks(OTHER_ORG, job.id)) === null);
  check("the import shows nothing left to cut on this job", page?.imports.find((i) => i.id === importId)?.unassigned === 0, page?.imports);

  // --- Assign: hired workers only ---
  const [book1, book2] = page!.books.map((b) => b.id);
  const notHired = await p.engagement.create({ data: { jobId: job.id, workerId: W[2], status: "APPLIED" } });
  const applicant = await assignWalkbook(owner, book1, notHired.id);
  check("an applicant can't hold a walkbook", !applicant.ok && /hired/.test(applicant.reason), applicant);
  const h0 = await claimJob(W[0], W[0], job.id);
  const h1 = await claimJob(W[1], W[1], job.id);
  const e0 = h0.ok ? h0.engagementId : "";
  const e1 = h1.ok ? h1.engagementId : "";
  check("two workers are hired", !!e0 && !!e1, { h0, h1 });
  const otherAssign = await assignWalkbook({ profileId: OWNER, orgId: OTHER_ORG }, book1, e0);
  check("another organization can't hand out the job's walkbook", !otherAssign.ok && /not found/.test(otherAssign.reason), otherAssign);

  // Jurisdiction hard stop.
  await p.jurisdictionProfile.update({ where: { id: seeded.jurisdictionId }, data: { isCurrent: false } });
  const frozen = await assignWalkbook(owner, book1, e0);
  await p.jurisdictionProfile.update({ where: { id: seeded.jurisdictionId }, data: { isCurrent: true } });
  check("a superseded jurisdiction freezes handing out walkbooks, with the reason", !frozen.ok && /frozen/.test(frozen.reason), frozen);

  const a1 = await assignWalkbook(owner, book1, e0);
  const same = await assignWalkbook(owner, book1, e0);
  check("a hired worker gets book 1; handing it to them again changes nothing", a1.ok && a1.changed && same.ok && !same.changed, { a1, same });
  check("the worker sees book 1 with its stops, and nothing else", JSON.stringify((await loadWorkerWalkbooks(W[0])).map((b) => [b.number, b.stops.length])) === "[[1,2]]");
  check("the other worker sees nothing", (await loadWorkerWalkbooks(W[1])).length === 0);
  const told = await p.notification.findMany({ where: { kind: "WALKBOOK_ASSIGNED" }, select: { engagementId: true, recipient: { select: { worker: { select: { id: true } } } } } });
  check("the worker is told once, about their own engagement; the refused and the unchanged hand-overs told nobody", told.length === 1 && told[0].engagementId === e0 && told[0].recipient.worker?.id === W[0], told);

  // Concurrent hand-offs leave one clear holder.
  await Promise.all([assignWalkbook(owner, book2, e0), assignWalkbook(owner, book2, e1)]);
  const holders2 = (await loadJobWalkbooks(ORG, job.id))!.books.find((b) => b.id === book2)!.holder;
  const seen0 = (await loadWorkerWalkbooks(W[0])).some((b) => b.id === book2);
  const seen1 = (await loadWorkerWalkbooks(W[1])).some((b) => b.id === book2);
  check("two hand-offs at once: exactly one worker holds book 2", !!holders2 && seen0 !== seen1, { holders2, seen0, seen1 });
  check("a second book handed to a worker who hasn't read the first notice adds no second one", (await p.notification.count({ where: { kind: "WALKBOOK_ASSIGNED", engagementId: e0 } })) === 1);

  // The same race with the id in upper case on one side: the lock is keyed on the id as the database has it.
  await assignWalkbook(owner, book2, "");
  const mixed = await Promise.all([assignWalkbook(owner, book2.toUpperCase(), e0), assignWalkbook(owner, book2, e1.toUpperCase())]);
  const rows2 = await p.walkbookAssignment.findMany({ where: { walkbookId: book2 }, orderBy: { createdAt: "asc" } });
  const times = rows2.map((r) => r.createdAt.getTime());
  check("…and in mixed case: both go through one lock, each row strictly after the one before", mixed.every((m) => m.ok) && times.every((t, i) => i === 0 || t > times[i - 1]), { mixed, times });
  check("a hand-off with no worker field at all takes the book back instead of failing", (await assignWalkbook(owner, book2, undefined)).ok);

  const moved = await assignWalkbook(owner, book1, e1);
  check("handing book 1 to someone else moves it", moved.ok && !(await loadWorkerWalkbooks(W[0])).some((b) => b.id === book1) && (await loadWorkerWalkbooks(W[1])).some((b) => b.id === book1));
  const back = await assignWalkbook(owner, book1, "");
  check("taking book 1 back leaves it with nobody", back.ok && (await loadJobWalkbooks(ORG, job.id))!.books.find((b) => b.id === book1)!.holder === null && !(await loadWorkerWalkbooks(W[1])).some((b) => b.id === book1));
  const hist = await loadWalkbookForStaff(ORG, book1);
  check("the history keeps every hand-off, newest first", hist?.history.map((h) => h.name ?? "nobody").length === 3 && hist.history[0].name === null, hist?.history);
  check("each hand-off is audited", (await p.auditEvent.count({ where: { entityId: book1, action: { in: ["walkbook.assigned", "walkbook.returned"] } } })) === 3);

  // Append-only: the database refuses edits to the history.
  const row = await p.walkbookAssignment.findFirstOrThrow({ where: { walkbookId: book1 } });
  let refusedUpdate = false;
  let refusedDelete = false;
  try { await p.walkbookAssignment.update({ where: { id: row.id }, data: { engagementId: null } }); } catch { refusedUpdate = true; }
  try { await p.walkbookAssignment.delete({ where: { id: row.id } }); } catch { refusedDelete = true; }
  check("the database refuses to change or delete who held a walkbook", refusedUpdate && refusedDelete);

  // A worker who is no longer hired stops seeing the book they hold.
  await assignWalkbook(owner, book1, e0);
  await p.engagement.update({ where: { id: e0 }, data: { status: "CANCELLED" } });
  check("a cancelled engagement sees no walkbooks", (await loadWorkerWalkbooks(W[0])).length === 0);
  const stale = (await loadJobWalkbooks(ORG, job.id))!.books.find((b) => b.id === book1)!.holder;
  check("staff see the holder is no longer hired", stale?.stillHired === false, stale);

  const imp2 = await importAddresses(owner, META, FILE.replace(/Elm St/g, "Oak St").replace(/Ash Ave/g, "Fir Ave"));
  const racing = imp2.ok ? await Promise.all([cutWalkbooks(owner, job.id.toUpperCase(), imp2.importId, "1"), cutWalkbooks(owner, job.id, imp2.importId, "1")]) : [];
  const after = await p.walkbook.findMany({ where: { jobId: job.id }, orderBy: { number: "asc" } });
  check("two cuts at once (one id in upper case): one cuts, the other finds nothing left; numbers carry on, no gaps", racing.filter((r) => r.ok).length === 1 && after.map((b) => b.number).join(",") === "1,2,3,4,5,6", { racing, n: after.map((b) => b.number) });

  // The same file imported twice: its doors are already on the job's books, so nothing new is cut.
  const dup = await importAddresses(owner, META, FILE);
  const dupCut = dup.ok ? await cutWalkbooks(owner, job.id, dup.importId, "2") : null;
  const dupLeft = dup.ok ? (await loadJobWalkbooks(ORG, job.id))!.imports.find((i) => i.id === dup.importId)?.unassigned : -1;
  check("…and the page doesn't offer that import as having anything left to cut", dupLeft === 0, dupLeft);
  check("the same doors from a second import aren't put on a second walkbook", !!dupCut && !dupCut.ok && /already on one/.test(dupCut.reason), dupCut);
  const mixedFile = FILE + "\nV6,New,Person,DEM,7 Ash Ave,,Denver,CO,80202,Y,,,";
  const part = await importAddresses(owner, META, mixedFile);
  const partCut = part.ok ? await cutWalkbooks(owner, job.id, part.importId, "50") : null;
  check("…and a file with one new door cuts just that one, counting the repeats", !!partCut && partCut.ok && partCut.stops === 1 && partCut.repeats === 4, partCut);


  // --- The stored columns never reach a screen; the export carries the record ID ---
  await assignWalkbook(owner, book2, e1);
  const b2stops = (await loadWalkbookForStaff(ORG, book2))!.stops;
  const worker1 = { workerId: W[1], profileId: W[1] };
  await recordStopOutcome(worker1, b2stops[0].id, randomUUID(), { outcome: "DONE" });
  const NAMES = /\b(Ada|Lovelace|Alan|Turing|Grace|Hopper|Linus|DEM|REP|UNA|LIB|V1|V2|V3|V4|123-45-6789)\b/;
  const screens = JSON.stringify([await loadWorkerWalkbooks(W[1]), await loadWalkbookForStaff(ORG, book2), await loadJobWalkbooks(ORG, job.id), (await loadConsole(ORG, job.id, parseConsoleQuery({})))!.stops]);
  check("no name, party, record ID or vote history is on a worker's page, a staff walkbook, the job page or the console", !NAMES.test(screens) && screens.includes("Elm St"), screens.match(NAMES)?.[0]);
  const ex = await loadExportRows(ORG, job.id, { outcome: null, bookId: null, holderId: null });
  const csv = ex.ok ? exportCsv(ex.rows, ex.pollColumns) : "";
  check("the staff export carries each stop's source record ID (to match a return file), and no name or party", ex.ok && /"V[1-4]"/.test(csv) && !/Ada|Lovelace|Turing|Hopper|DEM|REP/.test(csv) && csv.split("\r\n")[0].includes("Source record ID"), csv.split("\r\n").slice(0, 2));

  // --- Deleting names and addresses ---
  const before = { stops: await p.walkbookStop.count(), outcomes: await p.stopOutcome.count(), rows: await p.importedAddress.count({ where: { importId } }) };
  const stopIds = (await p.walkbookStop.findMany({ select: { id: true } })).map((x) => x.id);
  check("before deleting: the file's four addresses are stored", before.rows === 4, before);
  check("another organization can't delete the file's data, and a bad id is 'not found'", !(await purgeOwnImport({ profileId: OWNER, orgId: OTHER_ORG }, importId)).ok && !(await purgeOwnImport(owner, "nope")).ok);
  // The planner's samples of the table (pg_stats) hold the file's values too, once the table is analyzed.
  const sampled = () => inspect(() => p.$queryRawUnsafe<Array<{ v: string | null }>>(`SELECT concat(most_common_vals::text, ' ', histogram_bounds::text) AS v FROM pg_stats WHERE tablename = 'ImportedAddress'`)).then((r) => r.map((x) => x.v ?? "").join(" "));
  await inspect(() => p.$executeRawUnsafe(`ANALYZE "public"."ImportedAddress"`));
  check("the planner's samples of the table hold the file's names before it is deleted (so the purge has to clear them)", /Lovelace/.test(await sampled()));
  check("…and reading them is refused outside the scope, though the query names no table", await Promise.resolve().then(() => p.$queryRaw`SELECT most_common_vals::text FROM pg_stats WHERE tablename LIKE ${"Imported%"}`).then(() => false, (e: Error) => e.name === "VoterDataGuardError"));
  const lastAnalyzed = () => p.$queryRaw<Array<{ at: Date | null }>>`SELECT last_analyze AS at FROM pg_stat_user_tables WHERE relname = ${"Imported" + "Address"}`.then((r) => r[0]?.at?.getTime() ?? 0);
  const purgeStarted = Date.now();
  const purged = await purgeOwnImport(owner, importId);
  check("the organization deletes a file's names and addresses on request: four addresses go", purged.ok && purged.addresses === 4 && !purged.already, purged);
  check("every address row of the file is gone, and with it every record ID and column", (await p.importedAddress.count({ where: { importId } })) === 0);
  // Another file in this suite has the same names, so the proof is the refresh itself: analyzed after the purge began.
  check("…and the planner's samples of them too: the purge refreshes the table's statistics", (await lastAnalyzed()) >= purgeStarted);
  const afterP = { stops: await p.walkbookStop.count(), outcomes: await p.stopOutcome.count() };
  check("the stops and their outcomes all stay (the stops' addresses are just empty)", afterP.stops === before.stops && afterP.outcomes === before.outcomes && (await p.walkbookStop.count({ where: { addressId: null } })) >= 4, afterP);
  const imp1 = await inspect(() => p.addressImport.findUniqueOrThrow({ where: { id: importId } }));
  check("the file says when its data was deleted", imp1.purgedAt !== null);
  const pa = await p.auditEvent.findFirst({ where: { entityId: importId, action: "address_import.purged" } });
  check("the deletion is audited with its reason and the count, never what was in it", !!pa && (pa.metadata as { reason?: string; addresses?: number }).reason === "requested" && (pa.metadata as { addresses?: number }).addresses === 4 && !NAMES.test(JSON.stringify(pa.metadata)), pa?.metadata);
  const staffAfter = (await loadWalkbookForStaff(ORG, book2))!.stops;
  const workerAfter = (await loadWorkerWalkbooks(W[1])).find((b) => b.id === book2)!.stops;
  check("a stop with no address still lists, for staff and for the worker, with its number and its outcome", staffAfter.length === b2stops.length && staffAfter.every((st) => st.purged && st.line1 === "") && workerAfter.every((st) => st.purged) && staffAfter[0].result.outcome === "DONE");
  const consoleAfter = (await loadConsole(ORG, job.id, parseConsoleQuery({ book: book2 })))!;
  check("the console lists them too, as deleted, with the outcome and holder kept", consoleAfter.stops.length === b2stops.length && consoleAfter.stops.every((st) => st.purged) && consoleAfter.stops[0].result.outcome === "DONE");
  const exAfter = await loadExportRows(ORG, job.id, { outcome: null, bookId: book2, holderId: null });
  check("the export of a deleted book has the stop and its outcome, with no address and no record ID", exAfter.ok && exAfter.rows.length === b2stops.length && exAfter.rows.every((r) => r.line1 === "" && r.sourceRecordId === null) && exAfter.rows[0].outcome === "DONE", exAfter.ok ? exAfter.rows[0] : exAfter);
  check("deleting again is a no-op that says so", await purgeOwnImport(owner, importId).then((r) => r.ok && r.already && r.addresses === 0));
  const cutPurged = await cutWalkbooks(owner, job.id, importId, "2");
  check("a deleted file can't be cut again; the reason says to import it again", !cutPurged.ok && /deleted/.test(cutPurged.reason), cutPurged);
  {
    const holderOf = () => p.walkbookAssignment.findFirst({ where: { walkbookId: book2 }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { engagementId: true } }).then((a) => a?.engagementId ?? null);
    const held = await holderOf();
    const to = held === e0 ? e1 : e0;
    const refused = await assignWalkbook(owner, book2, to);
    check("a book whose addresses were deleted can't be handed on to anyone; its holder stays", !refused.ok && /deleted/.test(refused.reason) && (await holderOf()) === held, refused);
  }
  check("the job page lists the file as deleted, with nothing left to cut", (await loadJobWalkbooks(ORG, job.id))!.imports.find((i) => i.id === importId)?.purgedAt !== null && (await loadJobWalkbooks(ORG, job.id))!.imports.find((i) => i.id === importId)?.unassigned === 0);
  {
    const after = (await loadJobWalkbooks(ORG, job.id))!;
    const goneBooks = after.books.filter((b) => b.importId === importId);
    check("each book of a deleted file says its addresses are gone, and one press of Hand out never plans it", goneBooks.length > 0 && goneBooks.every((b) => b.addressesGone) && handOutPlan(after.books.map((b) => ({ ...b, holder: null })), [{ engagementId: "x" }, { engagementId: "y" }, { engagementId: "z" }]).every((pl) => !pl.book.addressesGone), goneBooks.map((b) => b.addressesGone));
  }

  // --- The 30 days running out, and the jobs closing ---
  const old = imp2.ok ? imp2.importId : "";
  await p.addressImport.update({ select: { id: true }, where: { id: old }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000), deleteAfter: new Date(Date.now() - 86_400_000) } });
  const due1 = await purgeDueImports();
  check("an import whose 30 days are up is deleted by the daily run (and only that one: the job is still open)", due1.purged === 1 && (await p.importedAddress.count({ where: { importId: old } })) === 0 && (await p.addressImport.findUniqueOrThrow({ where: { id: old }, select: { purgedAt: true } })).purgedAt !== null && (await p.importedAddress.count({ where: { importId: part.ok ? part.importId : "" } })) > 0, due1);
  const expiredAudit = await p.auditEvent.findFirst({ where: { entityId: old, action: "address_import.purged" } });
  check("…audited as expired, with no user", (expiredAudit?.metadata as { reason?: string })?.reason === "expired" && expiredAudit?.actorId === null);
  check("running it again finds nothing", (await purgeDueImports()).purged === 0);
  await p.job.update({ where: { id: job.id }, data: { status: "CLOSED" } });
  check("a file whose jobs just closed is kept for the 7-day grace", (await purgeDueImports()).purged === 0 && (await p.importedAddress.count({ where: { importId: part.ok ? part.importId : "" } })) > 0);
  const partId = part.ok ? part.importId : "";
  const kept = async () => (await purgeDueImports()).purged === 0 && (await p.importedAddress.count({ where: { importId: partId } })) > 0;
  // The books are old from here on, so each check below turns on the job alone.
  await p.$executeRaw`UPDATE "Walkbook" SET "createdAt" = now() - interval '9 days' WHERE "importId" = ${partId}::uuid`;
  // Closed means hiring has closed; the people already hired keep walking. Only a job whose end date has also passed is over.
  await p.$executeRaw`UPDATE "Job" SET "endsAt" = NULL, "updatedAt" = now() - interval '8 days' WHERE "id" = ${job.id}::uuid`;
  check("a job closed over a week ago with no end date keeps its file (the 30 days still apply)", await kept());
  await p.$executeRaw`UPDATE "Job" SET "endsAt" = now() + interval '10 days', "updatedAt" = now() - interval '8 days' WHERE "id" = ${job.id}::uuid`;
  check("…and so does a closed job that is still running to its end date", await kept());
  await p.$executeRaw`UPDATE "Job" SET "endsAt" = now() - interval '3 days', "updatedAt" = now() - interval '8 days' WHERE "id" = ${job.id}::uuid`;
  check("…and one that ended inside the 7-day grace", await kept());
  await p.$executeRaw`UPDATE "Job" SET "startsAt" = now() - interval '40 days', "endsAt" = now() - interval '8 days', "updatedAt" = now() - interval '8 days' WHERE "id" = ${job.id}::uuid`;
  await p.$executeRaw`UPDATE "Walkbook" SET "createdAt" = now() WHERE "importId" = ${partId}::uuid`;
  check("…and one that ended long enough ago, while a book was cut from the file this week", await kept());
  // The daily run picks what is due, then purges each in turn: by the time it reaches a file, a cut since (as here:
  // a book cut this week) must stop it. The purge checks again, under the file's lock, that the file is still due.
  const early = await purgeImport(partId, "jobs_closed", null);
  check("a scheduled purge of a file that is no longer due deletes nothing (a book was cut from it this week)", early.ok && early.addresses === 0 && "notDue" in early && (await p.importedAddress.count({ where: { importId: partId } })) > 0, early);
  const notExpired = await purgeImport(partId, "expired", null);
  check("…nor does one that says 'expired' for a file still inside its 30 days", notExpired.ok && notExpired.addresses === 0 && (await p.importedAddress.count({ where: { importId: partId } })) > 0, notExpired);
  await p.$executeRaw`UPDATE "Walkbook" SET "createdAt" = now() - interval '9 days' WHERE "importId" = ${partId}::uuid`;
  const due2 = await purgeDueImports();
  const closedAudit = await p.auditEvent.findFirst({ where: { entityId: part.ok ? part.importId : "", action: "address_import.purged" } });
  check("when every job a file was cut for is closed and ended over a week ago, its data goes at the next run", due2.purged >= 1 && (await p.importedAddress.count({ where: { importId: part.ok ? part.importId : "" } })) === 0 && (closedAudit?.metadata as { reason?: string })?.reason === "jobs_closed", due2);
  check("a file that was never cut for a job keeps its 30 days (the Arizona file was only imported)", (await p.addressImport.count({ where: { purgedAt: null, walkbooks: { none: {} } } })) >= 1);
  check("through all of it no stop and no outcome was deleted", (await p.walkbookStop.count({ where: { id: { in: stopIds } } })) === stopIds.length && (await p.stopOutcome.count()) === before.outcomes);

  // --- The runtime guard (voter-data-guard): through db() itself, not a scan of source text ---
  const refused = (q: () => PromiseLike<unknown>) => Promise.resolve().then(q).then(() => false, (e: Error) => e.name === "VoterDataGuardError");
  const built = { select: { id: true, sourceData: true } }; // a select built elsewhere and passed in
  check("the guard refuses a select built elsewhere, outside the importer, purge and export", await refused(() => p.importedAddress.findMany(built)));
  check("…a key computed at run time", await refused(() => p.importedAddress.findFirst({ select: { [["source", "RecordId"].join("")]: true } as never })));
  check("…a whole row, at the top or through a relation", (await refused(() => p.importedAddress.findFirst({}))) && (await refused(() => p.walkbookStop.findFirst({ include: { address: true } }))));
  check("…raw SQL naming a column or reading the table whole, inside a transaction too", (await refused(() => p.$queryRaw`SELECT ia."sourceRecordId" FROM "ImportedAddress" ia LIMIT 1`)) && (await refused(() => p.$transaction(async (tx) => tx.$queryRaw`SELECT * FROM "ImportedAddress" LIMIT 1`))));
  check("…while the address itself (what a walkbook is for) still reads", !(await refused(() => p.walkbookStop.findFirst({ select: { address: { select: { line1: true, zip: true } } } }))));
  check("inside withVoterData the same reads go through, a lazy query and a transaction included", !(await refused(() => withVoterData("acceptance check", () => p.importedAddress.findMany(built)))) && !(await refused(() => withVoterData("acceptance check", () => p.$transaction(async (tx) => tx.$queryRaw`SELECT ia."sourceRecordId" FROM "ImportedAddress" ia LIMIT 1`)))));

  // Work started inside the scope that runs after it closes (a timer) is refused: the scope ends with its query.
  const later = await new Promise<boolean>((resolve) => {
    void withVoterData("acceptance check", async () => {
      setTimeout(() => void refused(() => p.importedAddress.findFirst({})).then(resolve), 20);
    });
  });
  check("…and closes when its work is done: a timer it started is refused later", later);
  check("…raw SQL that names nothing protected but reads a row whole is refused too", (await refused(() => p.$queryRaw`SELECT concat(ia) AS r FROM "ImportedAddress" ia LIMIT 1`)) && (await refused(() => p.$queryRaw`SELECT query_to_xml(${'SELECT 1'}, true, false, '')::text AS x`)));

  // --- The 30 days hold without the daily run: staff opening the walkbooks deletes their organization's expired files ---
  const imp3 = await importAddresses(owner, META, FILE.replace(/Elm St/g, "Birch St").replace(/Ash Ave/g, "Pine Ave"));
  const lazy = imp3.ok ? imp3.importId : "";
  check("a file inside its 30 days is left alone on page load", imp3.ok && (await purgeExpiredForOrg(ORG)) === 0 && (await p.importedAddress.count({ where: { importId: lazy } })) > 0);
  await p.addressImport.update({ select: { id: true }, where: { id: lazy }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000), deleteAfter: new Date(Date.now() - 86_400_000) } });
  check("another organization opening its walkbooks doesn't touch it", (await purgeExpiredForOrg(OTHER_ORG)) === 0 && (await p.importedAddress.count({ where: { importId: lazy } })) > 0);
  const lazyRun = await purgeExpiredForOrg(ORG);
  const lazyAudit = await p.auditEvent.findFirst({ where: { entityId: lazy, action: "address_import.purged" } });
  check("past its date it is deleted when its own staff open the walkbooks, audited as expired with no user", lazyRun === 1 && (await p.importedAddress.count({ where: { importId: lazy } })) === 0 && (lazyAudit?.metadata as { reason?: string })?.reason === "expired" && lazyAudit?.actorId === null, { lazyRun });
  check("…and once only", (await purgeExpiredForOrg(ORG)) === 0);

  // --- Map points from the Census geocoder: only street, city, state and ZIP are sent; a point goes to the row asked about ---
  const geoFile = await importAddresses(owner, { ...META, ackAZ: "on" }, "VANID,First,address,unit,city,state,zip\nG1,Pat,10 Spruce St,Apt 2,Denver,CO,80203\nG2,Lee,12 Spruce St,,Denver,CO,80203\nG3,Sam,14 Spruce St,,Denver,CO,80203\nG4,Ari,1 Saguaro Rd,,Phoenix,AZ,85001\n");
  const geoId = geoFile.ok ? geoFile.importId : "";
  const sentRows: unknown[] = [];
  // A stand-in for the service: places the first address asked about, can't find the rest.
  const fake = async (rows: readonly { line1: string; city: string; state: string; zip: string }[]) => (sentRows.push(...rows), new Map(rows.length ? [[0, { lat: 40, lng: -104.98 }]] : []));
  const before3 = (await loadJobWalkbooks(ORG, job.id))!.imports.find((i) => i.id === geoId)?.withoutPoint;
  check("a file with no points says how many it lacks, Arizona's aside (they are never sent)", geoFile.ok && before3 === 3, before3);
  const g1 = await geocodeImport(owner, geoId, null, fake);
  check("one press: the service's one find is stored, the others are counted as not found", g1.ok && g1.placed === 1 && g1.unplaced === 2 && g1.left === 0 && g1.skippedStates === 1, g1);
  check("what was sent is street, city, state and ZIP only: no name, unit, record ID or app id, and no Arizona address", JSON.stringify(sentRows) === JSON.stringify([{ line1: "10 Spruce St", city: "Denver", state: "CO", zip: "80203" }, { line1: "12 Spruce St", city: "Denver", state: "CO", zip: "80203" }, { line1: "14 Spruce St", city: "Denver", state: "CO", zip: "80203" }]), sentRows);
  const placedRow = await p.importedAddress.findFirstOrThrow({ where: { importId: geoId, line1: "10 Spruce St" }, select: { lat: true, lng: true } });
  const azRow = await p.importedAddress.findFirstOrThrow({ where: { importId: geoId, state: "AZ" }, select: { lat: true } });
  check("the point is on the row it was asked for; the Arizona row has none", placedRow.lat !== null && placedRow.lng === -104.98 && azRow.lat === null);
  const g2 = await geocodeImport(owner, geoId, null, fake);
  check("pressing again after a finished pass asks only about the ones still without a point, and never moves a point already set", g2.ok && g2.placed === 1 && sentRows.length === 5 && (await p.importedAddress.findFirstOrThrow({ where: { importId: geoId, line1: "10 Spruce St" }, select: { lat: true } })).lat === placedRow.lat, { g2, n: sentRows.length });
  const down = await geocodeImport(owner, geoId, null, async () => null);
  check("the service not answering changes nothing and says so", !down.ok && /didn't answer/.test(down.reason));
  check("another organization can't place this file's addresses", !(await geocodeImport({ profileId: OWNER, orgId: OTHER_ORG }, geoId, null, fake)).ok);
  check("each press is audited with counts only", (await p.auditEvent.count({ where: { action: "address_import.geocoded", entityId: geoId } })) === 2);
  // --- The organization's own doors inside a drawn area: a count, of doors with a point that are on a walkbook ---
  const around = { type: "Polygon" as const, coordinates: [[[-105, 39.9], [-105, 40.1], [-104.9, 40.1], [-104.9, 39.9], [-105, 39.9]] as [number, number][]] };
  const beforeCut = await countDoorsInArea(ORG, around);
  const geoCut = await cutWalkbooks(owner, job.id, geoId, "50");
  const inArea = await countDoorsInArea(ORG, around);
  check("a placed door counts once it is on a walkbook, not before", beforeCut === 0 && geoCut.ok && inArea === 2, { beforeCut, inArea });
  // The same two doors again from a second file, on another job's walkbook: still two doors.
  const twin = await importAddresses(owner, META, "address,unit,city,state,zip,lat,lng\n10 Spruce St,Apt 2,Denver,CO,80203,40,-104.98\n12 spruce st,,Denver,CO,80203,40,-104.98\n");
  const otherJobId = (await p.job.findFirst({ where: { orgId: ORG, id: { not: job.id } }, select: { id: true } }))?.id;
  const twinCut = twin.ok && otherJobId ? await cutWalkbooks(owner, otherJobId, twin.importId, "50") : null;
  check("a door in two files, on two jobs' walkbooks, counts once", !!twinCut?.ok && (await countDoorsInArea(ORG, around)) === 2, twinCut);
  check("a drawing somewhere else counts none, and another organization counts none of these", (await countDoorsInArea(ORG, { type: "Polygon", coordinates: [[[-90, 30], [-90, 30.1], [-89.9, 30.1], [-89.9, 30], [-90, 30]]] })) === 0 && (await countDoorsInArea(OTHER_ORG, around)) === 0);
  // --- The states a job's doors are in, for the notices some states' rules call for (California and polls) ---
  const caFile = await importAddresses(owner, META, "address,city,state,zip\n1 Fulton St,Fresno,CA,93701\n2 Fulton St,Fresno,CA,93701\n");
  const beforeStates = (await loadJobWalkbooks(ORG, job.id))!.states;
  check("a file that was only imported says nothing about the job", caFile.ok && !beforeStates.includes("CA"), beforeStates);
  const caCut = caFile.ok ? await cutWalkbooks(owner, job.id, caFile.importId, "5") : null;
  const afterStates = (await loadJobWalkbooks(ORG, job.id))!.states;
  check("once its doors are on the job's walkbooks, the job's states include California", !!caCut?.ok && afterStates.includes("CA"), { caCut, afterStates });
  check("another organization learns nothing of it", (await loadJobWalkbooks(OTHER_ORG, job.id)) === null);

  // --- Hand out: unheld books, one each, to hired workers holding none, in the order they joined ---
  // Two free hired workers: the cancelled one is hired again and gives back the book they held, and the applicant is hired.
  check("a book of a deleted file can still be taken back", (await assignWalkbook(owner, book1, "")).ok);
  await p.engagement.update({ where: { id: e0 }, data: { status: "ACTIVE" } });
  await p.engagement.update({ where: { id: notHired.id }, data: { status: "ACTIVE" } });
  {
    // Unheld, and the worker holds nothing: only the deleted addresses stop it.
    const gone = await assignWalkbook(owner, book1, notHired.id);
    const goneBulk = await assignWalkbook(owner, book1, notHired.id, new Date(), { onlyIfFree: true });
    const book1Now = (await loadJobWalkbooks(ORG, job.id))!.books.find((bk) => bk.id === book1);
    check("…but not handed out again: refused one at a time, skipped by the bulk hand-out", !gone.ok && /deleted/.test(gone.reason) && goneBulk.ok && goneBulk.skipped === true && !goneBulk.changed && book1Now?.addressesGone === true && book1Now.holder === null, { gone, goneBulk });
  }
  const beforeRest = (await loadJobWalkbooks(ORG, job.id, { unplaced: true }))!;
  const listed = beforeRest.imports.flatMap((i) => i.firstWithoutPoint);
  check("staff are shown rows without a map point: a row number and the address, never an Arizona row, and only when asked", listed.length > 0 && listed.every((r) => r.rowNumber > 1 && r.line1 && r.state !== "AZ" && Object.keys(r).sort().join() === "city,line1,rowNumber,state,unit,zip") && (await loadJobWalkbooks(ORG, job.id))!.imports.every((i) => i.firstWithoutPoint.length === 0), listed.slice(0, 2));
  const freeIds = beforeRest.hired.map((x) => x.engagementId).filter((id) => !beforeRest.books.some((bk) => bk.holder?.engagementId === id));
  // Unheld books that can be walked: a book whose file's addresses are deleted is never handed out in bulk.
  const unheldNums = beforeRest.books.filter((bk) => !bk.holder && !bk.addressesGone).map((bk) => bk.number).sort((a, b) => a - b);
  const goneUnheld = beforeRest.books.filter((bk) => !bk.holder && bk.addressesGone).map((bk) => bk.number);
  check("the stage is set: two free hired workers, more unheld books than that", freeIds.length === 2 && unheldNums.length >= 2 && unheldNums.length + goneUnheld.length > 2 && freeIds[0] === notHired.id && freeIds[1] === e0, { freeIds, unheldNums });
  const noticesBefore = await p.notification.count({ where: { kind: "WALKBOOK_ASSIGNED", engagementId: notHired.id } });
  const auditBefore = await p.auditEvent.count({ where: { action: "walkbook.assigned" } });
  check("another organization can't hand out this job's books", !(await handOutRest({ profileId: OWNER, orgId: OTHER_ORG }, job.id)).ok);
  const rest = await handOutRest(owner, job.id);
  const afterRest = (await loadJobWalkbooks(ORG, job.id))!;
  const got = (eng: string) => afterRest.books.filter((bk) => bk.holder?.engagementId === eng).map((bk) => bk.number);
  check("it hands out two books, skipping none", rest.ok && rest.given === 2 && rest.skipped === 0 && rest.stopped === null, rest);
  check("the two lowest unheld numbers go, in order, to the two free workers in the order they joined", JSON.stringify(freeIds.map(got)) === JSON.stringify([[unheldNums[0]], [unheldNums[1]]]), { got: freeIds.map(got), unheldNums });
  check("books whose addresses are deleted stay unheld, even with lower numbers", goneUnheld.length > 0 && goneUnheld.some((n) => n < unheldNums[0]) && afterRest.books.filter((bk) => goneUnheld.includes(bk.number)).every((bk) => !bk.holder), { goneUnheld, unheldNums });
  check("the worker who had a book already still has just that one", got(e1).length === 1, got(e1));
  check("each hand-over is audited and the newly hired worker is told once", (await p.auditEvent.count({ where: { action: "walkbook.assigned" } })) === auditBefore + 2 && (await p.notification.count({ where: { kind: "WALKBOOK_ASSIGNED", engagementId: notHired.id } })) === noticesBefore + 1);
  const restAgain = await handOutRest(owner, job.id);
  check("pressing it again with nobody free changes nothing", restAgain.ok && restAgain.given === 0 && restAgain.skipped === 0);
  // What another staff member did since the plan was drawn is left alone.
  const heldByE1 = afterRest.books.find((bk) => bk.holder?.engagementId === e1)!;
  // A free book that can be walked (every one was just handed out, and a deleted file's books are refused before any
  // other rule is looked at): the newly hired worker's goes back, so only the rule under test can stop each try.
  const stillFree = afterRest.books.find((bk) => bk.holder?.engagementId === notHired.id)!;
  await assignWalkbook(owner, stillFree.id, "");
  const steal = await assignWalkbook(owner, heldByE1.id, e0, new Date(), { onlyIfFree: true });
  const second = await assignWalkbook(owner, stillFree.id, e0, new Date(), { onlyIfFree: true });
  const afterRace = (await loadJobWalkbooks(ORG, job.id))!;
  check("the bulk hand-over never takes a held book from its worker", steal.ok && !steal.changed && steal.skipped === true && afterRace.books.find((bk) => bk.id === heldByE1.id)?.holder?.engagementId === e1, steal);
  check("…and never gives a second book to a worker who has one", second.ok && !second.changed && second.skipped === true && afterRace.books.find((bk) => bk.id === stillFree.id)?.holder === null, second);
  // A planned worker who left since the plan was drawn is passed over, not a stop for everyone else.
  await p.engagement.update({ where: { id: notHired.id }, data: { status: "CANCELLED" } });
  const leftSkip = await assignWalkbook(owner, stillFree.id, notHired.id, new Date(), { onlyIfFree: true });
  await p.engagement.update({ where: { id: notHired.id }, data: { status: "ACTIVE" } });
  check("…and passes over a worker who is no longer hired", leftSkip.ok && leftSkip.skipped === true && !leftSkip.changed, leftSkip);
  // Two presses at once: every book ends with one holder and nobody with two.
  await assignWalkbook(owner, afterRest.books.find((bk) => bk.holder?.engagementId === e0)!.id, "");
  await assignWalkbook(owner, afterRest.books.find((bk) => bk.holder?.engagementId === notHired.id)!.id, "");
  const both = await Promise.all([handOutRest(owner, job.id), handOutRest(owner, job.id)]);
  const afterBoth = (await loadJobWalkbooks(ORG, job.id))!;
  const counts = new Map<string, number>();
  for (const bk of afterBoth.books) if (bk.holder) counts.set(bk.holder.engagementId, (counts.get(bk.holder.engagementId) ?? 0) + 1);
  check("two presses at once: two books given between them, nobody holds two", both.every((r) => r.ok) && both.reduce((n, r) => n + (r.ok ? r.given : 0), 0) === 2 && [...counts.values()].every((n) => n === 1), { both, counts: [...counts] });

  // --- Split a walkbook in two ---
  const big = await importAddresses(owner, META, "address,city,state,zip\n" + [1, 2, 3, 4, 5].map((n) => `${n} Split St,Denver,CO,80202`).join("\n") + "\n6 Other Rd,Denver,CO,80202\n");
  const bigCut = big.ok ? await cutWalkbooks(owner, job.id, big.importId, "50") : null;
  const whole = (await loadJobWalkbooks(ORG, job.id))!.books.reduce((a, b) => (b.number > a.number ? b : a));
  check("the stage is set: one new six-stop walkbook", !!bigCut?.ok && bigCut.books === 1 && whole.stops === 6, { bigCut, whole });
  const wholeStops = (await loadWalkbookForStaff(ORG, whole.id))!.stops;
  const splitWorker = { workerId: W[1], profileId: W[1] };
  await assignWalkbook(owner, whole.id, e1);
  await recordStopOutcome(splitWorker, wholeStops[4].id, randomUUID(), { outcome: "NOT_HOME" });
  const heldSplit = await splitWalkbook(owner, whole.id, "3");
  check("a walkbook a worker holds can't be split", !heldSplit.ok && /Take it back/.test(heldSplit.reason), heldSplit);
  await assignWalkbook(owner, whole.id, "");
  check("another organization can't split it", !(await splitWalkbook({ profileId: OWNER, orgId: OTHER_ORG }, whole.id, "3")).ok);
  for (const bad of ["0", "6", "7", "x", "2.5", ""]) {
    const r = await splitWalkbook(owner, whole.id, bad);
    check(`a split after stop "${bad}" is refused`, !r.ok, r);
  }
  check("none of those refusals changed anything", (await loadWalkbookForStaff(ORG, whole.id))!.stops.length === 6 && (await p.auditEvent.count({ where: { action: "walkbook.split", entityId: whole.id } })) === 0);
  const historyRows = async () => [await p.walkbookAssignment.count(), await p.stopOutcome.count(), await p.stopOutcomeAnswer.count(), await p.pollAnswer.count()].join();
  const rowsBefore = await historyRows();
  const split = await splitWalkbook(owner, whole.id, "4");
  if (!split.ok) throw new Error(`the split was refused: ${split.reason}`);
  const partA = (await loadWalkbookForStaff(ORG, whole.id))!;
  const partB = (await loadWalkbookForStaff(ORG, split.newId))!;
  check("split after stop 4: four stay, two move to the job's next book, each numbered from 1", split.moved === 2 && split.newNumber === whole.number + 1 && partA.stops.map((x) => x.stopNumber).join() === "1,2,3,4" && partB.stops.map((x) => x.stopNumber).join() === "1,2", { split, a: partA.stops.length, b: partB.stops.length });
  check("the stops are the same doors in the same order", JSON.stringify([...partA.stops, ...partB.stops].map((x) => x.id)) === JSON.stringify(wholeStops.map((x) => x.id)));
  check("an outcome stays with its door in the new book", partB.stops[0].id === wholeStops[4].id && partB.stops[0].result.outcome === "NOT_HOME", partB.stops[0]);
  check("both books are named from their own streets", partA.name === `Book ${whole.number} · Other Rd to Split St` && partB.name === `Book ${whole.number + 1} · Split St`, [partA.name, partB.name]);
  check("no history row was changed or added, and the split is audited once", (await historyRows()) === rowsBefore && (await p.auditEvent.count({ where: { action: "walkbook.split", entityId: whole.id } })) === 1);
  check("the new book is nobody's and carries the old book's date, so the file's deletion isn't put off", partB.held === false && partB.history.length === 0 && (await p.walkbook.findUniqueOrThrow({ where: { id: partB.id }, select: { createdAt: true } })).createdAt.getTime() === (await p.walkbook.findUniqueOrThrow({ where: { id: whole.id }, select: { createdAt: true } })).createdAt.getTime());
  // The halves go to two workers: each can work their own half and not the other's.
  await assignWalkbook(owner, partA.id, e1);
  await assignWalkbook(owner, partB.id, e0);
  const across = await recordStopOutcome(splitWorker, partB.stops[1].id, randomUUID(), { outcome: "DONE" });
  check("someone who holds only the old book can't record on a stop that moved", !across.ok && (across as { gone?: boolean }).gone === true, across);
  check("…and the holder of the new book can", (await recordStopOutcome({ workerId: W[0], profileId: W[0] }, partB.stops[1].id, randomUUID(), { outcome: "DONE" })).ok);
  await assignWalkbook(owner, partA.id, "");
  const twoAtOnce = await Promise.all([splitWalkbook(owner, whole.id, "2"), splitWalkbook(owner, whole.id, "2")]);
  const won = twoAtOnce.find((r) => r.ok);
  const lost = twoAtOnce.find((r) => !r.ok);
  const halfA = (await loadWalkbookForStaff(ORG, whole.id))!.stops;
  const halfC = won?.ok ? (await loadWalkbookForStaff(ORG, won.newId))!.stops : [];
  check("two splits at once: one goes through, the other finds nothing left to move", twoAtOnce.filter((r) => r.ok).length === 1 && !!lost && !lost.ok && /Pick a stop/.test(lost.reason) && halfA.map((x) => x.stopNumber).join() === "1,2" && halfC.map((x) => x.stopNumber).join() === "1,2", twoAtOnce);
  check("…and every door is still in exactly one of the three books", JSON.stringify([...halfA, ...halfC, ...partB.stops].map((x) => x.id)) === JSON.stringify(wholeStops.map((x) => x.id)));

  // --- Join one walkbook onto another ---
  const cId = won?.ok ? won.newId : "";
  const cNumber = won?.ok ? won.newNumber : 0;
  // A door of the book to be joined gets an outcome first, from someone who then gives the book back.
  await assignWalkbook(owner, cId, e1);
  check("the stage is set: an outcome on a door that will move", (await recordStopOutcome(splitWorker, wholeStops[2].id, randomUUID(), { outcome: "DONE" })).ok);
  await assignWalkbook(owner, cId, "");
  // A name that is plainly not its streets, so the check below can tell the join named it again.
  await p.walkbook.update({ where: { id: whole.id }, data: { name: "Book (to be renamed)" } });
  const late = await joinWalkbooks(owner, whole.id, cId, new Date(Date.now() + 40 * 86_400_000));
  check("walkbooks of a file past its 30 days can't be joined", !late.ok && /past its 30 days/.test(late.reason), late);
  const joinRows = await historyRows();
  const heldJoin = await joinWalkbooks(owner, whole.id, partB.id);
  check("a walkbook a worker holds can't be joined onto another", !heldJoin.ok && /Take it back/.test(heldJoin.reason), heldJoin);
  const ontoHeld = await joinWalkbooks(owner, partB.id, whole.id);
  check("…nor another onto it", !ontoHeld.ok && /Take it back/.test(ontoHeld.reason), ontoHeld);
  check("another organization can't join them", !(await joinWalkbooks({ profileId: OWNER, orgId: OTHER_ORG }, whole.id, cId)).ok);
  check("a walkbook can't be joined onto itself, and a bad id is refused", !(await joinWalkbooks(owner, whole.id, whole.id)).ok && !(await joinWalkbooks(owner, whole.id, "nope")).ok && !(await joinWalkbooks(owner, "nope", cId)).ok);
  const otherFile = await joinWalkbooks(owner, whole.id, book1);
  check("walkbooks cut from different files can't be joined", !otherFile.ok && /different files/.test(otherFile.reason), otherFile);
  check("the page offers only what can be joined: the same file, nobody's", JSON.stringify((await loadWalkbookForStaff(ORG, whole.id, new Date(), { joinable: true }))!.joinable.map((o) => o.id)) === JSON.stringify([cId]) && (await loadWalkbookForStaff(ORG, whole.id))!.joinable.length === 0 && (await loadWalkbookForStaff(ORG, partB.id, new Date(), { joinable: true }))!.joinable.length === 0, (await loadWalkbookForStaff(ORG, whole.id, new Date(), { joinable: true }))!.joinable);
  check("none of those refusals changed anything", (await loadWalkbookForStaff(ORG, whole.id))!.stops.length === 2 && (await loadWalkbookForStaff(ORG, cId))!.stops.length === 2 && (await p.auditEvent.count({ where: { action: "walkbook.joined", entityId: { in: [whole.id, partB.id, cId] } } })) === 0);
  const listedBefore = (await loadJobWalkbooks(ORG, job.id))!.books.length;
  const twoJoins = await Promise.all([joinWalkbooks(owner, whole.id, cId), joinWalkbooks(owner, whole.id, cId)]);
  const joined = twoJoins.find((r) => r.ok);
  const lostJoin = twoJoins.find((r) => !r.ok);
  const afterJoin = (await loadWalkbookForStaff(ORG, whole.id))!;
  check("two joins at once: one goes through, the other finds no stops left", twoJoins.filter((r) => r.ok).length === 1 && !!lostJoin && !lostJoin.ok && /no stops left/.test(lostJoin.reason), twoJoins);
  check("its stops are at the end, in their order, numbered on from the last", !!joined?.ok && joined.moved === 2 && joined.total === 4 && afterJoin.stops.map((x) => x.stopNumber).join() === "1,2,3,4" && JSON.stringify(afterJoin.stops.map((x) => x.id)) === JSON.stringify(wholeStops.slice(0, 4).map((x) => x.id)), afterJoin.stops.map((x) => x.stopNumber));
  check("an outcome stays with its door, and counts in the walkbook it is now in", afterJoin.stops[2].id === wholeStops[2].id && afterJoin.stops[2].result.outcome === "DONE" && (await loadJobWalkbooks(ORG, job.id))!.books.find((b) => b.id === whole.id)?.progress.settled === 1, afterJoin.stops[2]);
  check("the walkbook is named from all its streets again", afterJoin.name === `Book ${whole.number} · Other Rd to Split St`, afterJoin.name);
  const emptied = (await loadWalkbookForStaff(ORG, cId))!;
  check("the emptied book keeps its number, says where its stops went, and names no street", emptied.stops.length === 0 && emptied.name === `Book ${cNumber} · joined onto Book ${whole.number}`, emptied.name);
  check("…and is no longer in the job's list or the console's", (await loadJobWalkbooks(ORG, job.id))!.books.length === listedBefore - 1 && !(await loadJobWalkbooks(ORG, job.id))!.books.some((b) => b.id === cId) && !(await loadConsole(ORG, job.id, parseConsoleQuery({})))!.books.some((b) => b.id === cId));
  const giveEmpty = await assignWalkbook(owner, cId, e1);
  check("a walkbook with no stops can't be handed to anyone", !giveEmpty.ok && /no stops/.test(giveEmpty.reason), giveEmpty);
  check("no history row was changed or added, and the join is audited once", (await historyRows()) === joinRows && (await p.auditEvent.count({ where: { action: "walkbook.joined", entityId: whole.id } })) === 1);
  // The joined book goes to someone else: the one who once held the emptied book has no say over a door that moved.
  await assignWalkbook(owner, whole.id, e0);
  const pastHolder = await recordStopOutcome(splitWorker, wholeStops[3].id, randomUUID(), { outcome: "DONE" });
  check("someone who once held the joined book can't record on a door that moved", !pastHolder.ok && (pastHolder as { gone?: boolean }).gone === true, pastHolder);
  check("…and the holder of the book it moved to can", (await recordStopOutcome({ workerId: W[0], profileId: W[0] }, wholeStops[3].id, randomUUID(), { outcome: "DONE" })).ok);
  const nextCut = await importAddresses(owner, META, "address,city,state,zip\n1 After St,Denver,CO,80202\n");
  const nextBook = nextCut.ok ? await cutWalkbooks(owner, job.id, nextCut.importId, "50") : null;
  const numbers = (await p.walkbook.findMany({ where: { jobId: job.id }, select: { number: true } })).map((b) => b.number);
  check("the retired number is never used again", !!nextBook?.ok && new Set(numbers).size === numbers.length && Math.max(...numbers) > cNumber, numbers);

  // --- Move one stop to another walkbook ---
  const mvFile = await importAddresses(owner, META, "address,city,state,zip\n" + [1, 2, 3].map((k) => `${k} Near St,Denver,CO,80202`).join("\n") + "\n" + [1, 2].map((k) => `${k} Next St,Denver,CO,80202`).join("\n") + "\n");
  const mvCut = mvFile.ok ? await cutWalkbooks(owner, job.id, mvFile.importId, "3") : null;
  const mvBooks = mvFile.ok ? await p.walkbook.findMany({ where: { importId: mvFile.importId }, orderBy: { number: "asc" }, select: { id: true, number: true } }) : [];
  if (!mvCut?.ok || mvBooks.length !== 2) throw new Error(`the stage for moving a stop isn't set: ${JSON.stringify({ mvCut, mvBooks })}`);
  const [bx, by] = mvBooks;
  const xStops = (await loadWalkbookForStaff(ORG, bx.id))!.stops;
  const yStops = (await loadWalkbookForStaff(ORG, by.id))!.stops;
  check("the stage is set: a three-stop book and a two-stop book from one file", xStops.length === 3 && yStops.length === 2, { x: xStops.length, y: yStops.length });
  await assignWalkbook(owner, bx.id, e1);
  check("the stage is set: an outcome on the door that will move", (await recordStopOutcome(splitWorker, xStops[1].id, randomUUID(), { outcome: "REFUSED" })).ok);
  const heldMove = await moveStop(owner, bx.id, xStops[1].id, by.id);
  check("a stop can't leave a walkbook a worker holds", !heldMove.ok && /Take it back/.test(heldMove.reason), heldMove);
  const intoHeld = await moveStop(owner, by.id, yStops[0].id, bx.id);
  check("…nor go to one", !intoHeld.ok && /Take it back/.test(intoHeld.reason), intoHeld);
  await assignWalkbook(owner, bx.id, "");
  const mvOrg = await moveStop({ profileId: OWNER, orgId: OTHER_ORG }, bx.id, xStops[1].id, by.id);
  check("another organization can't move a stop", !mvOrg.ok && /not found/.test(mvOrg.reason), mvOrg);
  check("a stop can't move to its own walkbook, and a bad id is refused", !(await moveStop(owner, bx.id, xStops[1].id, bx.id)).ok && !(await moveStop(owner, bx.id, xStops[1].id, "nope")).ok && !(await moveStop(owner, "nope", xStops[1].id, by.id)).ok);
  const mvOther = await moveStop(owner, bx.id, xStops[1].id, book1);
  check("a stop can't move to a walkbook cut from another file", !mvOther.ok && /different files/.test(mvOther.reason), mvOther);
  // By number, by nothing, by a stop of the other book, by a stop of another job's file: none is a stop of this walkbook.
  for (const bad of ["2", "", "nope", yStops[0].id, wholeStops[0].id, randomUUID()]) {
    const r = await moveStop(owner, bx.id, bad, by.id);
    check(`moving "${String(bad).slice(0, 8)}", which is no stop of this walkbook, is refused`, !r.ok && /Pick the stop|any more/.test(r.reason), r);
  }
  const mvLate = await moveStop(owner, bx.id, xStops[1].id, by.id, new Date(Date.now() + 40 * 86_400_000));
  check("a stop of a file past its 30 days can't be moved", !mvLate.ok && /past its 30 days/.test(mvLate.reason), mvLate);
  check("none of those refusals changed anything", JSON.stringify((await loadWalkbookForStaff(ORG, bx.id))!.stops.map((x) => [x.id, x.stopNumber])) === JSON.stringify(xStops.map((x) => [x.id, x.stopNumber])) && (await loadWalkbookForStaff(ORG, by.id))!.stops.length === 2 && (await p.auditEvent.count({ where: { action: "walkbook.stop_moved", entityId: { in: [bx.id, by.id] } } })) === 0);
  await p.walkbook.updateMany({ where: { id: { in: [bx.id, by.id] } }, data: { name: "Book (to be renamed)" } });
  const mvRows = await historyRows();
  const mv = await moveStop(owner, bx.id, xStops[1].id, by.id);
  const xAfter = (await loadWalkbookForStaff(ORG, bx.id))!;
  const yAfter = (await loadWalkbookForStaff(ORG, by.id))!;
  check("stop 2 moves to the end of the other book; the stops after it move up one", mv.ok && mv.toStopNumber === 3 && mv.toNumber === by.number && JSON.stringify(xAfter.stops.map((x) => [x.id, x.stopNumber])) === JSON.stringify([[xStops[0].id, 1], [xStops[2].id, 2]]) && JSON.stringify(yAfter.stops.map((x) => [x.id, x.stopNumber])) === JSON.stringify([[yStops[0].id, 1], [yStops[1].id, 2], [xStops[1].id, 3]]), { mv, x: xAfter.stops.map((x) => x.stopNumber), y: yAfter.stops.map((x) => x.stopNumber) });
  check("its outcome goes with it", yAfter.stops[2].result.outcome === "REFUSED", yAfter.stops[2]);
  check("both books are named from their own streets again", xAfter.name === `Book ${bx.number} · Near St` && yAfter.name === `Book ${by.number} · Next St to Near St`, [xAfter.name, yAfter.name]);
  check("no history row was changed or added, and the move is audited once", (await historyRows()) === mvRows && (await p.auditEvent.count({ where: { action: "walkbook.stop_moved", entityId: bx.id } })) === 1);
  const sentTwice = await moveStop(owner, bx.id, xStops[1].id, by.id);
  check("the same press sent again moves nothing: the stop is named by itself, not by its number", !sentTwice.ok && /any more/.test(sentTwice.reason) && (await loadWalkbookForStaff(ORG, bx.id))!.stops.length === 2, sentTwice);
  const twoMoves = await Promise.all([moveStop(owner, bx.id, xStops[0].id, by.id), moveStop(owner, bx.id, xStops[2].id, by.id)]);
  const lostMove = twoMoves.find((r) => !r.ok);
  check("two moves at once: one goes through, and a walkbook's only stop stays (that is a join)", twoMoves.filter((r) => r.ok).length === 1 && !!lostMove && !lostMove.ok && /only stop/.test(lostMove.reason) && (await loadWalkbookForStaff(ORG, bx.id))!.stops.map((x) => x.stopNumber).join() === "1" && (await loadWalkbookForStaff(ORG, by.id))!.stops.map((x) => x.stopNumber).join() === "1,2,3,4", twoMoves);
  check("every door is still in exactly one of the two books", [...(await loadWalkbookForStaff(ORG, bx.id))!.stops, ...(await loadWalkbookForStaff(ORG, by.id))!.stops].map((x) => x.id).sort().join() === [...xStops, ...yStops].map((x) => x.id).sort().join());

  // Renumbering, each way it is done. Six stops, from the middle and from the end.
  const ids = async (id: string) => (await loadWalkbookForStaff(ORG, id))!.stops.map((x) => x.id);
  const numbered = async (id: string) => (await loadWalkbookForStaff(ORG, id))!.stops.every((x, k) => x.stopNumber === k + 1);
  // Two books of `per` and `rows - per` stops, from one file. A cut evens its books out, so the uneven pair is made the
  // way staff would make it: one book split where it should end, or (past 500 doors) two books, a split and a join.
  const pair = async (rows: number, per: number, street: string) => {
    const f = await importAddresses(owner, META, "address,city,state,zip\n" + Array.from({ length: rows }, (_, k) => `${k + 1} ${street},Denver,CO,80202`).join("\n") + "\n");
    const made = f.ok && (await cutWalkbooks(owner, job.id, f.importId, "500")).ok ? await p.walkbook.findMany({ where: { importId: f.importId }, orderBy: { number: "asc" }, select: { id: true, _count: { select: { stops: true } } } }) : [];
    const fail = () => new Error(`the stage for ${street} isn't set`);
    if (made.length === 1) {
      const cut = await splitWalkbook(owner, made[0].id, per);
      if (!cut.ok) throw fail();
      return [made[0].id, cut.newId] as const;
    }
    if (made.length !== 2) throw fail();
    const cut = await splitWalkbook(owner, made[1].id, per - made[0]._count.stops);
    if (!cut.ok || !(await joinWalkbooks(owner, made[0].id, made[1].id)).ok) throw fail();
    return [made[0].id, cut.newId] as const;
  };
  const [six, sixTo] = await pair(8, 6, "Six St");
  const sixBefore = await ids(six);
  const midMove = await moveStop(owner, six, sixBefore[1], sixTo);
  check("a stop from the middle of six: the four after it move up one, in order", midMove.ok && JSON.stringify(await ids(six)) === JSON.stringify([sixBefore[0], ...sixBefore.slice(2)]) && (await numbered(six)) && (await numbered(sixTo)) && (await ids(sixTo)).at(-1) === sixBefore[1], midMove);
  const endMove = await moveStop(owner, six, sixBefore[5], sixTo);
  check("the last stop moves and nothing else is renumbered", endMove.ok && JSON.stringify(await ids(six)) === JSON.stringify([sixBefore[0], ...sixBefore.slice(2, 5)]) && (await numbered(six)) && (await ids(sixTo)).length === 4, endMove);
  // A big book has less room above its last number than stops to renumber: they go a block at a time.
  const [big300, big300To] = await pair(301, 300, "Long St");
  const bigBefore = await ids(big300);
  const bigMove = await moveStop(owner, big300, bigBefore[0], big300To);
  const bigAfter = await ids(big300);
  check("the first stop of a 300-stop book moves out, and the other 299 keep their order, numbered 1 to 299", bigBefore.length === 300 && bigMove.ok && bigMove.toStopNumber === 2 && JSON.stringify(bigAfter) === JSON.stringify(bigBefore.slice(1)) && (await numbered(big300)), { bigMove, n: bigAfter.length });
  // A full book has no room at all: one at a time. And nothing more fits in it.
  const [full, fullTo] = await pair(502, 500, "Full St");
  const fullBefore = await ids(full);
  const toFull = await moveStop(owner, fullTo, (await ids(fullTo))[0], full);
  check("a stop can't move to a walkbook that is full", fullBefore.length === 500 && !toFull.ok && /full/.test(toFull.reason), toFull);
  const fullMove = await moveStop(owner, full, fullBefore[249], fullTo);
  check("a stop from the middle of a full book moves out, and the other 499 keep their order, numbered 1 to 499", fullMove.ok && JSON.stringify(await ids(full)) === JSON.stringify([...fullBefore.slice(0, 249), ...fullBefore.slice(250)]) && (await numbered(full)), fullMove);
  check("…and the page offers that book as somewhere to move a stop, though the two are too big to join", (await loadWalkbookForStaff(ORG, fullTo, new Date(), { joinable: true }))!.movable.some((o) => o.id === full) && !(await loadWalkbookForStaff(ORG, fullTo, new Date(), { joinable: true }))!.joinable.some((o) => o.id === full));

  // --- Cut by number of walkbooks, evenly, and hand out only what the cut made ---
  const evenFile = await importAddresses(owner, META, "address,city,state,zip\n" + Array.from({ length: 1003 }, (_, k) => `${k + 1} Even St,Denver,CO,80202`).join("\n") + "\n");
  if (!evenFile.ok) throw new Error(`the even file didn't import: ${JSON.stringify(evenFile)}`);
  const tooFew = await cutWalkbooks(owner, job.id, evenFile.importId, "", new Date(), null, { by: "books", count: "2" });
  check("two walkbooks from 1,003 doors is refused (over 500 each), and nothing is made", !tooFew.ok && /more than 500/.test(tooFew.reason) && (await p.walkbook.count({ where: { importId: evenFile.importId } })) === 0, tooFew);
  for (const bad of ["0", "-1", "2.5", "many", ""]) {
    const r = await cutWalkbooks(owner, job.id, evenFile.importId, "60", new Date(), null, { by: "books", count: bad });
    check(`a number of walkbooks of "${bad}" is refused`, !r.ok && (await p.walkbook.count({ where: { importId: evenFile.importId } })) === 0, r);
  }
  // An older book comes back from a hired worker first: now there is a free worker and an older unheld book,
  // which is exactly what "hand out the new ones" must leave alone.
  const stage = (await loadJobWalkbooks(ORG, job.id))!;
  const heldByHired = stage.books.find((b) => b.holder && stage.hired.some((h) => h.engagementId === b.holder!.engagementId));
  if (!heldByHired || !(await assignWalkbook(owner, heldByHired.id, "")).ok) throw new Error("the stage for the narrowed hand-out isn't set");
  const unheldBefore = (await loadJobWalkbooks(ORG, job.id))!.books.filter((b) => !b.holder).map((b) => b.id);
  const even = await cutWalkbooks(owner, job.id, evenFile.importId, "", new Date(), null, { by: "books", count: "3" });
  const evenBooks = await p.walkbook.findMany({ where: { importId: evenFile.importId }, orderBy: { number: "asc" }, select: { id: true, number: true, _count: { select: { stops: true } } } });
  check("three walkbooks from 1,003 doors are 335, 334 and 334", even.ok && even.books === 3 && JSON.stringify(evenBooks.map((b) => b._count.stops)) === "[335,334,334]" && even.firstNumber === evenBooks[0].number, even);
  const evenAudit = await p.auditEvent.findFirst({ where: { action: "walkbook.cut", entityId: job.id }, orderBy: { createdAt: "desc" } });
  const evenMeta = evenAudit?.metadata as Record<string, unknown> | undefined;
  check("the cut is audited with what was asked and the sizes made", evenMeta?.importId === evenFile.importId && evenMeta?.booksAsked === 3 && evenMeta?.largestBook === 335 && evenMeta?.smallestBook === 334 && !("stopsPerBook" in (evenMeta ?? {})), evenMeta);
  const evenWas = (await loadJobWalkbooks(ORG, job.id))!;
  const freeWorkers = evenWas.hired.filter((h) => !evenWas.books.some((b) => b.holder?.engagementId === h.engagementId)).length;
  const only = await handOutRest(owner, job.id, new Date(), { from: evenBooks[0].number, to: evenBooks[1].number, max: 1 });
  const evenNow = (await loadJobWalkbooks(ORG, job.id))!;
  const newlyHeld = evenNow.books.filter((b) => b.holder && !evenWas.books.find((x) => x.id === b.id)?.holder).map((b) => b.number);
  check("a hand-out narrowed to the new books gives no older book and no more than asked", only.ok && only.given === Math.min(freeWorkers, 1) && newlyHeld.length === only.given && newlyHeld.every((n) => n === evenBooks[0].number) && unheldBefore.every((id) => !evenNow.books.find((b) => b.id === id)?.holder), { only, freeWorkers, newlyHeld });
  check("…and there was a free worker to give one to, so that check is not empty", freeWorkers > 0, freeWorkers);

  // --- Cut only the doors inside a drawn area ---
  const areaFile = await importAddresses(owner, META, "address,city,state,zip,lat,lng\n1 In St,Denver,CO,80202,39.7500,-104.9900\n2 In St,Denver,CO,80202,39.7502,-104.9902\n9 Out St,Denver,CO,80202,39.9000,-104.5000\n5 Nowhere St,Denver,CO,80202,,\n");
  if (!areaFile.ok) throw new Error(`the area file didn't import: ${JSON.stringify(areaFile)}`);
  const box = (w: number, s2: number, e: number, n2: number) => JSON.stringify({ type: "Polygon", coordinates: [[[w, s2], [e, s2], [e, n2], [w, n2], [w, s2]]] });
  const pts = (await loadJobWalkbooks(ORG, job.id, { cutPointsFor: areaFile.importId }))!.imports.find((i) => i.id === areaFile.importId)!;
  check("the cut map is given the points of the file's uncut doors and nothing else about them", pts.cutPoints.length === 3 && pts.cutPoints.every((c) => Object.keys(c).sort().join() === "lat,lng") && (await loadJobWalkbooks(ORG, job.id))!.imports.every((i) => i.cutPoints.length === 0) && (await loadJobWalkbooks(ORG, job.id, { cutPointsFor: areaFile.importId }))!.imports.every((i) => i.id === areaFile.importId || i.cutPoints.length === 0), pts.cutPoints);
  for (const bad of ["{", "[]", JSON.stringify({ type: "Polygon", coordinates: [[[0, 0], [1, 1]]] }), "missing", "", "  ", {}, 7]) {
    const r = await cutWalkbooks(owner, job.id, areaFile.importId, "50", new Date(), bad);
    check(`an area that isn't a drawn shape (${JSON.stringify(bad).slice(0, 12)}) is refused, never read as "the whole file"`, !r.ok && /Draw it again/.test(r.reason), r);
  }
  const emptyArea = await cutWalkbooks(owner, job.id, areaFile.importId, "50", new Date(), box(-100, 30, -99, 31));
  check("an area with none of the file's doors in it cuts nothing", !emptyArea.ok && /inside that area/.test(emptyArea.reason) && (await p.walkbook.count({ where: { importId: areaFile.importId } })) === 0, emptyArea);
  const areaCut = await cutWalkbooks(owner, job.id, areaFile.importId, "50", new Date(), box(-104.995, 39.745, -104.985, 39.755));
  const areaBook = await p.walkbook.findFirst({ where: { importId: areaFile.importId }, select: { id: true } });
  const areaStops = areaBook ? (await loadWalkbookForStaff(ORG, areaBook.id))!.stops.map((st) => st.line1).sort() : [];
  check("a drawn area cuts only the doors inside it; the one outside and the one without a point are left", areaCut.ok && areaCut.stops === 2 && areaCut.left === 2 && areaCut.books === 1 && areaStops.join() === "1 In St,2 In St", { areaCut, areaStops });
  check("…and they are still there for a later cut", (await loadJobWalkbooks(ORG, job.id))!.imports.find((i) => i.id === areaFile.importId)?.unassigned === 2);
  const restCut = await cutWalkbooks(owner, job.id, areaFile.importId, "50");
  check("a cut with no area takes the rest, point or no point", restCut.ok && restCut.stops === 2 && restCut.left === 0, restCut);
  check("the audit says the cut was by area", ((await p.auditEvent.findFirst({ where: { action: "walkbook.cut", entityId: job.id, metadata: { path: ["importId"], equals: areaFile.importId } }, orderBy: { createdAt: "asc" } }))?.metadata as { insideDrawnArea?: boolean; leftForLater?: number })?.insideDrawnArea === true);

  // --- The map of the job's walkbooks: a book number and a point per door, and never a file past its date ---
  const areaBooks = (await p.walkbook.findMany({ where: { importId: areaFile.importId }, select: { number: true } })).map((b) => b.number);
  const drawn = (await loadJobWalkbooks(ORG, job.id, { bookPoints: true }))!;
  check("the map of walkbooks is given a book number and a point per door, and nothing else", drawn.bookPoints.length > 0 && drawn.bookPoints.every((c) => Object.keys(c).sort().join() === "lat,lng,number") && areaBooks.length > 0 && areaBooks.every((n) => drawn.bookPoints.some((c) => c.number === n)), { areaBooks, n: drawn.bookPoints.length });
  check("…and only when the page asks for it", (await loadJobWalkbooks(ORG, job.id))!.bookPoints.length === 0);
  const areaDate = (await p.addressImport.findUniqueOrThrow({ where: { id: areaFile.importId }, select: { deleteAfter: true, createdAt: true } }));
  await p.addressImport.update({ where: { id: areaFile.importId }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000), deleteAfter: new Date(Date.now() - 86_400_000) }, select: { id: true } });
  const afterDate = (await loadJobWalkbooks(ORG, job.id, { bookPoints: true }))!;
  check("a file past its date gives the map none of its doors, deleted yet or not", areaBooks.every((n) => !afterDate.bookPoints.some((c) => c.number === n)), afterDate.bookPoints.filter((c) => areaBooks.includes(c.number)).length);
  await p.addressImport.update({ where: { id: areaFile.importId }, data: areaDate, select: { id: true } });

  // --- Preview, then create: the preview is the cut stopped short of writing, and the cut takes exactly what it showed ---
  const elmA = await importAddresses(owner, META, "address,city,state,zip,lat,lng\n10 Elm St,Denver,CO,80203,39.7600,-104.9800\n");
  if (!elmA.ok) throw new Error(`elm A didn't import: ${JSON.stringify(elmA)}`);
  const elmACut = await cutWalkbooks(owner, job.id, elmA.importId, "50");
  if (!elmACut.ok) throw new Error(`elm A didn't cut: ${JSON.stringify(elmACut)}`);
  // The same door as one already booked (from another file), two units at one address, a door inside, one outside, one with no map point.
  const elmB = await importAddresses(owner, META, "address,unit,city,state,zip,lat,lng\n10 ELM ST,,Denver,CO,80203,39.7600,-104.9800\n20 Elm St,Apt A,Denver,CO,80203,39.7601,-104.9801\n20 Elm St,Apt B,Denver,CO,80203,39.7601,-104.9801\n30 Elm St,,Denver,CO,80203,39.7602,-104.9802\n99 Far St,,Denver,CO,80203,39.9000,-104.5000\n40 Nowhere St,,Denver,CO,80203,,\n");
  if (!elmB.ok) throw new Error(`elm B didn't import: ${JSON.stringify(elmB)}`);
  const elmBox = box(-104.985, 39.755, -104.975, 39.765);
  const booksBefore = await p.walkbook.count({ where: { jobId: job.id } });
  const pv = await previewCut(owner, job.id, elmB.importId, "2", new Date(), elmBox);
  check("a preview counts the doors inside: two units at one address are two doors, the booked door and the ones outside or unplaced are not", pv.ok && pv.doors === 3 && pv.booked === 1 && pv.outside === 1 && pv.noPoint === 1 && pv.sizes.join() === "2,1" && pv.problem === null, pv);
  check("…and makes nothing", (await p.walkbook.count({ where: { jobId: job.id } })) === booksBefore);
  check("…and its map is a point and a book number per door, nothing else", pv.ok && pv.points.length === 3 && pv.points.every((pt) => Object.keys(pt).sort().join() === "book,lat,lng"), pv.ok && pv.points);
  check("…numbered where the cut will start", pv.ok && pv.firstNumber === elmACut.firstNumber + elmACut.books && pv.points.every((pt) => pt.book === pv.firstNumber || pt.book === pv.firstNumber + 1));
  // Slide the west edge past 30 Elm and extend the east edge to 99 Far. Both units remain;
  // every count and book number matches, but the original preview must not authorize this cut.
  const shiftedBox = box(-104.98015, 39.755, -104.49, 39.91);
  const shifted = await previewCut(owner, job.id, elmB.importId, "2", new Date(), shiftedBox);
  if (!pv.ok || !shifted.ok) throw new Error("Could not preview both Elm areas");
  check("equal counts and sizes but one different door give a different preview key",
    shifted.doors === pv.doors && shifted.firstNumber === pv.firstNumber && shifted.sizes.join() === pv.sizes.join() &&
    shifted.booked === pv.booked && shifted.outside === pv.outside && shifted.noPoint === pv.noPoint &&
    shifted.points.some((pt) => pt.lng === -104.5) && !pv.points.some((pt) => pt.lng === -104.5) && shifted.key !== pv.key, shifted);
  const swapped = await cutWalkbooks(owner, job.id, elmB.importId, "2", new Date(), shiftedBox, {}, { expectKey: pv.key });
  check("the first area's key cannot cut the second, even with identical totals",
    !swapped.ok && "changed" in swapped && swapped.changed === true && (await p.walkbook.count({ where: { jobId: job.id } })) === booksBefore, swapped);
  const pvAgain = await previewCut(owner, job.id, elmB.importId, "10", new Date(), elmBox);
  check("a preview with other sizing is another preview: its key differs", pv.ok && pvAgain.ok && pvAgain.key !== pv.key && pvAgain.sizes.join() === "3" && pvAgain.doors === pv.doors);
  const resized = await cutWalkbooks(owner, job.id, elmB.importId, "10", new Date(), elmBox, {}, { expectKey: pv.ok ? pv.key : "" });
  check("creating with sizing changed since the preview is refused, and makes nothing", !resized.ok && "changed" in resized && resized.changed === true && (await p.walkbook.count({ where: { jobId: job.id } })) === booksBefore, resized);
  // Another cut on the job takes the numbers the preview showed: the doors are the same, the books would not be.
  const elmC = await importAddresses(owner, META, "address,city,state,zip,lat,lng\n70 Oak St,Denver,CO,80203,39.7000,-104.9000\n");
  if (!elmC.ok) throw new Error(`elm C didn't import: ${JSON.stringify(elmC)}`);
  const pvBeforeC = await previewCut(owner, job.id, elmB.importId, "2", new Date(), elmBox);
  const elmCCut = await cutWalkbooks(owner, job.id, elmC.importId, "50");
  const numbersTaken = await cutWalkbooks(owner, job.id, elmB.importId, "2", new Date(), elmBox, {}, { expectKey: pvBeforeC.ok ? pvBeforeC.key : "" });
  check("a preview whose book numbers another cut has since taken is refused, though its doors are all still there", pvBeforeC.ok && elmCCut.ok && !numbersTaken.ok && "changed" in numbersTaken && numbersTaken.changed === true && /changed since your preview/.test(numbersTaken.reason), numbersTaken);
  const pvFresh = await previewCut(owner, job.id, elmB.importId, "2", new Date(), elmBox);
  check("…and the fresh preview numbers after that cut", pvFresh.ok && elmCCut.ok && pvFresh.firstNumber === elmCCut.firstNumber + elmCCut.books && pvFresh.doors === 3, pvFresh);
  const fromPv = await cutWalkbooks(owner, job.id, elmB.importId, "2", new Date(), elmBox, {}, { expectKey: pvFresh.ok ? pvFresh.key : "" });
  const madeStops = await p.walkbookStop.count({ where: { walkbook: { importId: elmB.importId } } });
  const madeSizes = (await p.walkbook.findMany({ where: { importId: elmB.importId }, orderBy: { number: "asc" }, select: { number: true, _count: { select: { stops: true } } } }));
  check("creating from the preview makes exactly what it showed: the doors, the numbers and the sizes", pvFresh.ok && fromPv.ok && fromPv.stops === pvFresh.doors && fromPv.firstNumber === pvFresh.firstNumber && madeStops === pvFresh.doors && madeSizes.map((b) => b._count.stops).join() === pvFresh.sizes.join() && madeSizes[0].number === pvFresh.firstNumber, { fromPv, madeSizes });
  // Resolve IDs independently of the cut predicate. CSV rows 3 and 4 are the two units at the same map point.
  const elmRows = await p.importedAddress.findMany({ where: { importId: elmB.importId }, select: { rowNumber: true, id: true } });
  const checkDoors = async (label: string, firstNumber: number, rows: number[]) => {
    const expected = elmRows.filter((r) => rows.includes(r.rowNumber)).map((r) => r.id).sort();
    const stops = await p.walkbookStop.findMany({
      where: { walkbook: { importId: elmB.importId, jobId: job.id, number: { gte: firstNumber } } }, select: { addressId: true },
    });
    const actual = stops.map((st) => st.addressId).sort();
    check(label, expected.length === rows.length && actual.length === expected.length && actual.every((id, i) => id === expected[i]));
  };
  if (!fromPv.ok) throw new Error("Could not create the reviewed Elm area");
  await checkDoors("the area books contain exactly both units and 30 Elm, not the booked, outside or unplaced door", fromPv.firstNumber, [3, 4, 5]);
  const twice = await cutWalkbooks(owner, job.id, elmB.importId, "2", new Date(), elmBox, {}, { expectKey: pvFresh.ok ? pvFresh.key : "" });
  check("pressing create twice books nothing twice: the second is refused as changed", !twice.ok && "changed" in twice && twice.changed === true && (await p.walkbookStop.count({ where: { walkbook: { importId: elmB.importId } } })) === madeStops, twice);
  const pvEmpty = await previewCut(owner, job.id, elmB.importId, "2", new Date(), elmBox);
  check("a preview of an area with nothing left says so, with why", pvEmpty.ok && pvEmpty.doors === 0 && pvEmpty.sizes.length === 0 && pvEmpty.booked === 4, pvEmpty);
  const pvNowhere = await previewCut(owner, job.id, elmB.importId, "2", new Date(), box(-100, 30, -99, 31));
  check("a preview of an area with none of the file's doors in it is empty, not an error", pvNowhere.ok && pvNowhere.doors === 0 && pvNowhere.outside === 1 && pvNowhere.noPoint === 1, pvNowhere);
  const pvWhole = await previewCut(owner, job.id, elmB.importId, "50");
  check("with no area the preview counts the whole file, unplaced doors included (the cut takes them, the map can't draw them)", pvWhole.ok && pvWhole.doors === 2 && pvWhole.noPoint === 1 && pvWhole.points.length === 1, pvWhole);
  const pvOther = await previewCut({ profileId: OWNER, orgId: OTHER_ORG }, job.id, elmB.importId, "2", new Date(), elmBox);
  check("another organization can't preview this job", !pvOther.ok && pvOther.reason === "Job not found.", pvOther);
  const staleKey = pvWhole.ok ? pvWhole.key : "";
  const elmRest = await cutWalkbooks(owner, job.id, elmB.importId, "50", new Date(), null, {}, { expectKey: staleKey });
  if (!elmRest.ok) throw new Error("Could not create the reviewed whole file");
  await checkDoors("Whole file adds exactly 99 Far and the unplaced door, never the booked repeat", elmRest.firstNumber, [6, 7]);
  const elmStale = await cutWalkbooks(owner, job.id, elmB.importId, "50", new Date(), null, {}, { expectKey: staleKey });
  check("a preview made stale by another cut is refused, not cut as something else", elmRest.ok && !elmStale.ok && "changed" in elmStale && elmStale.changed === true, elmStale);

  // --- Take back from people who left ---
  const tb = (await loadJobWalkbooks(ORG, job.id))!;
  const e0Books = tb.books.filter((bk) => bk.holder?.engagementId === e0).map((bk) => bk.id);
  const e1Books = tb.books.filter((bk) => bk.holder?.engagementId === e1).map((bk) => bk.id);
  check("the stage is set: one worker holds two books or more, the other at least one", e0Books.length >= 2 && e1Books.length > 0, { e0Books, e1Books });
  const nobodyLeft = await takeBackFromLeft(owner, job.id);
  check("with everyone still hired it takes nothing back", nobodyLeft.ok && nobodyLeft.taken === 0 && nobodyLeft.skipped === 0 && nobodyLeft.stopped === null, nobodyLeft);
  // Under the lock it looks again: a holder who is hired keeps the book even if the page thought they had left.
  const hiredHolder = await assignWalkbook(owner, e0Books[0], "", new Date(), { onlyFrom: e0 });
  check("a take-back from someone who turns out to be hired is passed over", hiredHolder.ok && !hiredHolder.changed && hiredHolder.skipped === true && (await loadJobWalkbooks(ORG, job.id))!.books.find((bk) => bk.id === e0Books[0])?.holder?.engagementId === e0, hiredHolder);
  await p.engagement.update({ where: { id: e0 }, data: { status: "CANCELLED" } });
  check("another organization can't take this job's books back", !(await takeBackFromLeft({ profileId: OWNER, orgId: OTHER_ORG }, job.id)).ok);
  // A book handed on to a hired worker since the page was drawn is not taken from them.
  await assignWalkbook(owner, e0Books[0], e1);
  const rowsOf = async () => [await p.walkbookAssignment.count({ where: { walkbookId: { in: e0Books }, engagementId: null } }), await p.auditEvent.count({ where: { action: "walkbook.returned", entityId: { in: e0Books } } }), await p.notification.count()];
  const tbBefore = await rowsOf();
  const handedOn = await assignWalkbook(owner, e0Books[0], "", new Date(), { onlyFrom: e0 });
  check("a book handed on meanwhile stays with its new holder, and nothing is written", handedOn.ok && !handedOn.changed && handedOn.skipped === true && (await loadJobWalkbooks(ORG, job.id))!.books.find((bk) => bk.id === e0Books[0])?.holder?.engagementId === e1 && JSON.stringify(await rowsOf()) === JSON.stringify(tbBefore), handedOn);
  const bothBack = await Promise.all([takeBackFromLeft(owner, job.id), takeBackFromLeft(owner, job.id)]);
  const afterBack = (await loadJobWalkbooks(ORG, job.id))!;
  const tbAfter = await rowsOf();
  const leftCount = e0Books.length - 1;
  check("two presses at once: every book of the worker who left comes back once, and only theirs", bothBack.every((r) => r.ok && r.stopped === null) && bothBack.reduce((n, r) => n + (r.ok ? r.taken : 0), 0) === leftCount && e0Books.slice(1).every((id) => afterBack.books.find((bk) => bk.id === id)?.holder === null) && [e0Books[0], ...e1Books].every((id) => afterBack.books.find((bk) => bk.id === id)?.holder?.engagementId === e1), bothBack);
  check("each take-back is one new history row and one audit row naming who had it; nobody is sent a notice", tbAfter[0] === tbBefore[0] + leftCount && tbAfter[1] === tbBefore[1] + leftCount && tbAfter[2] === tbBefore[2] && (await p.auditEvent.count({ where: { action: "walkbook.returned", entityId: { in: e0Books.slice(1) }, metadata: { path: ["previousEngagementId"], equals: e0 } } })) >= leftCount, { tbBefore, tbAfter });
  // A holder who closed their account has left too.
  await p.worker.update({ where: { id: W[1] }, data: { closedAt: new Date() } });
  const closedBack = await takeBackFromLeft(owner, job.id);
  await p.worker.update({ where: { id: W[1] }, data: { closedAt: null } });
  check("a holder who closed their account counts as having left", closedBack.ok && closedBack.taken === e1Books.length + 1, closedBack);
  await p.engagement.update({ where: { id: e0 }, data: { status: "ACTIVE" } });

  // --- A file past its date shows no address, even before its deletion has run ---
  // A file of its own, with record IDs and no map points.
  const lateFile = await importAddresses(owner, META, "Voter ID,First Name,address,city,state,zip\nL1,Lee,1 Late Ln,Denver,CO,80202\nL2,Lou,2 Late Ln,Denver,CO,80202\n");
  const lateBooks = lateFile.ok ? await cutWalkbooks(owner, job.id, lateFile.importId, "50") : null;
  if (!lateFile.ok || !lateBooks?.ok) throw new Error(`the late file didn't import and cut: ${JSON.stringify([lateFile, lateBooks])}`);
  const live = await p.walkbook.findFirstOrThrow({ where: { jobId: job.id, importId: lateFile.importId }, select: { id: true, importId: true } });
  const shownBefore = (await loadWalkbookForStaff(ORG, live.id))!.stops.some((st) => !st.purged && st.line1);
  const lateStops = (await loadWalkbookForStaff(ORG, live.id, new Date(Date.now() + 31 * 86_400_000)))!.stops;
  check("a walkbook whose file is past its date shows staff no address, deleted yet or not", shownBefore && lateStops.length > 0 && lateStops.every((st) => st.purged && st.line1 === ""), { shownBefore, late: lateStops.slice(0, 2) });
  // The same everywhere else staff look, with the file really past its date and its deletion not yet run.
  const q = parseConsoleQuery({ book: live.id });
  const exQ = { outcome: null, bookId: live.id, holderId: null };
  const consoleBefore = (await loadConsole(ORG, job.id, q))!;
  const exBefore = await loadExportRows(ORG, job.id, exQ);
  const stopOne = consoleBefore.stops[0];
  const inspBefore = await loadStopHistory(ORG, stopOne.id, job.id);
  check("before its date: the console, the inspector and the export show the address, and the export its record ID", consoleBefore.stops.every((st) => !st.purged && st.line1) && !!inspBefore?.address?.line1 && exBefore.ok && exBefore.rows.every((r) => r.line1 && r.sourceRecordId), { c: consoleBefore.stops.slice(0, 1), inspBefore: inspBefore?.address, ex: exBefore.ok ? exBefore.rows.slice(0, 1) : exBefore });
  await p.addressImport.update({ select: { id: true }, where: { id: live.importId }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000), deleteAfter: new Date(Date.now() - 86_400_000) } });
  const stillStored = await p.importedAddress.count({ where: { importId: live.importId } });
  const lateList = (await loadJobWalkbooks(ORG, job.id, { unplaced: true }))!.imports.find((i) => i.id === live.importId);
  check("staff's file list offers nothing of a file past its date to place or cut, and lists no row", stillStored > 0 && !!lateList && lateList.withoutPoint === 0 && lateList.unassigned === 0 && lateList.firstWithoutPoint.length === 0, lateList);
  const lateConsole = (await loadConsole(ORG, job.id, q))!;
  check("the console shows no address of a file past its date", lateConsole.stops.length === consoleBefore.stops.length && lateConsole.stops.every((st) => st.purged && st.line1 === "" && st.lat === null), lateConsole.stops.slice(0, 2));
  check("…nor the inspector", (await loadStopHistory(ORG, stopOne.id, job.id))?.address === null);
  const lateEx = await loadExportRows(ORG, job.id, exQ);
  check("…nor the export: no address and no record ID", lateEx.ok && exBefore.ok && lateEx.rows.length === exBefore.rows.length && lateEx.rows.every((r) => !r.line1 && !r.sourceRecordId), lateEx.ok ? lateEx.rows.slice(0, 2) : lateEx);
  const lateGeo = await geocodeImport(owner, live.importId, null, async () => { throw new Error("nothing may be sent"); });
  check("…and none of it is sent for map points", !lateGeo.ok && /past its 30 days/.test(lateGeo.reason), lateGeo);
  const lateSplit = await splitWalkbook(owner, live.id, "1");
  check("…and its walkbook can't be split: book and stop number are the only key its results have left", !lateSplit.ok && /deleted/.test(lateSplit.reason) && (await loadWalkbookForStaff(ORG, live.id))!.stops.length === 2, lateSplit);
  const lateCut = await cutWalkbooks(owner, job.id, live.importId, "5");
  check("…or cut into new walkbooks", !lateCut.ok && /past its 30 days/.test(lateCut.reason), lateCut);

  // --- Party filter (Dec 15 2026): a Democratic campaign's cut keeps doors where someone is registered Democratic ---
  const demJob = await createJob(ORG, OWNER, (() => {
    const v = validateJob({
      type: "CANVASS", title: "Party test", jurisdictionId: seeded.jurisdictionId, startsAt: `${year}-03-01`, endsAt: `${year}-04-01`, city: "Denver", state: "CO",
      compensationMethod: "HOURLY", payRate: "24", headcount: "40", hiringModes: ["instant_claim"], campaignType: "candidate", affiliation: "democratic",
      message: "Talk to voters.", contactEmergency: "a", contactDisputes: "b", contactLostMaterials: "c", launchMode: "SELF",
    });
    if (!v.ok) throw new Error(JSON.stringify(v.errors));
    return v.value;
  })());
  // 1 Vote St: a Republican and a Democrat (the second row is skipped as the same door, but counted). 2: Republican only.
  // 3: unaffiliated. 4: no party listed. 5: Green. 6: Democrat.
  const partyFile = await importAddresses(owner, META, [
    "VANID,Name,Party,address,city,state,zip",
    "P1,Rae,REP,1 Vote St,Denver,CO,80202", "P2,Dee,DEM,1 Vote St,Denver,CO,80202", "P3,Rob,R,2 Vote St,Denver,CO,80202",
    "P4,Una,UNA,3 Vote St,Denver,CO,80202", "P5,Nob,,4 Vote St,Denver,CO,80202", "P6,Gil,GRN,5 Vote St,Denver,CO,80202", "P7,Dot,Democratic,6 Vote St,Denver,CO,80202",
  ].join("\n") + "\n");
  check("a file with a party column imports", partyFile.ok, partyFile);
  if (partyFile.ok) {
    const pv = await previewCut(owner, demJob.id, partyFile.importId, "50", new Date(), null, { party: "party" });
    check("the preview keeps the household with a Democrat and the Democrat's door, and counts the rest by why", pv.ok && pv.doors === 2 && pv.party === "democratic" && pv.notParty === 3 && pv.noParty === 1, pv);
    const pvU = await previewCut(owner, demJob.id, partyFile.importId, "50", new Date(), null, { party: "with_unaffiliated" });
    check("with no-party voters too, the unaffiliated door joins", pvU.ok && pvU.doors === 3 && pvU.notParty === 2 && pvU.noParty === 1, pvU);
    const pvAll = await previewCut(owner, demJob.id, partyFile.importId, "50", new Date(), null, { party: "off" });
    check("off takes every door", pvAll.ok && pvAll.doors === 6 && pvAll.party === null, pvAll);
    const bogus = await previewCut(owner, demJob.id, partyFile.importId, "50", new Date(), null, { party: "republican" });
    check("the form can't name a party: only whether to use the job's", !bogus.ok, bogus);
    const onNonpartisan = await previewCut(owner, job.id, partyFile.importId, "50", new Date(), null, { party: "party" });
    check("a nonpartisan job can't filter by party", !onNonpartisan.ok && /Democratic or Republican/.test(onNonpartisan.reason), onNonpartisan);
    const made = pv.ok ? await cutWalkbooks(owner, demJob.id, partyFile.importId, "50", new Date(), null, { party: "party" }, { expectKey: pv.key }) : null;
    check("the cut makes exactly the previewed doors and says how many party left out", !!made && made.ok && made.stops === 2 && made.byParty === 4 && made.left === 4, made);
    const lines = await p.walkbookStop.findMany({ where: { walkbook: { jobId: demJob.id } }, select: { address: { select: { line1: true } } } });
    check("…the Democrat's household and the Democrat's door", lines.map((l) => l.address?.line1).sort().join("|") === "1 Vote St|6 Vote St", lines);
    const audit = await p.auditEvent.findFirst({ where: { action: "walkbook.cut", entityId: demJob.id }, orderBy: { createdAt: "desc" }, select: { metadata: true } });
    const pf = (audit?.metadata as { partyFilter?: { party: string; notParty: number; noParty: number } } | null)?.partyFilter;
    check("the cut's audit records the filter and its counts, no names", pf?.party === "democratic" && pf.notParty === 3 && pf.noParty === 1 && !JSON.stringify(audit).includes("Dee"), audit);
    const rest = await previewCut(owner, demJob.id, partyFile.importId, "50", new Date(), null, { party: "off" });
    check("the doors left out stay in the file for a later cut", rest.ok && rest.doors === 4 && rest.booked === 2, rest);
  }
  // An area and a party together: inside the box, a Democrat's door is cut; a Republican's inside and a Democrat's outside stay.
  const mapped = await importAddresses(owner, META, "address,city,state,zip,party,lat,lng\n10 Map St,Denver,CO,80202,DEM,40,-104.95\n11 Map St,Denver,CO,80202,REP,40,-104.95\n12 Map St,Denver,CO,80202,DEM,41,-104.95\n");
  const inBox = JSON.stringify({ type: "Polygon", coordinates: [[[-105, 39.9], [-105, 40.1], [-104.9, 40.1], [-104.9, 39.9], [-105, 39.9]]] });
  const areaParty = mapped.ok ? await previewCut(owner, demJob.id, mapped.importId, "50", new Date(), inBox, { party: "party" }) : null;
  check("area and party together: one door, one outside, one of another party", !!areaParty && areaParty.ok && areaParty.doors === 1 && areaParty.outside === 1 && areaParty.notParty === 1 && areaParty.noParty === 0, areaParty);
  const bothCut = areaParty && areaParty.ok && mapped.ok ? await cutWalkbooks(owner, demJob.id, mapped.importId, "50", new Date(), inBox, { party: "party" }, { expectKey: areaParty.key }) : null;
  check("…and the cut leaves areaParty for later, saying which by party", !!bothCut && bothCut.ok && bothCut.stops === 1 && bothCut.left === 2 && bothCut.byParty === 1, bothCut);
  const blank = await importAddresses(owner, META, "address,city,state,zip,party\n20 Blank St,Denver,CO,80202,\n");
  const blankCut = blank.ok ? await previewCut(owner, demJob.id, blank.importId, "50", new Date(), null, { party: "party" }) : null;
  check("a party column with nothing in it: every door is 'no party listed', none cut", !!blankCut && blankCut.ok && blankCut.doors === 0 && blankCut.noParty === 1, blankCut);
  const noParty = await importAddresses(owner, META, "address,city,state,zip\n7 Vote St,Denver,CO,80202\n");
  const noPartyCut = noParty.ok ? await previewCut(owner, demJob.id, noParty.importId, "50", new Date(), null, { party: "party" }) : null;
  check("a file with no party column is refused with a clear reason, never cut as if no one were registered", !!noPartyCut && !noPartyCut.ok && /no party registration column/.test(noPartyCut.reason), noPartyCut);

  await p.$disconnect();
  if (fails) { console.log(`${fails} failed`); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
