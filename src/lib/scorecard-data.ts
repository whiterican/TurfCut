import { db } from "@/lib/db";
import {
  campaignHistory,
  computeScorecard,
  PERIODS,
  type Period,
  type Scorecard,
  type ScorecardOptions,
  type ScorecardShift,
  type WorkType,
  volunteerRecord,
  type VolunteerRecord,
} from "@/lib/scorecard";

const SCORECARD_WORK_TYPES: WorkType[] = ["PETITION", "CANVASS"];

/**
 * Loads every shift the worker was engaged on — with its work events,
 * validations, job type and jurisdiction state — as scorecard input. Reads
 * work_events and validations only, never ProfileMetric, so the numbers
 * can't drift from the ledger or be hand-edited.
 *
 * Petition and canvass shifts only. Phone banking has no scorecard measures
 * yet (calls and conversations land with its record slice), so a phone shift
 * is left out rather than counted as a canvass shift with no doors.
 *
 * Paid work by default. Volunteer work (`pay: "volunteer"`) is its own record
 * and never enters the scorecard, its rates or its show rate, so every screen
 * that reads the scorecard (Matches, Applicants, hiring snapshots, shared
 * views) sees paid work only.
 */
export async function loadScorecardShifts(workerId: string, pay: "paid" | "volunteer" = "paid"): Promise<ScorecardShift[]> {
  const compensationMethod = pay === "volunteer" ? ("VOLUNTEER" as const) : { not: "VOLUNTEER" as const };
  const shifts = await db().shift.findMany({
    where: { engagement: { workerId, job: { type: { in: SCORECARD_WORK_TYPES }, compensationMethod } } },
    select: {
      id: true,
      status: true,
      startsAt: true,
      endsAt: true,
      createdAt: true,
      engagement: {
        select: {
          id: true,
          status: true,
          job: {
            select: {
              id: true,
              orgId: true,
              title: true,
              type: true,
              measureIds: true,
              cancellationNoticeHours: true,
              jurisdiction: { select: { state: true } },
            },
          },
        },
      },
      events: {
        select: { id: true, type: true, payload: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      },
      validations: { select: { workEventId: true, status: true, createdAt: true } },
    },
  });
  return shifts.map((s) => ({
    id: s.id,
    engagementId: s.engagement.id,
    engagementStatus: s.engagement.status,
    workType: s.engagement.job.type as WorkType, // narrowed by the where above
    state: s.engagement.job.jurisdiction.state,
    status: s.status,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    scheduledAt: s.createdAt,
    events: s.events,
    validations: s.validations,
    cancellationNoticeHours: s.engagement.job.cancellationNoticeHours,
    measureIds: s.engagement.job.measureIds,
    jobId: s.engagement.job.id,
    jobTitle: s.engagement.job.title,
    orgId: s.engagement.job.orgId,
  }));
}

/** The worker's volunteer work, apart from the paid scorecard (VOLUNTEERS.md slice 5). Seen by the worker. */
export async function loadVolunteerRecord(workerId: string, now = new Date()): Promise<VolunteerRecord | null> {
  return volunteerRecord(await loadScorecardShifts(workerId, "volunteer"), now);
}

/** Verified work per campaign, newest first (profile "Recent history"). */
export async function loadCampaignHistory(workerId: string, limit = 5) {
  return campaignHistory(await loadScorecardShifts(workerId), limit);
}

export async function loadScorecard(workerId: string, opts: ScorecardOptions = {}): Promise<Scorecard> {
  return computeScorecard(await loadScorecardShifts(workerId), opts);
}

/** Lifetime, last 12 months and last 90 days — the profile's side-by-side view. */
export async function loadScorecardPeriods(workerId: string): Promise<Record<Period, Scorecard>> {
  const shifts = await loadScorecardShifts(workerId);
  const now = new Date();
  return Object.fromEntries(
    PERIODS.map((period) => [period, computeScorecard(shifts, { now, period })])
  ) as Record<Period, Scorecard>;
}

/** Parses ?period=&workType=&state= from the scorecard endpoint. */
export function parseScorecardQuery(
  q: URLSearchParams
): { ok: true; opts: ScorecardOptions } | { ok: false; error: string } {
  const period = q.get("period") ?? "lifetime";
  if (!PERIODS.includes(period as Period)) {
    return { ok: false, error: `period must be one of ${PERIODS.join(", ")}` };
  }
  const workType = q.get("workType");
  if (workType !== null && workType !== "PETITION" && workType !== "CANVASS") {
    return { ok: false, error: "workType must be PETITION or CANVASS" };
  }
  const state = q.get("state");
  if (state !== null && !/^[A-Z]{2}$/.test(state)) {
    return { ok: false, error: "state must be a two-letter code, e.g. CO" };
  }
  return {
    ok: true,
    opts: { period: period as Period, workType: workType as WorkType | null, state },
  };
}
