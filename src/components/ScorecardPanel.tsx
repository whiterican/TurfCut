import { Ring } from "@/components/Moments";
import { num, percent, plural } from "@/lib/format";
import type { CampaignHistory, Period } from "@/lib/scorecard";
import type { AverageKey, SharedMetric, SharedScorecard, SharedSegment } from "@/lib/shared-scorecard";
import { NotSharedChip } from "@/components/staff/NotSharedChip";
import { ChevronDown, CircleCheck } from "lucide-react";

const WORK_TYPE_LABELS = { PETITION: "Petition circulation", CANVASS: "Door-to-door canvass" } as const;
const WORK_TYPE_BADGE = { PETITION: "tag-butter", CANVASS: "tag-solid" } as const;
const PERIOD_LABELS: Record<Period, string> = { lifetime: "Lifetime", "12m": "Last 12 months", "90d": "Last 90 days" };

const AVERAGES: Array<{ key: AverageKey; label: string; pct?: boolean }> = [
  { key: "doorsPerActiveHour", label: "Doors per active hour" },
  { key: "doorsPerCompletedShift", label: "Doors per completed shift" },
  { key: "contactRate", label: "Contact rate", pct: true },
  { key: "signaturesPerActiveHour", label: "Signatures per active hour" },
  { key: "acceptanceRate", label: "Signature acceptance rate", pct: true },
];

function fmt(m: SharedMetric, pct?: boolean): string {
  if (m.value === null) return "No data yet";
  return pct ? percent(m.value) : num(m.value);
}

/** A rate fills its ring from what this phone last saw (P1.4): only rates, each with its own formula and evidence. */
function Metric({ label, m, pct, dot, ringKey }: { label: string; m: SharedMetric | null; pct?: boolean; dot?: string; ringKey?: string }) {
  if (!m) {
    return (
      <li className="stat">
        <p className="stat-label">
          {dot && <span aria-hidden className={`dot ${dot}`} />}
          {label}
        </p>
        <p className="mt-2"><NotSharedChip what={label.toLowerCase()} /></p>
      </li>
    );
  }
  return (
    <li className="stat">
      <p className="stat-label">
        {dot && <span aria-hidden className={`dot ${dot}`} />}
        {label}
      </p>
      {pct && ringKey && m.value !== null ? (
        <p className="mt-1 flex items-center gap-3">
          <Ring fill={m.value} seenKey={ringKey.startsWith("score:") ? ringKey : undefined} size={36} />
          <span className="stat-value mt-0">{fmt(m, pct)}</span>
        </p>
      ) : (
        <p className={m.value === null ? "mt-1 text-base font-medium text-subtle" : "stat-value"}>{fmt(m, pct)}</p>
      )}
      <p className="text-hint mt-2">{m.formula}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{m.evidence}</p>
    </li>
  );
}

function Segment({ seg, ringScope }: { seg: SharedSegment; ringScope?: string }) {
  const h = seg.history;
  const v = h?.verificationBreakdown;
  const totals: Array<[string, string]> = !h ? [] : [
    ["Doors attempted", num(h.doorsAttempted)],
    [
      "Signatures",
      `${num(h.signaturesSubmitted)} submitted · ${num(h.signaturesAccepted)} accepted` +
        (h.signaturesReviewed < h.signaturesSubmitted ? ` · ${num(h.signaturesSubmitted - h.signaturesReviewed)} awaiting review` : ""),
    ],
    ["Campaigns", String(h.campaignsCount)],
    ["Ballot initiatives", String(h.initiativesCount)],
    ["Verified active hours", num(h.activeHours, 1)],
  ];
  return (
    <div className="space-y-4">
      <h3 className="flex flex-wrap items-center gap-2">
        <span className={WORK_TYPE_BADGE[seg.workType]}>{WORK_TYPE_LABELS[seg.workType]}</span>
        {h && (
          <span className="text-muted-sm">
            {[h.statesWorked.join(", "), h.dateLabel]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </h3>
      {h ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {totals.map(([k, val]) => (
            <div key={k} className="kv">
              <dt>{k}</dt>
              <dd>{val}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted-sm flex flex-wrap items-center gap-2">Totals, hours, dates and states: <NotSharedChip what="hours and history" /></p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {AVERAGES.map(({ key, label, pct }) => (
          <Metric key={key} label={label} m={seg.averages[key]} pct={pct} ringKey={ringScope ? `score:${ringScope}:${seg.workType}:${key}` : "static"} />
        ))}
      </ul>
      {h && v && (
        <p className="text-hint">
          Verification: {plural(v.verifiedShifts, "verified shift")} counted; {v.pendingReviewShifts} awaiting review,{" "}
          {v.rejectedShifts} rejected and {v.incompleteShifts} incomplete not counted.
          {h.correctionsApplied > 0 && ` ${plural(h.correctionsApplied, "signed correction")} applied; original entries kept.`}
        </p>
      )}
    </div>
  );
}

/**
 * Totals and rates together (spec p.10), segmented by work type so unlike
 * work is never compared. Deliberately no overall score (CLAUDE.md #5).
 * Draws the shared view (C2.3): the worker's own Profile passes everything;
 * an organization sees "Not shared" wherever the worker withheld a group.
 */
/**
 * `ringScope` (the worker's own id, on their own profile only) lets rate rings
 * fill from what this phone last saw. Organization views and previews pass
 * none, so one worker's rings never start from another's.
 */
export function ScorecardPanel({ periods, history, ringScope, collapseMath = false }: { periods: Record<Period, SharedScorecard>; history?: CampaignHistory[]; ringScope?: string; /** The worker's own profile: the formulas and evidence wait behind one line, a tap away (rule 5: every number still explains itself). */ collapseMath?: boolean }) {
  const lifetime = periods.lifetime;
  const sharesHistory = lifetime.shared.history;
  const sumOf = (s: SharedScorecard, pick: (x: NonNullable<SharedSegment["history"]>) => number) =>
    s.segments.reduce((a, x) => a + (x.history ? pick(x.history) : 0), 0);
  const total = (pick: (x: NonNullable<SharedSegment["history"]>) => number) => sumOf(lifetime, pick);
  const petition = lifetime.segments.some((x) => x.workType === "PETITION");
  const show = lifetime.showRate;
  // Four headline totals (screen mockups) — each with its evidence; there is
  // no overall score. A withheld one says so.
  const tiles: Array<{ value: string | null; label: string; evidence: string }> = [
    { value: sharesHistory ? num(total((x) => x.shiftsCount)) : null, label: "Verified shifts", evidence: "Approved by a supervisor" },
    show
      ? { value: show.value === null ? "—" : percent(show.value), label: "Show rate", evidence: show.value === null ? "No scheduled shifts yet" : show.numerator === null ? "Counts not shared" : `${show.numerator} of ${show.denominator} scheduled shifts worked` }
      : { value: null, label: "Show rate", evidence: "" },
    petition
      ? { value: sharesHistory ? num(total((x) => x.signaturesAccepted)) : null, label: "Accepted signatures", evidence: sharesHistory ? `Of ${num(total((x) => x.signaturesReviewed))} reviewed` : "" }
      : { value: sharesHistory ? num(total((x) => x.doorsAttempted)) : null, label: "Doors attempted", evidence: "On verified shifts" },
    { value: sharesHistory ? num(total((x) => x.activeHours), 1) : null, label: "Verified hours", evidence: "Breaks excluded" },
  ];
  const strengths = [
    ...lifetime.segments.map((x) => ({ label: WORK_TYPE_LABELS[x.workType], tone: WORK_TYPE_BADGE[x.workType] })),
    ...[...new Set(lifetime.segments.flatMap((x) => x.history?.statesWorked ?? []))].map((st) => ({ label: `Worked in ${st}`, tone: "tag-butter" })),
  ];

  const math = (
    <>
      {!sharesHistory && lifetime.segments.some((x) => Object.values(x.averages).some(Boolean)) && (
        <p className="text-hint">Each shared rate shows its value and formula. The counts behind it, and dates and states, belong to hours and history, which aren&apos;t shared.</p>
      )}
      {lifetime.segments.length === 0 && !sharesHistory ? (
        // "No verified shifts yet" would tell the organization about hours and history.
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted">Verified work: <NotSharedChip what="hours and history" /></p>
      ) : lifetime.segments.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">No verified shifts yet</p>
          <p className="empty-state-body">
            Rates appear here once a shift is checked in, checked out and approved by a supervisor.
          </p>
        </div>
      ) : (
        lifetime.segments.map((seg) => <Segment key={seg.workType} seg={seg} ringScope={ringScope} />)
      )}

      <ul className="grid gap-3 sm:grid-cols-2">
        <Metric label="Show rate" m={lifetime.showRate} pct dot="bg-success" ringKey={ringScope ? `score:${ringScope}:show` : "static"} />
      </ul>

      {sharesHistory && (
      <div className="card space-y-3">
        <h3 className="font-medium text-fg">Recent activity</h3>
        {/* Focusable and named: on a phone the table scrolls sideways, and keyboard users must be able to scroll it too. */}
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" tabIndex={0} role="region" aria-label="Recent activity table">
        <table className="table min-w-[28rem]">
          <thead>
            <tr>
              <th>Period</th>
              <th>Verified shifts</th>
              <th>Active hours</th>
              <th>Doors</th>
              <th>Signatures accepted</th>
            </tr>
          </thead>
          <tbody>
            {(["90d", "12m", "lifetime"] as const).map((p) => (
              <tr key={p}>
                <td className="whitespace-nowrap">{PERIOD_LABELS[p]}</td>
                <td>{sumOf(periods[p], (x) => x.shiftsCount)}</td>
                <td>{Math.round(sumOf(periods[p], (x) => x.activeHours) * 100) / 100}</td>
                <td>{sumOf(periods[p], (x) => x.doorsAttempted)}</td>
                <td>{sumOf(periods[p], (x) => x.signaturesAccepted)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
      )}

      <p className="text-hint">
        Derived from recorded work events and supervisor reviews
        {lifetime.lastUpdated && `, last updated ${lifetime.lastUpdated.slice(0, 10)}`}. Paused time is excluded
        from active hours. No overall score is computed.
      </p>
    </>
  );

  return (
    <div className="space-y-8">
      <ul className="grid grid-cols-2 gap-3">
        {tiles.map((tile) => (
          <li key={tile.label} className="stat">
            {tile.value === null ? (
              <p className="py-1.5"><NotSharedChip what={tile.label.toLowerCase()} /></p>
            ) : (
              <p className="text-3xl font-bold tracking-[-0.02em] text-fg tabular-nums">{tile.value}</p>
            )}
            <p className="mt-1 text-sm font-medium text-muted">{tile.label}</p>
            {tile.value !== null && <p className="text-hint mt-1">{tile.evidence}</p>}
          </li>
        ))}
      </ul>
      {strengths.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-bold text-fg">Verified strengths</h3>
          <p className="flex flex-wrap gap-2">
            {strengths.map((x) => <span key={x.label} className={`${x.tone} px-2.5 py-1 text-sm`}>{x.label}</span>)}
          </p>
        </section>
      )}

      {history && (
        <section className="space-y-3">
          <h3 className="font-bold text-fg">Recent history</h3>
          {history.length === 0 ? (
            <p className="text-muted-sm">Campaigns appear here once a supervisor approves one of your shifts.</p>
          ) : (
            <ul className="divide-y divide-border">
              {history.map((h) => (
                <li key={h.jobId} className="flex items-center gap-3 py-3">
                  <CircleCheck aria-hidden className="size-5 shrink-0 text-fg" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-fg">{h.title}</span>
                    <span className="block text-sm text-muted">
                      {plural(h.verifiedShifts, "verified shift")}
                      {h.workType === "PETITION"
                        ? h.reviewed > 0 ? ` · ${percent(h.accepted / h.reviewed)} accepted` : ""
                        : ` · ${num(h.doors)} doors`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-hint">Only you see this list. Organizations you share hours and history with see totals.</p>
        </section>
      )}

      {collapseMath ? (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3">
            {/* Still a heading: it stays in the page's outline for a screen reader. */}
            <h3 className="font-bold text-fg">The math behind every number</h3>
            <ChevronDown aria-hidden className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-4 space-y-8">{math}</div>
        </details>
      ) : (
        <>
          <h3 className="font-bold text-fg">The math behind every number</h3>
          {math}
        </>
      )}
    </div>
  );
}
