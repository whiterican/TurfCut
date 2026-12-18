import { LocalTime } from "@/components/LocalTime";
import { LiveZoneBar, LiveZoneFigure } from "@/components/staff/FieldLive";
import { AssignThisTurfButton } from "@/components/staff/TurfPick";
import type { TurfCard } from "@/lib/field-turf";

/**
 * The Field map's turf cards (#111, screen 11): one per turf drawn on a shift
 * in the window, with the one progress the data holds, shifts on the ground
 * now out of the shifts given the turf. The concept's stop counts and
 * percentage complete need a stop inventory (#110) and are not drawn.
 */
export function TurfCards({ cards, now }: { cards: TurfCard[]; now: Date }) {
  if (cards.length === 0) {
    return (
      <div className="turf-card">
        <p className="font-semibold text-fg">No turf in this window.</p>
        <p className="mt-1 text-sm text-subtle">Draw turf on a shift and it appears here, filling as its workers check in.</p>
      </div>
    );
  }
  return (
    <ul className="rise-list space-y-3">
      {cards.map((c) => (
        <li key={c.id} className="turf-card">
          <div className="min-w-0">
            <p className="turf-card-name">{c.name}</p>
            <p className="truncate text-sm text-subtle">
              {c.jobTitle}
              {c.jobs > 1 && ` and ${c.jobs - 1} more ${c.jobs === 2 ? "job" : "jobs"}`}
            </p>
          </div>
          {/* The one quantity the data holds, always named (#113 review, P3): shifts checked in now, never stops or completion. */}
          <p className="turf-card-figure">
            <LiveZoneFigure id={c.id} of="onGround" fallback={c.onGround} /> of <LiveZoneFigure id={c.id} of="total" fallback={c.total} unit={["shift", "shifts"]} unitClassName="font-normal text-muted" />
            <span className="font-normal text-muted"> checked in now</span>
          </p>
          <LiveZoneBar id={c.id} name={c.name} fallback={[c.onGround, c.total]} />
          <p className="text-xs text-subtle">
            {c.startsAt > now ? "Starts" : c.endsAt < now ? "Ended" : "Running"} <LocalTime iso={c.startsAt.toISOString()} mode="short" /> – <LocalTime iso={c.endsAt.toISOString()} mode="time" from={c.startsAt.toISOString()} />
            {c.signatures > 0 && ` · ${c.signatures} signatures`}
            {c.doors > 0 && ` · ${c.doors} doors`}
          </p>
          {/* Only for people who may assign turf (it renders nothing otherwise): the Assign panel opens starting from this turf. */}
          <AssignThisTurfButton id={c.id} name={c.name} turf={c.turf} />
        </li>
      ))}
    </ul>
  );
}
