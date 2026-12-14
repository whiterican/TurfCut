import Link from "next/link";
import { ChevronDown, MessageSquareText } from "lucide-react";
import { requireWorker } from "@/lib/worker-session";
import { loadWorkerWalkbooks } from "@/lib/walkbooks-worker-data";
import { FieldPage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { OutcomeLegend } from "@/components/stops/Outcomes";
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
    <FieldPage gap={4} head={<Masthead title="Walkbooks" />}>
      <OutboxNotices userId={userId} stopIds={books.flatMap((b) => b.stops.map((s) => s.id))} />
      {books.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">No walkbooks right now</p>
          <p className="empty-state-body">Your assigned walkbooks will appear here with the stops in walking order.</p>
        </div>
      ) : (
        <>
          {books.map((b) => {
            const mapped = hasMapPoints(b.stops);
            return (
              <section key={b.id} id={`book-${b.id}`} className="scroll-mt-20 space-y-3">
                <div className="space-y-2">
                  <div className="space-y-0.5">
                    <p className="eyebrow">
                      <Link href={`/jobs/${b.job.id}`} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline">
                        {b.job.title}
                      </Link>
                    </p>
                    <h2 className="section-title text-xl [overflow-wrap:anywhere]">{b.name}</h2>
                  </div>
                  <WhatToSay brief={briefs.get(b.job.id) ?? null} />
                </div>
                <WalkbookStops
                  stops={b.stops}
                  record={{ userId, jobType: b.job.type, poll: b.poll, holding: b.holding }}
                  map={mapped ? (
                    <>
                      <WorkerMap userId={userId} stops={b.stops} className="h-[36svh] min-h-64 lg:h-96" name={b.name} record={{ jobType: b.job.type, holding: b.holding, hasPoll: b.poll.length > 0 }} />
                      {/* The key is for the pins: in the list every stop says its outcome in words. */}
                      <OutcomeLegend className="mt-2" />
                    </>
                  ) : null}
                />
              </section>
            );
          })}
        </>
      )}
    </FieldPage>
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
        <span className="flex items-center gap-2">
          <MessageSquareText aria-hidden className="size-4 shrink-0" />
          What to say
        </span>
        <span className="min-w-0 text-right text-sm font-medium text-muted [overflow-wrap:anywhere]">{brief.points.length} from {brief.displayName}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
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
