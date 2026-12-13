import Link from "next/link";
import type { VolunteerRecord } from "@/lib/scorecard";

const n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;

/**
 * The worker's volunteer work, shown apart from the paid work record
 * (VOLUNTEERS.md slice 5): totals of verified volunteer shifts only. Counts,
 * never a rate or a rank, and never blended into the paid scorecard.
 */
export function VolunteerRecordPanel({ record, seenBy }: { record: VolunteerRecord; /** Who else sees the totals (the worker's volunteer audience) in words; null = nobody. */ seenBy: string | null }) {
  const hours = Math.round(record.activeHours * 10) / 10;
  const tiles = [
    { label: record.verifiedShifts === 1 ? "Verified volunteer shift" : "Verified volunteer shifts", value: record.verifiedShifts },
    { label: hours === 1 ? "Active hour" : "Active hours", value: hours },
    { label: record.doorsAttempted === 1 ? "Door" : "Doors", value: record.doorsAttempted },
    { label: record.contacts === 1 ? "Contact" : "Contacts", value: record.contacts },
  ];
  return (
    <div className="space-y-4">
      {record.verifiedShifts === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">No verified volunteer shifts yet</p>
          <p className="empty-state-body">
            Volunteer shifts count here once checked in, checked out and approved by a supervisor
            {record.pendingReviewShifts > 0 && ` (${n(record.pendingReviewShifts, "shift")} waiting for review)`}.
          </p>
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3">
            {tiles.map((t) => (
              <li key={t.label} className="stat">
                <p className="text-3xl font-bold tracking-[-0.02em] text-fg tabular-nums">{t.value}</p>
                <p className="mt-1 text-sm font-medium text-muted">{t.label}</p>
              </li>
            ))}
          </ul>
          <p className="text-muted-sm">
            For {n(record.organizationsCount, "organization")}
            {record.dateLabel && `, ${record.dateLabel}`}
            {record.pendingReviewShifts > 0 && `; ${n(record.pendingReviewShifts, "shift")} waiting for review`}.
          </p>
          {record.campaigns.length > 0 && (
            <ul className="list-card" aria-label="Volunteer work by campaign">
              {record.campaigns.map((c) => (
                <li key={c.jobId} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                  <span className="font-medium text-fg">{c.title}</span>
                  <span className="text-muted-sm">
                    {n(c.verifiedShifts, "verified shift")} · {n(c.doors, "door")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="text-hint">
        Unpaid work, kept apart from your paid work record. It never changes your rates or show rate, and is never used
        to match or rank you.{" "}
        {seenBy === null
          ? "Only you see these totals. Each organization you volunteered for still sees the shifts it ran."
          : `Seen by: ${seenBy}, as totals only, never which campaigns or organizations.`}{" "}
        <Link href="/profile/sharing" className="link">Change</Link>
      </p>
    </div>
  );
}
