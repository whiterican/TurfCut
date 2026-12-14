import Link from "next/link";
import { ROLE_LABELS } from "@/lib/access";
import { requireArea } from "@/lib/employer-session";
import { db } from "@/lib/db";
import { loadDesk } from "@/lib/desk-data";
import { Masthead } from "@/components/staff/Masthead";
import { WorkspacePage } from "@/components/layout/Page";
import { DataTable } from "@/components/staff/DataTable";
import { NeedsTable } from "@/components/staff/NeedsTable";
import { SummaryBar } from "@/components/staff/SummaryBar";
import { LocalTime } from "@/components/LocalTime";
import { StatusChip } from "@/components/StatusBadge";
import { roleName } from "@/lib/org-roles";
import { liveRows } from "@/lib/field-day-data";
import { summarizeField } from "@/lib/field-live";
import { FieldLiveProvider, LiveFigure, LiveRatio } from "@/components/staff/FieldLive";
import { CoverageMap } from "@/components/staff/CoverageMap";
import { EmptyState } from "@/components/EmptyState";
import { URGENCY, type FieldTally } from "@/lib/desk";

/** Each work count's words: the tile's label, and the read-only summary's. */
const TALLY_LABELS: Record<FieldTally, { tile: string; short: string }> = {
  signatures: { tile: "Signatures submitted", short: "Signatures" },
  doors: { tile: "Doors knocked", short: "Doors" },
  calls: { tile: "Calls made", short: "Calls" },
  polled: { tile: "Doors polled", short: "Doors polled" },
};

/** The "Needs you" kinds as the overview's side panel counts them, in urgency order. */
const NEED_LABELS: Record<keyof typeof URGENCY, string> = {
  late: "Late check-ins",
  noCheckout: "No check-out received",
  overdue: "Disputes overdue",
  review: "Shifts to review",
  dueToday: "Disputes due today",
  payApprove: "Pay lines to approve",
  applications: "Applications waiting",
  dispute: "Open disputes",
  short: "Jobs short of workers",
  setup: "Before your first job",
  paused: "Publishing paused",
};

/**
 * Today in the field (#111, screen 10): source-backed tiles scoped to today. Two
 * for every organization (shifts under way, checked in), then one per kind of
 * work it does: signatures for petitions, doors for canvassing, calls for phone
 * banking, doors polled for a poll (lib/desk fieldTallies). Then the field activity map
 * (assigned turf only, never a person's position) beside what needs the
 * organization. Every figure ticks while the page is open (P1.7); each is a
 * real count of today's shifts, so a zero is a zero. Doors polled is the one
 * exception: counted from the poll answers when the page loads, not live.
 */
function FieldToday({ ops, work, now, needs }: { ops: NonNullable<Awaited<ReturnType<typeof loadDesk>>["today"]>; work: NonNullable<Awaited<ReturnType<typeof loadDesk>>["work"]>; now: Date; needs: Array<{ rank: number; count?: number }> }) {
  const live = summarizeField(liveRows(ops.rows), now);
  const t = live.today;
  const quiet = ops.scheduled === 0 && ops.upcoming === 0;
  // Each kind's real count: an aggregated row (12 pay lines, 4 applications) counts for what it stands for.
  const counts = (Object.keys(URGENCY) as Array<keyof typeof URGENCY>).map((k) => ({ k, n: needs.filter((x) => x.rank === URGENCY[k]).reduce((sum, x) => sum + (x.count ?? 1), 0) })).filter((x) => x.n > 0);
  return (
    <FieldLiveProvider initial={live}>
      <section className="section" aria-labelledby="today-heading">
        <h2 id="today-heading" className="sr-only">Today</h2>
        <div className="stat-tiles">
          <div className="stat-tile">
            <p className="stat-tile-figure"><LiveFigure of="due" fallback={t.due} /></p>
            <p className="stat-tile-label">Shifts under way</p>
            <p className="stat-tile-note">{quiet ? "Nothing under way" : <><LiveFigure of="upcoming" fallback={t.upcoming} /> starting in the next 24h</>}</p>
          </div>
          <div className="stat-tile">
            <p className="stat-tile-figure"><LiveRatio of="dueCheckedIn" over="due" fallback={[t.dueCheckedIn, t.due]} /></p>
            <p className="stat-tile-label">Checked in</p>
            <p className="stat-tile-note">Of the shifts due now</p>
          </div>
          {work.tallies.map((k) => (
            <div key={k} className="stat-tile">
              {/* Doors polled is counted on the server when the page loads; the rest tick live. */}
              <p className="stat-tile-figure">{k === "polled" ? work.polled : <LiveFigure of={k} fallback={t[k]} />}</p>
              <p className="stat-tile-label">{TALLY_LABELS[k].tile}</p>
              <p className="stat-tile-note">{k === "polled" ? "Today, from the walkbooks: a poll answered at the door" : "Today, as workers report them"}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="section" aria-labelledby="field-activity">
        <h2 id="field-activity" className="section-title">Field activity</h2>
        <div className="overview-grid">
          {live.zones.length > 0 ? (
            <CoverageMap initial={live.zones} className="overview-map" />
          ) : (
            // The shared empty state, compact (#198). It takes the map's slot beside the need tiles, so it takes their corners too.
            <EmptyState
              art="turf"
              title="No assigned turf to show."
              className="self-start rounded-[var(--radius-card)]"
              actions={<Link href="/field" className="btn-secondary">Open Field</Link>}
            >
              Turf appears here as workers check in. Never anyone&apos;s position.
            </EmptyState>
          )}
          {/* With no map key and only the counts in it, it holds nothing on a narrow screen: no empty landmark there. */}
          <aside className={`space-y-4 ${live.zones.length === 0 && counts.length > 0 ? "max-xl:hidden" : ""}`} aria-label={live.zones.length > 0 ? "Field activity key and what needs you" : "What needs you"}>
            {/* The key explains the map, so it shows only with one. */}
            {live.zones.length > 0 && (
              <ul className="space-y-1.5 text-sm text-muted" aria-label="Map key">
                <li className="flex items-center gap-2"><span className="legend-dot legend-turf" aria-hidden /> Assigned turf</li>
                <li className="flex items-center gap-2"><span className="legend-dot legend-on" aria-hidden /> Workers checked in (turf only, no positions)</li>
              </ul>
            )}
            {counts.length > 0 ? (
              // Beside the map where the grid has two columns (xl). Narrower, the list itself is the next thing down, so the counts would say it twice.
              <ul className="hidden space-y-2 xl:block" aria-label="Needs you, by kind">
                {counts.map(({ k, n }) => (
                  <li key={k}>
                    <a href="#needs-you" className="need-tile">
                      <span className="need-tile-count">{n}</span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-fg">{NEED_LABELS[k]}</span>
                        <span className="block text-xs text-muted">In the list below</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-sm">Nothing needs you right now.</p>
            )}
          </aside>
        </div>
      </section>
    </FieldLiveProvider>
  );
}

/** Each organization role's home (C1.3): what needs them, today, and the week ahead. */
export default async function DeskPage() {
  const session = await requireArea("desk");
  const now = new Date();
  const [org, desk] = await Promise.all([
    db().organization.findUnique({ where: { id: session.orgId }, select: { name: true } }),
    loadDesk({ profileId: session.userId, orgId: session.orgId, role: session.role, grants: session.grants }, now),
  ]);
  const { parts } = desk;

  return (
    <WorkspacePage head={<Masthead title="Overview" meta={`${org?.name ?? "Your organization"} · ${roleName(session, ROLE_LABELS)}`}><p className="period-label">Today</p></Masthead>}>

      {parts.today && desk.today && desk.work && <FieldToday ops={desk.today} work={desk.work} now={now} needs={desk.needs} />}

      {/* A count only: names stay with the roles that run the field (the loader never reads them here). */}
      {!!desk.noCheckoutCount && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
          <StatusChip state="overdue" label="No check-out received" />
          {desk.noCheckoutCount === 1 ? "1 shift ended" : `${desk.noCheckoutCount} shifts ended`} without a check-out reaching Turfcut. Whoever runs your field days follows these up.
        </p>
      )}

      {/* Read-only roles see it only when it has rows: a setup step they can act on (a compliance member's classification review), or the organization's approval state. */}
      {(!parts.readOnly || desk.needs.length > 0) && (
        <section className="section" aria-labelledby="needs-you">
          <div className="section-head">
            <h2 id="needs-you" className="section-title">Needs you</h2>
            <p className="text-xs text-subtle">
              {desk.needs.length} {desk.needs.length === 1 ? "item" : "items"} · as of <LocalTime iso={now.toISOString()} mode="time" />
            </p>
          </div>
          {desk.needs.length === 0 ? (
            <p className="text-muted-sm">
              Nothing right now.{" "}
              {[parts.field && "Late check-ins, missing check-outs and shifts to review", parts.hiring && "applications and open seats", parts.pay && "pay to approve and disputes"].filter(Boolean).join(", ")} show up here.
            </p>
          ) : (
            <NeedsTable items={desk.needs} />
          )}
        </section>
      )}

      {parts.week && desk.week && (
        <section className="section" aria-labelledby="week-ahead">
          <h2 id="week-ahead" className="section-title">The week ahead</h2>
          <p className="text-muted-sm">Different workers with a shift in the next 7 days, against each published job&apos;s headcount.</p>
          <DataTable
            caption="Scheduled workers against headcount, next 7 days"
            empty="No published jobs."
            initialSort={null}
            columns={[
              { key: "job", label: "Job", sortable: true },
              { key: "scheduled", label: "Scheduled", numeric: true, sortable: true },
              { key: "gap", label: "Unfilled", numeric: true, sortable: true },
            ]}
            rows={desk.week.map((r) => ({
              id: r.jobId,
              cells: {
                job: { text: r.title, href: `/jobs/${r.jobId}` },
                // "1 of 10": three columns fit a phone without sideways scrolling.
                // The bar builds on load (P1.7): the share of seats with someone scheduled; full when the job sets no number.
                scheduled: { text: r.headcount === null ? String(r.scheduled) : `${r.scheduled} of ${r.headcount}`, sort: r.scheduled, bar: r.headcount === null ? (r.scheduled > 0 ? 1 : 0) : Math.min(1, r.scheduled / r.headcount) },
                gap: { text: r.gap === null ? "—" : String(r.gap), sort: r.gap },
              },
            }))}
          />
        </section>
      )}

      {parts.readOnly && (
        <>
          {desk.today && (
            <SummaryBar
              label="Today's field totals"
              items={[
                { label: "Shifts under way", value: desk.today.scheduled },
                { label: "Checked in", value: desk.today.checkedIn },
                ...(desk.work?.tallies ?? []).map((k) => ({ label: TALLY_LABELS[k].short, value: k === "polled" ? desk.work!.polled : desk.today![k] })),
              ]}
            />
          )}
          <section className="section" aria-labelledby="live-jobs">
            <h2 id="live-jobs" className="section-title">Live jobs</h2>
            {desk.live && desk.live.length > 0 ? (
              <ul className="list-card">
                {desk.live.map((j) => (
                  <li key={j.id}>
                    <Link href={`/jobs/${j.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition hover:bg-surface-2">
                      <span className="text-sm font-semibold text-fg">{j.title}</span>
                      {j.startsAt && <span className="text-xs text-muted"><LocalTime iso={j.startsAt.toISOString()} mode="date" /></span>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-sm">No published jobs right now.</p>
            )}
          </section>
        </>
      )}
    </WorkspacePage>
  );
}
