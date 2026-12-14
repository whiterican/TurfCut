import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, Printer } from "lucide-react";
import { requireArea } from "@/lib/employer-session";
import { canUse } from "@/lib/access";
import { UUID_RE } from "@/lib/jobs";
import { loadJobWalkbooks, purgeExpiredForOrg } from "@/lib/walkbooks-data";
import { WorkspacePage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { ActionButton } from "@/components/ActionButton";
import { LocalTime } from "@/components/LocalTime";
import { TakeFocus } from "@/components/stops/TakeFocus";
import { OutcomeLegend, ProgressBar } from "@/components/stops/Outcomes";
import { WalkbookImport } from "@/components/staff/WalkbookImport";
import { WalkbookCut } from "@/components/staff/WalkbookCut";
import { TurfMap } from "@/components/TurfMap";
import { BOOK_INK, bookColor } from "@/lib/book-colors";
import { assignWalkbookAction, deleteFileDataAction, geocodeFileAction, handOutRestAction, takeBackLeftAction } from "./actions";
import { BOOKS_PER_PAGE, HAND_OUT_AT_ONCE, CALIFORNIA_POLL_NOTICE, handOutPlan, handOutWords, pollNoticeStates, stranded, takeBackWords, RETENTION_DAYS, SOURCE_SYSTEMS } from "@/lib/walkbooks";
import { walkbookAssignmentPage } from "@/lib/walkbook-assignment-page";
import { loadPollSetup } from "@/lib/poll-data";
import { PollSetup } from "@/components/staff/PollSetup";

/** Placing a file's addresses waits on the Census Bureau's geocoder (up to 35 seconds for 1,000 addresses). */
export const maxDuration = 60;

/**
 * A job's walkbooks (W1): bring an authorized file, cut its addresses into
 * numbered walkbooks, hand each to a worker hired on the job. Anyone who can
 * see the field sees this page; those who run it make the changes.
 */
const PAGE_SIZE = BOOKS_PER_PAGE;

export default async function JobWalkbooksPage({ params, searchParams }: { params: Promise<{ jobId: string }>; searchParams: Promise<{ page?: string; area?: string; book?: string | string[] }> }) {
  const { jobId } = await params;
  const { page: pageRaw, area: areaRaw, book: bookRaw } = await searchParams;
  if (!UUID_RE.test(jobId)) notFound();
  const session = await requireArea("field", "read");
  // A file past its 30 days goes now, whether or not the daily deletion ran.
  await purgeExpiredForOrg(session.orgId);
  // "Only doors inside an area I draw" is switched on for one file at a time; only then, and only for staff who can cut, are its points read.
  const areaFile = canUse(session, "field") && typeof areaRaw === "string" && UUID_RE.test(areaRaw) ? areaRaw : null;
  const data = await loadJobWalkbooks(session.orgId, jobId, { unplaced: true, cutPointsFor: areaFile, bookPoints: true });
  if (!data) notFound();
  const canEdit = canUse(session, "field");
  // Paging keeps the cut-by-area switch where it is.
  const keepArea = areaFile ? `&area=${areaFile}` : "";
  const { job, books, imports, hired } = data;
  // A canvass job's poll: anyone who sees the field sees the questions; job editors change them.
  const poll = job.type === "CANVASS" ? await loadPollSetup(session.orgId, job.id) : null;
  const { page, pages, selected, issue: lookupIssue } = walkbookAssignmentPage(books, PAGE_SIZE, pageRaw, bookRaw);
  const shown = books.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const stopTotal = books.reduce((n, b) => n + b.stops, 0);
  const settled = books.reduce((n, b) => n + b.progress.settled, 0);
  const signatures = books.reduce((n, b) => n + b.progress.signatures, 0);
  const handedOut = books.filter((b) => b.holder?.stillHired).length;
  // What "Hand out the rest" would do right now, so the button can say it before it is pressed.
  const plan = canEdit ? handOutPlan(books, hired) : [];
  // Books stuck with someone who is no longer hired: nobody can work them until they come back.
  const stuck = canEdit ? stranded(books) : [];
  // Match the files the cut form actually offers. Files that are exhausted, expired or deleted have no doors left.
  const canCut = imports.some((i) => i.unassigned > 0);
  const importLabel = (i: (typeof imports)[number]) => `${i.fileName} (${i.recordSource})`;

  return (
    <WorkspacePage
      gap={4}
      head={
        <Masthead eyebrow={job.title} title="Walkbooks">
          <Link transitionTypes={["nav-back"]} href={`/jobs/${job.id}`} className="btn-ghost max-sm:px-2">
            <ChevronLeft aria-hidden className="size-4 shrink-0" />
            Job
          </Link>
          {books.length > 0 && (
            <Link href={`/jobs/${job.id}/walkbooks/console`} className="btn-secondary max-sm:px-3">
              Console
            </Link>
          )}
          {books.length > 0 && (
            <Link href={`/jobs/${job.id}/walkbooks/print${page > 1 ? `?page=${page}` : ""}`} className="btn-ghost max-sm:px-2">
              <Printer aria-hidden className="hidden size-4 min-[360px]:block" />
              Walk sheets
            </Link>
          )}
        </Masthead>
      }
    >
      <section className="section">
        <h2 className="sr-only">Walkbooks on this job</h2>
        {books.length > 0 && (
          <dl className="card !p-3 grid grid-cols-2 gap-y-2 text-center min-[365px]:grid-cols-4 min-[365px]:divide-x min-[365px]:divide-border">
            {[
              ["Walkbooks", books.length],
              ["Stops", stopTotal],
              ["Handed out", `${handedOut} of ${books.length}`],
              [job.type === "PETITION" ? "Signatures" : "Settled", job.type === "PETITION" ? signatures : `${stopTotal ? Math.round((settled / stopTotal) * 100) : 0}%`],
            ].map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col-reverse justify-end gap-0.5 [overflow-wrap:anywhere] sm:px-4 sm:py-1">
                {/* The term first, as a list is read ("Walkbooks, 25"); shown below the figure. */}
                <dt className="text-xs text-muted sm:text-sm">{label}</dt>
                <dd className="text-lg font-bold tabular-nums text-fg sm:text-2xl">{typeof value === "number" ? value.toLocaleString("en-US") : value}</dd>
              </div>
            ))}
          </dl>
        )}
        {books.length === 0 && (
          <div className="empty-state">
            <p className="empty-state-title">No walkbooks yet</p>
            <p className="empty-state-body">
              {!canEdit ? "Someone who runs the field can import an address file and cut walkbooks." : canCut ? "Choose an imported file, then preview the doors before you make walkbooks." : "Import an address file to start dividing doors into walkbooks."}
            </p>
          </div>
        )}
        {canEdit && (
          <div className="flex flex-wrap items-start justify-between gap-2 sm:justify-start [&>details]:min-w-0 [&>details[open]]:w-full">
            {stuck.length > 0 && (
              <ActionButton
                action={takeBackLeftAction}
                fields={{ jobId: job.id }}
                label={`Take back ${stuck.length >= HAND_OUT_AT_ONCE ? `the first ${HAND_OUT_AT_ONCE}` : stuck.length} from people who left`}
                pendingLabel="Taking back…"
                variant="btn-secondary"
                confirm={{
                  text: takeBackWords(stuck.length),
                  label: "Take back",
                }}
              />
            )}
            {plan.length > 0 && (
              <ActionButton
                action={handOutRestAction}
                fields={{ jobId: job.id }}
                label={`Hand out ${plan.length} ${plan.length === 1 ? "walkbook" : "walkbooks"}`}
                pendingLabel="Handing out…"
                variant="btn-primary max-sm:px-3"
                confirm={{
                  text: handOutWords(plan),
                  label: "Hand them out",
                }}
              />
            )}
            <a href={canCut ? "#make-walkbooks" : "#import-addresses"} className={books.length ? "btn-secondary max-sm:px-3" : "btn-primary"}>
              <Plus aria-hidden className="size-4" />
              {canCut ? "Make walkbooks" : "Import addresses"}
            </a>
          </div>
        )}
        {books.length > 0 && (
          <div className={data.bookPoints.length ? "grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] xl:items-start xl:gap-6" : "max-w-3xl"}>
            {data.bookPoints.length > 0 && (
              <div className="min-w-0 space-y-2 xl:sticky xl:top-6">
                <TurfMap
                  pins={data.bookPoints.map((p, i) => ({ id: `b${i}`, lat: p.lat, lng: p.lng, color: bookColor(p.number), mark: String(p.number), markInk: BOOK_INK, label: `Book ${p.number}` }))}
                  className="h-56 sm:h-80 xl:h-[clamp(22rem,56svh,38rem)]"
                  label="Map of this job's walkbooks: each dot is a door, in its walkbook's colour"
                />
                <p className="text-hint">Each dot is a door, numbered with its walkbook.{data.bookPointsThinned && " Large walkbooks show some of their doors."}</p>
              </div>
            )}
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="section-title">Assignments</h3>
                <details className="group min-w-0 open:basis-full">
                  <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-muted [&::-webkit-details-marker]:hidden">
                    Outcome key <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
                  </summary>
                  <OutcomeLegend />
                </details>
              </div>
              {(pages > 1 || lookupIssue) && (
                <details className="rounded-[var(--radius-inner)] border border-border bg-surface px-3" open={lookupIssue ? true : undefined}>
                  <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-fg">Find a book by number</summary>
                  {/* Same-page navigation keeps any unfinished cut in its mounted editor. */}
                  <Form action={`/jobs/${job.id}/walkbooks#walkbook-lookup`} scroll={false} prefetch={false} aria-label="Find walkbook assignment" className="space-y-2 pb-3">
                    {areaFile && <input type="hidden" name="area" value={areaFile} />}
                    <input type="hidden" name="page" value={page} />
                    <label htmlFor="walkbook-number" className="block text-sm text-muted">Walkbook number</label>
                    <div className="flex flex-wrap gap-2">
                      <input id="walkbook-number" className="field min-w-0 max-w-36" name="book" type="text" inputMode="numeric" pattern="[0-9]{1,10}" maxLength={10} required aria-describedby={lookupIssue ? "walkbook-lookup" : undefined} />
                      <button type="submit" className="btn-secondary">Find book</button>
                    </div>
                    {lookupIssue && <p id="walkbook-lookup" role="status" tabIndex={-1} className="scroll-mt-24 text-sm font-semibold text-muted">{lookupIssue}</p>}
                  </Form>
                </details>
              )}
              {(selected || lookupIssue) && <TakeFocus id="walkbook-lookup" when={selected?.id ?? lookupIssue ?? ""} />}
              <ul aria-label="Walkbook assignments" className="list-card">
                {shown.map((b) => {
                  const others = hired.filter((h) => h.engagementId !== b.holder?.engagementId);
                  return (
                    <li
                      key={b.id}
                      id={selected?.id === b.id ? "walkbook-lookup" : undefined}
                      tabIndex={selected?.id === b.id ? -1 : undefined}
                      aria-label={selected?.id === b.id ? `Found walkbook ${b.number}: ${b.name}` : undefined}
                      className={`flex flex-wrap items-start gap-2 px-3 pb-3 pt-2 sm:px-4${selected?.id === b.id ? " scroll-mt-24 bg-surface-2" : ""}`}
                    >
                      <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-2">
                        <span className="mt-1.5 grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums" style={{ background: bookColor(b.number), color: BOOK_INK }} aria-hidden>
                          {b.number}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <Link href={`/jobs/${job.id}/walkbooks/${b.id}`} className="flex min-h-11 items-center gap-1 text-sm font-bold text-fg underline-offset-2 hover:underline sm:text-base">
                            <span className="min-w-0 [overflow-wrap:anywhere]">{b.name}</span>
                            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                          </Link>
                          <p className={`text-sm font-semibold [overflow-wrap:anywhere] ${b.holder ? (b.holder.stillHired ? "text-success-msg" : "text-danger-msg") : "text-muted"}`}>
                            {b.holder ? (
                              <>
                                With {b.holder.name}
                                {!b.holder.stillHired && (b.addressesGone ? " · no longer hired: take it back" : " · no longer hired: take it back or hand it on")}
                              </>
                            ) : (
                              "Not handed out"
                            )}
                          </p>
                          <ProgressBar progress={b.progress} />
                          {b.addressesGone && <p className="text-hint">Addresses deleted. Stops and outcomes remain.</p>}
                        </div>
                      </div>
                      {canEdit && ((hired.length > 0 && !b.addressesGone) || b.holder) && (
                        <div className="flex min-w-0 flex-wrap items-start gap-1 has-[details[open]]:basis-full min-[365px]:flex-col [&>details]:min-w-0 [&>details]:max-w-full [&>details[open]]:w-full">
                          {/* Stays mounted once the only hired worker holds it, so the hand-over still says it worked. */}
                          {/* A book whose addresses were deleted is not handed to anyone (the server refuses it too); it can still be taken back. */}
                          {hired.length > 0 && !b.addressesGone && (
                            <details className="group">
                              <summary className="btn-secondary cursor-pointer list-none gap-1 px-3 [&::-webkit-details-marker]:hidden" aria-label={`${b.holder ? "Hand on" : "Hand out"} ${b.name}`}>
                                {b.holder ? "Hand on" : "Hand out"}
                                <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
                              </summary>
                              <div className="mt-2">
                                <ActionButton action={assignWalkbookAction} fields={{ walkbookId: b.id }} label="Hand over" pendingLabel="Saving…" variant="btn-primary" ariaLabel={`Hand over ${b.name}`} disabled={others.length === 0}>
                                  <label className="min-w-0 max-w-full space-y-1.5">
                                    <span className="label">Hired worker</span>
                                    <select name="engagementId" className="field" required defaultValue="" disabled={others.length === 0}>
                                      <option value="" disabled>
                                        {others.length ? "Choose…" : "Nobody else is hired here"}
                                      </option>
                                      {others.map((h) => (
                                        <option key={h.engagementId} value={h.engagementId}>
                                          {h.name}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                </ActionButton>
                              </div>
                            </details>
                          )}
                          {b.holder && (
                            <ActionButton
                              action={assignWalkbookAction}
                              fields={{ walkbookId: b.id, engagementId: "" }}
                              label="Take back"
                              pendingLabel="Taking back…"
                              variant="btn-ghost"
                              ariaLabel={`Take back ${b.name}`}
                              confirm={{ text: `${b.holder.name} stops seeing this walkbook. Who held it, and when, stays in its history.`, label: "Take it back" }}
                            />
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {pages > 1 && (
                <nav aria-label="Walkbook pages" className="flex flex-wrap items-center justify-between gap-3">
                  {page > 1 ? <Link href={`/jobs/${job.id}/walkbooks?page=${page - 1}${keepArea}`} className="btn-secondary">Earlier books</Link> : <span />}
                  <span className="text-muted-sm">Books {(page - 1) * PAGE_SIZE + 1}–{Math.min(books.length, page * PAGE_SIZE)} of {books.length.toLocaleString("en-US")}</span>
                  {page < pages ? <Link href={`/jobs/${job.id}/walkbooks?page=${page + 1}${keepArea}`} className="btn-secondary">Later books</Link> : <span />}
                </nav>
              )}
              {canEdit && books.length > 0 && hired.length === 0 && <p className="text-hint">Hire someone on this job first: only hired workers can hold its walkbooks.</p>}
            </div>
          </div>
        )}
      </section>

      {poll && (
        <section className="section max-w-2xl">
          <h2 className="section-title">Poll</h2>
          <p className="text-muted-sm">Questions workers can ask at a door they mark as Done.</p>
          <details className="group rounded-[var(--radius-inner)] border border-border bg-surface">
            <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-sm font-semibold text-fg underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">How polls work</summary>
            <p className="border-t border-border p-3 text-muted-sm">
              Each question has fixed answer choices (no free text), and a resident can decline. Answers can be changed afterwards; the earlier answer stays in the history. Staff with full access to the field area can read them, and so can the worker who recorded an answer, while they hold the book.
            </p>
          </details>
          {pollNoticeStates(data.states).includes("CA") && (
            <p role="note" className="rounded-[var(--radius-inner)] border border-border bg-surface p-3 text-sm text-fg">
              <span className="font-semibold">This job&apos;s walkbooks have California addresses.</span> {CALIFORNIA_POLL_NOTICE}
            </p>
          )}
          <PollSetup jobId={job.id} current={poll.current} earlier={poll.earlier} canEdit={canUse(session, "jobsEdit")} />
        </section>
      )}

      {canEdit && imports.length > 0 && (
        <section id="make-walkbooks" className="section scroll-mt-24">
          <h2 className="section-title">Make walkbooks</h2>
          <WalkbookCut jobId={job.id} areaFile={areaFile} imports={imports.map((i) => ({ id: i.id, label: importLabel(i), unassigned: i.unassigned, hasPoints: i.hasPoints, points: i.cutPoints, pointsMore: i.cutPointsMore }))} />
        </section>
      )}

      {canEdit && (
        <section id="import-addresses" className="section max-w-2xl scroll-mt-24">
          <h2 className="section-title">Import an address file</h2>
          <p className="text-muted-sm">A file your organization is authorized to use. Stored for {RETENTION_DAYS} days, then deleted. Workers see addresses only.</p>
          <details className="group rounded-[var(--radius-inner)] border border-border bg-surface">
            <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-sm font-semibold text-fg underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">What is stored and who sees it</summary>
            <p className="border-t border-border p-3 text-muted-sm">
              Bring a file your organization is authorized to use: a voter file, a supporter list, a customer list. Each row&apos;s address, its record ID (so your return file can be matched) and its other columns (except ID numbers, birth dates, and payment and password columns) are stored for {RETENTION_DAYS} days, then deleted. Workers see the addresses of the books they hold; the record ID and the other columns are never shown to workers or used to match or rank anyone. You can delete them sooner.
            </p>
          </details>
          <WalkbookImport jobId={job.id} />
        </section>
      )}

      {imports.length > 0 && (
        <section className="section max-w-2xl">
          <h2 className="section-title">Your organization&apos;s files</h2>
          <ul className="space-y-3">
            {imports.map((i) => (
              <li key={i.id} className="card space-y-1">
                <p className="font-bold text-fg [overflow-wrap:anywhere]">{i.fileName}</p>
                <p className="text-muted-sm">
                  Imported <LocalTime iso={i.createdAt.toISOString()} mode="date" /> · {i.keptCount.toLocaleString("en-US")} {i.keptCount === 1 ? "address" : "addresses"}
                  {/* Rows left out are said only when there are some; so are doors still to cut. */}
                  {i.keptCount !== i.rowCount && <> of {i.rowCount.toLocaleString("en-US")} rows</>}
                  {!i.expired && !i.purgedAt && i.unassigned > 0 && <> · {i.unassigned.toLocaleString("en-US")} not on a walkbook here yet</>}
                </p>
                <p className={`text-sm font-semibold ${i.purgedAt ? "text-muted" : "text-fg"}`}>
                  {i.purgedAt ? (
                    <>
                      Deleted <LocalTime iso={i.purgedAt.toISOString()} mode="date" />. Stops and outcomes remain.
                    </>
                  ) : (
                    <>
                      {i.expired ? "Due for deletion since" : "Deletes"} <LocalTime iso={i.deleteAfter.toISOString()} mode="date" />{!i.expired && ", or sooner"}
                    </>
                  )}
                </p>
                {i.overdue && (
                  <p role="alert" className="text-danger-msg">
                    This file&apos;s deletion date has passed and it hasn&apos;t been deleted yet. {canEdit ? "Delete it now" : "Ask someone who runs the field to delete it"}, and tell support: the daily deletion may not be running.
                  </p>
                )}
                {canEdit && !i.purgedAt && i.withoutPoint > 0 && (
                  <div className="space-y-1">
                    <ActionButton
                      action={geocodeFileAction}
                      fields={{ importId: i.id, jobId: job.id }}
                      label={`Add map points (${i.withoutPoint.toLocaleString("en-US")} without)`}
                      pendingLabel="Asking the Census Bureau…"
                      variant="btn-secondary"
                      ariaLabel={`Add map points to the addresses of ${i.fileName}`}
                    />
                    <p className="text-hint">Sends street, city, state and ZIP to the U.S. Census Bureau. Never names. Up to 1,000 a press.</p>
                  </div>
                )}
                {!i.purgedAt && i.firstWithoutPoint.length > 0 && (
                  <details className="group rounded-[var(--radius-inner)] border border-border bg-surface">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-sm font-semibold text-fg underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">
                      Not on the map yet<span className="sr-only">: {i.fileName}</span>
                    </summary>
                    <div className="space-y-2 border-t border-border p-3">
                      <p className="text-muted-sm">These rows are still in walkbooks. If adding map points leaves one out, look for a typo in its street or ZIP.</p>
                      <ul className="space-y-1 text-sm text-fg">
                        {i.firstWithoutPoint.map((a) => (
                          <li key={a.rowNumber} className="min-w-0 break-words">
                            <span className="text-hint">Row {a.rowNumber}</span> {a.line1}{a.unit ? `, ${a.unit}` : ""}, {a.city}, {a.state} {a.zip}
                          </li>
                        ))}
                      </ul>
                      {i.withoutPoint > i.firstWithoutPoint.length && (
                        <p className="text-hint">And {(i.withoutPoint - i.firstWithoutPoint.length).toLocaleString("en-US")} more.</p>
                      )}
                    </div>
                  </details>
                )}
                {canEdit && !i.purgedAt && (
                  <ActionButton
                    action={deleteFileDataAction}
                    fields={{ importId: i.id, jobId: job.id }}
                    label="Delete data now"
                    pendingLabel="Deleting…"
                    variant="btn-secondary"
                    ariaLabel={`Delete data now: ${i.fileName}`}
                    confirm={{ text: "The addresses, record IDs and other columns of this file are deleted for good. Walkbooks already cut keep their stops, outcomes and names, but lose their addresses, and importing the file again won't put them back: it would add its doors as new stops. This can't be undone.", label: "Delete them now" }}
                  />
                )}
                <details className="group rounded-[var(--radius-inner)] border border-border bg-surface">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-sm font-semibold text-fg underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">
                    About this file<span className="sr-only">: {i.fileName}</span>
                  </summary>
                  <div className="space-y-2 border-t border-border p-3">
                    {!i.purgedAt && (
                      <p className="text-muted-sm">
                        Its addresses, record IDs and other columns are deleted <LocalTime iso={i.deleteAfter.toISOString()} mode="date" />, or sooner: when you delete them, or once every job this file is cut for is closed and a week past its end date, with no book cut or job change that week.
                      </p>
                    )}
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  {i.sourceSystem && (
                    <>
                      <dt className="text-hint">System</dt>
                      <dd className="min-w-0 break-words text-fg">{SOURCE_SYSTEMS.find((x) => x.value === i.sourceSystem)?.label ?? i.sourceSystem}</dd>
                    </>
                  )}
                  <dt className="text-hint">Source</dt>
                  <dd className="min-w-0 break-words text-fg">{i.recordSource}</dd>
                  <dt className="text-hint">Purpose</dt>
                  <dd className="min-w-0 break-words text-fg">{i.purpose}</dd>
                  <dt className="text-hint">License</dt>
                  <dd className="min-w-0 break-words text-fg">{i.license}</dd>
                  {i.droppedColumns.length > 0 && (
                    <>
                      <dt className="text-hint">Never stored</dt>
                      <dd className="min-w-0 break-words text-fg">{i.droppedColumns.join(", ")}</dd>
                    </>
                  )}
                </dl>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </WorkspacePage>
  );
}
