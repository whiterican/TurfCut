import Link from "next/link";
import { requireWorker } from "@/lib/worker-session";
import { loadWorkerWalkbooks } from "@/lib/walkbooks-worker-data";
import { ReadingPage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { OutcomeLegend, ProgressBar } from "@/components/stops/Outcomes";
import { progressOf } from "@/lib/stop-outcomes";
import { hasMapPoints, WalkbookStops } from "@/components/WalkbookStops";
import { WorkerMap } from "@/components/stops/WorkerMap";
import { OutboxNotices } from "@/components/stops/OutboxNotices";
import { loadTalkingPoints } from "@/lib/job-brief-data";
import { LinkedText } from "@/components/campaign/LinkedText";

/**
 * The walkbooks a worker holds now (W1), on jobs they're hired on: numbered
 * stops in walking order. A book handed to someone else, or taken back,
 * leaves this page.
 */
export default async function MyWalkbooksPage() {
  const { workerId, userId } = await requireWorker();
  const books = await loadWorkerWalkbooks(workerId);
  // What the campaign wants said, once per job (the worker is hired on every job listed here).
  const jobIds = [...new Set(books.map((b) => b.job.id))];
  const briefs = new Map(await Promise.all(jobIds.map(async (id) => [id, await loadTalkingPoints(id)] as const)));

  return (
    <ReadingPage head={<Masthead title="Walkbooks" />}>
      <OutboxNotices userId={userId} stopIds={books.flatMap((b) => b.stops.map((s) => s.id))} />
      {books.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">No walkbooks right now</p>
          <p className="empty-state-body">When a campaign you work for hands you a walkbook, its stops show up here, in the order to walk them.</p>
        </div>
      ) : (
        <>
          {books.map((b) => {
            const progress = progressOf(b.stops.map((s) => s.result));
            return (
              <section key={b.id} id={`book-${b.id}`} className="section scroll-mt-20">
                <div className="space-y-2">
                  <div className="space-y-0.5">
                    <p className="eyebrow">
                      <Link href={`/jobs/${b.job.id}`} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline">
                        {b.job.title}
                      </Link>
                    </p>
                    <h2 className="section-title">{b.name}</h2>
                  </div>
                  <ProgressBar progress={progress} />
                  <WhatToSay brief={briefs.get(b.job.id) ?? null} />
                </div>
                <div className={hasMapPoints(b.stops) ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start" : "max-w-2xl"}>
                  {hasMapPoints(b.stops) && (
                    <div className="walk-host lg:sticky lg:top-4 lg:order-2">
                      <WorkerMap userId={userId} stops={b.stops} className="h-[52svh] min-h-64 lg:h-96" name={b.name} record={{ jobType: b.job.type, holding: b.holding, hasPoll: b.poll.length > 0 }} />
                      {/* The key is for the pins: in the list every stop says its outcome in words. */}
                      <OutcomeLegend className="mt-2" />
                    </div>
                  )}
                  <div className="lg:order-1">
                    <WalkbookStops stops={b.stops} record={{ userId, jobType: b.job.type, poll: b.poll, holding: b.holding }} />
                  </div>
                </div>
              </section>
            );
          })}
        </>
      )}
    </ReadingPage>
  );
}

/**
 * The campaign's pinned talking points, folded at the top of a book: its own words, a tap away at the door. The
 * full brief (facts, scripts, guides) is on the shift's page.
 */
function WhatToSay({ brief }: { brief: Awaited<ReturnType<typeof loadTalkingPoints>> }) {
  if (!brief || brief.points.length === 0) return null;
  return (
    <details className="group rounded-[var(--radius-inner)] border border-border bg-surface">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 font-semibold text-fg">
        What to say
        <span className="text-sm font-medium text-muted">{brief.points.length} from {brief.displayName}</span>
      </summary>
      <ol className="space-y-2 border-t border-border px-3 py-3">
        {brief.points.map((p) => (
          <li key={p.id}>
            <LinkedText text={p.body} className="text-[15px] leading-relaxed text-fg" />
          </li>
        ))}
      </ol>
    </details>
  );
}
