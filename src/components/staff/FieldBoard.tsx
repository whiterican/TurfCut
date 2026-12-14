import { StatusBadge } from "@/components/StatusBadge";
import Link from "next/link";
import { shiftStatusLabel, visibleArea } from "@/lib/field-day";
import { groupField, type FieldRow } from "@/lib/field-view";
import { LocalTime } from "@/components/LocalTime";
import { LiveGroupFigure } from "@/components/staff/FieldLive";
import { groupKey } from "@/lib/field-live";

/** Shifts grouped by job and staging point, each with its state, packets out and signatures. */
export function FieldBoard({ rows, empty, showArea = false }: { rows: FieldRow[]; empty: string; showArea?: boolean }) {
  const groups = groupField(rows);
  const now = new Date();
  if (groups.length === 0) return <p className="text-muted-sm">{empty}</p>;
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={`${g.jobId}-${g.staging ?? ""}`} className="section" aria-label={`${g.jobTitle}${g.staging ? `, ${g.staging}` : ""}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="section-title">
              {g.jobTitle}
              {g.volunteer && <span className="badge-neutral ml-2 align-middle">Volunteer</span>}
              <span className="text-muted-sm font-normal"> · {g.staging ?? "No staging point set"}</span>
            </h2>
            {/* The group's figures tick with the live summary when the page has one (P1.7); the counts the server rendered are the fallback. */}
            <p className="text-xs text-muted tabular-nums">
              <LiveGroupFigure group={groupKey(g)} of="checkedIn" fallback={g.checkedIn} /> of {g.rows.length} checked in · <LiveGroupFigure group={groupKey(g)} of="packetsOut" fallback={g.packetsOut} unit={["packet", "packets"]} /> out
              {g.packetsHeld > 0 ? <> · {g.packetsHeld} kept by workers</> : null} · <LiveGroupFigure group={groupKey(g)} of="signatures" fallback={g.signatures} /> signatures
            </p>
          </div>
          <ul className="list-card">
            {g.rows.map((r) => {
              const label = shiftStatusLabel(r.state, { endsAt: r.endsAt, now: new Date() });
              return (
                <li key={r.shiftId}>
                  <Link transitionTypes={["nav-forward"]} href={`/shifts/${r.shiftId}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition hover:bg-surface-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-fg">{r.worker}</span>
                      <span className="block text-xs text-muted">
                        <LocalTime iso={r.startsAt.toISOString()} mode="time" /> – <LocalTime iso={r.endsAt.toISOString()} mode="time" from={r.startsAt.toISOString()} />
                        {r.state.packetsOut.length > 0 && ` · ${r.state.packetsOut.length} out`}
                        {r.state.packetsHeld.length > 0 && ` · ${r.state.packetsHeld.length} kept`}
                        {/* The worker's shared area (F2, their choice), to field staff with full access only (like pins), while on shift:
                            when, here; where, on the shift's page. */}
                        {showArea && (() => {
                          const area = visibleArea(r.state, r.endsAt, now);
                          return area && <> · area shared <LocalTime iso={area.at.toISOString()} mode="time" /></>;
                        })()}
                      </span>
                    </span>
                    {/* The worker's signatures this shift, where a supervisor's eye goes first. It follows their +1 taps: the
                        live summary's version includes each shift's count, and a change refreshes the page (about 10 s). */}
                    {/* Last and a fixed width, so the counts stand in one column whatever the badge says. */}
                    <span className="ml-auto flex shrink-0 items-center gap-3">
                      <StatusBadge status={label} />
                      {/* In a group that collects signatures every row has the figure, 0 included, so the column holds. */}
                      {g.signatures > 0 && (
                        <span className="min-w-[5.5rem] text-right leading-tight">
                          <span className="block text-base font-semibold tabular-nums text-fg">{r.state.signatures}</span>
                          <span className="block text-xs text-muted">{r.state.signatures === 1 ? "signature" : "signatures"}</span>
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
