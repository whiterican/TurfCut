import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireArea } from "@/lib/employer-session";
import { canUse } from "@/lib/access";
import { ActionButton } from "@/components/ActionButton";
import { joinWalkbooksAction, moveStopAction, splitWalkbookAction } from "../actions";
import { UUID_RE } from "@/lib/jobs";
import { loadWalkbookForStaff, purgeExpiredForOrg } from "@/lib/walkbooks-data";
import { ReadingPage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { LocalTime } from "@/components/LocalTime";
import { PrintButton } from "@/components/PrintButton";
import { hasMapPoints, WalkbookMap, WalkbookStops } from "@/components/WalkbookStops";
import { OutcomeLegend, ProgressBar } from "@/components/stops/Outcomes";
import { progressOf } from "@/lib/stop-outcomes";

/** One walkbook for staff: its stops in walking order, where the addresses came from, and who has held it. */
export default async function WalkbookPage({ params }: { params: Promise<{ jobId: string; walkbookId: string }> }) {
  const { jobId, walkbookId } = await params;
  if (!UUID_RE.test(jobId) || !UUID_RE.test(walkbookId)) notFound();
  const session = await requireArea("field", "read");
  // A file past its 30 days is deleted now if it can be; either way its addresses are not shown (loadWalkbookForStaff).
  await purgeExpiredForOrg(session.orgId);
  const wb = await loadWalkbookForStaff(session.orgId, walkbookId, new Date(), { joinable: canUse(session, "field") });
  if (!wb || wb.jobId !== jobId) notFound();
  // Only a book nobody holds can be split: a worker's book never changes under them.
  const canSplit = canUse(session, "field") && wb.stops.length > 1 && !wb.held && wb.stops.every((s) => !s.purged);
  // The same goes for joining: this book and the one joined onto it are both in nobody's hands.
  const canJoin = canUse(session, "field") && wb.stops.length > 0 && !wb.held && wb.stops.every((s) => !s.purged) && wb.joinable.length > 0;

  const canMove = canUse(session, "field") && wb.stops.length > 1 && !wb.held && wb.stops.every((s) => !s.purged) && wb.movable.length > 0;

  return (
    <ReadingPage
      org
      head={
        <Masthead eyebrow={wb.job.title} title={wb.name}>
          <Link transitionTypes={["nav-back"]} href={`/jobs/${jobId}/walkbooks`} className="btn-ghost no-print">
            <ChevronLeft aria-hidden className="size-4 shrink-0" />
            Walkbooks
          </Link>
          {wb.stops.length > 0 && <PrintButton label="Print walkbook" />}
        </Masthead>
      }
    >
      <section className="section">
        <h2 className="section-title">
          {wb.stops.length} {wb.stops.length === 1 ? "stop" : "stops"}
        </h2>
        {wb.stops.length === 0 ? (
          // Only a join empties a walkbook; its name says which one took the stops.
          <p className="text-muted-sm">This walkbook&apos;s stops were joined onto another one. Its number is retired, and who held it stays on record below.</p>
        ) : (
          <>
            <ProgressBar progress={progressOf(wb.stops.map((s) => s.result))} />
            <OutcomeLegend className="no-print" />
          </>
        )}
        <div className={hasMapPoints(wb.stops) ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start" : "max-w-2xl"}>
          {hasMapPoints(wb.stops) && (
            <div className="lg:sticky lg:top-4 lg:order-2">
              <WalkbookMap stops={wb.stops} className="h-64 lg:h-[28rem]" />
            </div>
          )}
          <div className="lg:order-1">
            {wb.stops.length > 0 && <WalkbookStops stops={wb.stops} />}
          </div>
        </div>
      </section>

      {canSplit && (
        <section className="section no-print">
          <h2 className="section-title">Split in two</h2>
          <ActionButton
            action={splitWalkbookAction}
            fields={{ walkbookId: wb.id }}
            label="Split this walkbook"
            pendingLabel="Splitting…"
            variant="btn-secondary"
            confirm={{ text: "The stops after that one move to a new walkbook with the job's next number, counted from 1. Outcomes stay with their doors. Sheets already printed will be out of date, and doors the last holder marked without signal and never sent are lost for the stops that move.", label: "Split" }}
          >
            <label className="block max-w-xs space-y-1.5">
              <span className="text-sm font-semibold text-fg">Last stop that stays (1 to {wb.stops.length - 1})</span>
              <input name="after" type="number" inputMode="numeric" min={1} max={wb.stops.length - 1} step={1} required defaultValue={Math.floor(wb.stops.length / 2)} className="field" />
            </label>
          </ActionButton>
        </section>
      )}

      {canJoin && (
        <section className="section no-print">
          <h2 className="section-title">Join another onto this one</h2>
          <ActionButton
            action={joinWalkbooksAction}
            fields={{ walkbookId: wb.id }}
            label="Join a walkbook onto this one"
            pendingLabel="Joining…"
            variant="btn-secondary"
            confirm={{ text: "Its stops go to the end of this walkbook, in the order they have, and its number is retired. Outcomes stay with their doors. Sheets already printed and files already exported will be out of date, and doors its last holder marked without signal and never sent are lost.", label: "Join" }}
          >
            <label className="block max-w-md space-y-1.5">
              <span className="text-sm font-semibold text-fg">Walkbook to join onto this one</span>
              <select name="fromId" required defaultValue="" className="field">
                <option value="" disabled>
                  Choose…
                </option>
                {wb.joinable.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {o.stops} {o.stops === 1 ? "stop" : "stops"}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-hint">Only walkbooks from the same file that nobody holds, and only where the two together are 500 stops or fewer.</p>
          </ActionButton>
        </section>
      )}

      {canMove && (
        <section className="section no-print">
          <h2 className="section-title">Move one stop</h2>
          <ActionButton
            action={moveStopAction}
            fields={{ walkbookId: wb.id }}
            label="Move a stop to another walkbook"
            pendingLabel="Moving…"
            variant="btn-secondary"
            confirm={{ text: "The stop goes to the end of the walkbook you pick, and the stops after it here move up one. Its outcomes stay with it. Sheets already printed and files already exported will be out of date, and if the last holder marked this door without signal and never sent it, that mark is lost.", label: "Move" }}
          >
            <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="min-w-0 space-y-1.5">
                <span className="text-sm font-semibold text-fg">Stop</span>
                {/* The stop itself, not its number: a press sent twice then can't move the door that took its place. */}
                <select name="stopId" required defaultValue={wb.stops[wb.stops.length - 1].id} className="field">
                  {wb.stops.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.stopNumber}. {st.line1}
                      {st.unit ? ` ${st.unit}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 space-y-1.5">
                <span className="text-sm font-semibold text-fg">To walkbook</span>
                <select name="toId" required defaultValue="" className="field">
                  <option value="" disabled>
                    Choose…
                  </option>
                  {wb.movable.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} · {o.stops} {o.stops === 1 ? "stop" : "stops"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="text-hint">Only to walkbooks from the same file that nobody holds.</p>
          </ActionButton>
        </section>
      )}

      <section className="section no-print">
        <h2 className="section-title">Where the addresses came from</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-hint">File</dt>
          <dd className="min-w-0 break-words text-fg">{wb.import.fileName}</dd>
          <dt className="text-hint">Source</dt>
          <dd className="min-w-0 break-words text-fg">{wb.import.recordSource}</dd>
          <dt className="text-hint">Purpose</dt>
          <dd className="min-w-0 break-words text-fg">{wb.import.purpose}</dd>
          <dt className="text-hint">License</dt>
          <dd className="min-w-0 break-words text-fg">{wb.import.license}</dd>
        </dl>
      </section>

      <section className="section no-print">
        <h2 className="section-title">Who has held it</h2>
        {wb.history.length === 0 ? (
          <p className="text-muted-sm">Not handed out yet.</p>
        ) : (
          <ol className="space-y-1 text-sm text-fg">
            {wb.history.map((h) => (
              <li key={h.id}>
                <LocalTime iso={h.at.toISOString()} mode="short" /> · {h.name ? `Handed to ${h.name}` : "Taken back"}
              </li>
            ))}
          </ol>
        )}
      </section>
    </ReadingPage>
  );
}
