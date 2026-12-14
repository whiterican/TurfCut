import { TurfMap, type MapPin } from "@/components/TurfMap";
import { DirectionsLink, StopFace, stopColor, stopInk, streetOf, type StopView } from "@/components/stops/StopLine";
import { WorkerStops } from "@/components/stops/WorkerStops";
import { OUTCOMES, outcomeLook } from "@/lib/stop-outcomes";
import type { JobType } from "@/lib/jobs";
import type { PollQuestionView } from "@/lib/poll";

export type { StopView };

/**
 * A walkbook's numbered stops, in walking order, each in its outcome's colour.
 * With `record`, each stop opens a panel to record what happened (the worker
 * holding the book); without it, the list is read-only (staff). The map is a
 * separate piece (WalkbookMap) so a page can lay them side by side on a wide
 * screen.
 */
export function WalkbookStops({ stops, record, map }: { stops: StopView[]; map?: React.ReactNode; record?: { userId: string; jobType: JobType; poll?: PollQuestionView[]; /** This hand-over of the book to the worker (its id): sent with each door. */ holding?: string } }) {
  // The worker's own list records, with or without signal (a client component: it keeps unsent doors on the phone).
  if (record) return <WorkerStops map={map} userId={record.userId} stops={stops} jobType={record.jobType} poll={record.poll} holding={record.holding} />;
  return (
    <ol className="list-card walk-sheet divide-y divide-border">
      {stops.map((s) => (
        <li key={s.id} className="relative">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stopColor(s) }} />
          <div className="flex min-h-16 items-center gap-3 py-2 pl-4 pr-2">
            <StopFace stop={s} />
            <DirectionsLink stop={s} />
          </div>
          {/* On paper only: a door still to do gets a box per outcome and a line to write on. */}
          {!s.result.outcome && <PaperTally />}
        </li>
      ))}
    </ol>
  );
}

/** Whether any stop has a point from its file, so a page knows whether to lay a map beside the list. */
export const hasMapPoints = (stops: StopView[]) => stops.some((s) => s.lat !== null && s.lng !== null);

/** The stops whose file gave a point, on a map, each pin in its stop's colour. Renders nothing when none have one. */
export function WalkbookMap({ stops, className = "h-64", openOnTap = false, nextId = null, numbered = true }: { stops: StopView[]; className?: string; /** Each dot carries its stop's number. Off where the stops come from several walkbooks, whose numbers repeat. */ numbered?: boolean; /** The worker's own book: tapping a pin opens that stop's panel in the list. */ openOnTap?: boolean; /** The door to knock next (components/stops/WorkerMap): the map opens close on it, rings its dot and follows it. Not on the map: no ring, and the map shows every door. */ nextId?: string | null }) {
  const placed = stops.filter((s) => s.lat !== null && s.lng !== null);
  const next = nextId ? placed.find((s) => s.id === nextId) : undefined;
  const pins: MapPin[] = placed.map((s) => ({ id: s.id, lat: s.lat!, lng: s.lng!, color: stopColor(s), ...(numbered ? { mark: String(s.stopNumber), markInk: stopInk(s) } : {}), label: `${s.stopNumber}. ${streetOf(s)}${s.result.outcome ? ` · ${outcomeLook(s.result.outcome).label}` : ""}`, ...(openOnTap ? { opens: true } : {}), ...(s.id === next?.id ? { next: true } : {}) }));
  if (!pins.length) return null;
  return (
    <div className="no-print space-y-2">
      <TurfMap pins={pins} locate={openOnTap} focus={next ? { lat: next.lat!, lng: next.lng! } : null} className={`${className} w-full overflow-hidden rounded-[var(--radius-card)]`} label="Map of these stops (every stop is also in the list)" />
      {pins.length < stops.length && <p className="text-hint">{pins.length} of {stops.length} stops are on the map. Every stop is in the list.</p>}
    </div>
  );
}

/**
 * The printed walk sheet's row for a door not yet recorded: one box to tick per outcome and a ruled line for a
 * count or a note. Hidden on a screen, where the stop's own panel does this.
 */
function PaperTally() {
  return (
    <div aria-hidden className="hidden flex-wrap items-center gap-x-4 gap-y-1 pb-2 pl-[4.25rem] pr-2 text-xs text-black print:flex">
      {OUTCOMES.map((o) => (
        <span key={o.kind} className="inline-flex items-center gap-1">
          <span className="inline-block size-3 border border-black" />
          {o.label}
        </span>
      ))}
      <span className="h-4 min-w-24 flex-1 border-b border-black" />
    </div>
  );
}
