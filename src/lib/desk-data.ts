import { db } from "@/lib/db";
import type { StatusState } from "@/lib/status";
import type { Role } from "@/lib/auth";
import type { Grants } from "@/lib/access";
import { ACCEPTED_STATUSES } from "@/lib/engagements";
import { loadOps } from "@/lib/field-day-data";
import { loadOrgPay } from "@/lib/pay-data";
import { disputeCounts, noteOverdueDisputes } from "@/lib/dispute-thread-data";
import { hiringOpenWhere, hiringPausedReasons, openJobsEndAfter } from "@/lib/jobs";
import { money } from "@/lib/pay";
import { doorsPolledSince, jobsWithPolls } from "@/lib/poll-data";
import { URGENCY, applicationsByJob, fieldTallies, type FieldTally, byUrgency, deskParts, noCheckoutVisibility, seatsWhenLabel, setupRank, setupSteps, shortOfHeadcount, weekAhead, type DeskParts, type WeekRow } from "@/lib/desk";

/** One row in "Needs you": what, what it's about, since when, and the next step with where to take it. */
/** A shift row's job line: a volunteer job says so (VOLUNTEERS.md: unpaid work is always labelled). */
const jobSub = (job: { title: string; compensationMethod: string }) => (job.compensationMethod === "VOLUNTEER" ? `${job.title} · Volunteer` : job.title);

export interface DeskItem {
  key: string;
  title: string;
  sub: string;
  tag: string;
  /** The row's status chip (redesign §4.1.3): glyph and colour follow the state, the tag gives the words. */
  state: StatusState;
  href: string;
  /** The next step, as the link's words ("Open shift"). */
  action: string;
  /** The time the item rests on, from the record itself (never estimated). */
  when?: { label: string; at: Date };
  /** Urgency, lower first (lib/desk URGENCY). */
  rank: number;
  /** How many things an aggregated row stands for (12 pay lines, 4 applications); absent means one. */
  count?: number;
}

export interface Desk {
  parts: DeskParts;
  needs: DeskItem[];
  today: Awaited<ReturnType<typeof loadOps>> | null;
  /** With `today`: which work counts to show (the kinds of work the organization does), and today's doors polled. */
  work: { tallies: FieldTally[]; polled: number } | null;
  week: WeekRow[] | null;
  /** Roles that see a count, not names: how many shifts have no check-out received after their end; null when not shown. */
  noCheckoutCount: number | null;
  /** Read-only roles: live jobs and today's totals (no names). */
  live: Array<{ id: string; title: string; startsAt: Date | null; endsAt: Date | null }> | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Everything a role's Desk shows, from data that exists today (C1.3). */
export async function loadDesk(actor: { profileId: string; orgId: string; role: Role; grants?: Grants | null }, now = new Date()): Promise<Desk> {
  const parts = deskParts(actor);
  const orgId = actor.orgId;
  const needsOps = parts.today || parts.field || parts.readOnly;
  const needsJobs = parts.hiring || parts.week || parts.readOnly;
  // Live = published and not past its end (the same rule as the worker feed);
  // ended jobs stay PUBLISHED until someone closes them, so filter here.
  const live = { status: "PUBLISHED" as const, OR: [{ endsAt: null }, { endsAt: { gt: openJobsEndAfter(now) } }] };
  const weekEnd = new Date(now.getTime() + 7 * 86_400_000);
  // Checked in, past the end, no check-out on the server (P0 state truth).
  const noCheckout = noCheckoutVisibility(actor);
  const stillIn = { status: "ACTIVE" as const, checkInAt: { not: null }, checkOutAt: null, endsAt: { lt: now }, engagement: { job: { orgId } } };

  const [ops, jobs, apps, upcoming, pay, disputes, stillInRows, stillInCount, gate, jobTotal] = await Promise.all([
    needsOps ? loadOps(orgId, now) : null,
    needsJobs
      ? db().job.findMany({
          where: { orgId, ...live },
          select: {
            id: true, title: true, headcount: true, startsAt: true, endsAt: true, _count: { select: { engagements: { where: { status: { in: ACCEPTED_STATUSES } } } } },
            // Only to work out whether hiring is paused (the seats item below); neither is returned.
            org: { select: { approved: true } },
            jurisdiction: { select: { state: true, locality: true, version: true, approved: true, isCurrent: true, effectiveFrom: true, approvalExpiresAt: true, rules: true } },
          },
          orderBy: { startsAt: "asc" },
        })
      : null,
    parts.hiring
      ? // Only jobs that can still accept: the job page refuses on paused (hiringOpenWhere, as the feed), closed or ended ones.
        db().engagement.findMany({ where: { status: "APPLIED", job: { orgId, ...live, AND: [hiringOpenWhere(now)] } }, select: { jobId: true, createdAt: true, job: { select: { title: true, compensationMethod: true } } } })
      : null,
    parts.week
      ? db().shift.findMany({
          where: { status: { not: "CANCELLED" }, endsAt: { gt: now }, startsAt: { lt: weekEnd }, engagement: { job: { orgId } } },
          select: { startsAt: true, endsAt: true, engagement: { select: { jobId: true, workerId: true } } },
        })
      : null,
    parts.pay ? loadOrgPay(actor) : null,
    parts.pay ? noteOverdueDisputes(orgId, now).catch(() => 0).then(() => disputeCounts(orgId, now)) : null,
    noCheckout === "names"
      ? db().shift.findMany({
          where: stillIn,
          select: { id: true, endsAt: true, engagement: { select: { worker: { select: { displayName: true } }, job: { select: { title: true, compensationMethod: true } } } } },
          // Oldest first, like every other kind in Needs you: the stalest is the most overdue.
          orderBy: [{ endsAt: "asc" }, { id: "asc" }],
          take: 50,
        })
      : null,
    noCheckout === "count" ? db().shift.count({ where: stillIn }) : null,
    db().organization.findUnique({ where: { id: orgId }, select: { approved: true, approvedAt: true, contractorTermsSignedAt: true, classificationReviewedAt: true } }),
    db().job.count({ where: { orgId } }),
  ]);

  // A closed job still has its hires' shifts (C3.5): the week ahead shows those jobs too.
  const known = new Set((jobs ?? []).map((j) => j.id));
  const missing = [...new Set((upcoming ?? []).map((s) => s.engagement.jobId))].filter((id) => !known.has(id));
  const closedWithShifts = parts.week && missing.length
    ? await db().job.findMany({
        where: { id: { in: missing }, orgId },
        select: { id: true, title: true, headcount: true, startsAt: true, endsAt: true, _count: { select: { engagements: { where: { status: { in: ACCEPTED_STATUSES } } } } } },
      })
    : [];

  const needs: DeskItem[] = [];
  if (parts.field && ops) {
    for (const r of ops.late) needs.push({ key: `late-${r.shift.id}`, title: `${r.shift.engagement.worker.displayName} hasn't checked in`, sub: jobSub(r.shift.engagement.job), tag: "Late", state: "overdue", href: `/shifts/${r.shift.id}`, action: "Open shift", when: { label: "Due", at: r.shift.startsAt }, rank: URGENCY.late });
    for (const s of stillInRows ?? []) needs.push({ key: `nocheckout-${s.id}`, title: `No check-out from ${s.engagement.worker.displayName}`, sub: jobSub(s.engagement.job), tag: "No check-out", state: "overdue", href: `/shifts/${s.id}`, action: "Open shift", when: { label: "Was due to end", at: s.endsAt }, rank: URGENCY.noCheckout });
    for (const r of ops.awaitingReview) needs.push({ key: `review-${r.shift.id}`, title: `Review ${r.shift.engagement.worker.displayName}'s shift`, sub: jobSub(r.shift.engagement.job), tag: "Review", state: "pending", href: `/shifts/${r.shift.id}`, action: "Review shift", when: r.state.checkedOutAt ? { label: "Checked out", at: r.state.checkedOutAt } : undefined, rank: URGENCY.review });
  }
  if (parts.hiring && apps && jobs) {
    for (const g of applicationsByJob(apps.map((a) => ({ jobId: a.jobId, title: jobSub(a.job), appliedAt: a.createdAt })))) {
      needs.push({ key: `apps-${g.jobId}`, title: `${plural(g.count, "application")} waiting`, sub: g.title, tag: "Applied", state: "pending", href: `/hiring/${g.jobId}/applicants`, action: "See applicants", when: { label: "Oldest", at: g.oldest }, rank: URGENCY.applications, count: g.count });
    }
    // A paused job can't take anyone, so its open seats aren't something to act on; its hires and shifts stay on the Desk.
    const hiring = jobs.filter((j) => !hiringPausedReasons(j.org, j.jurisdiction, now).length);
    for (const j of shortOfHeadcount(hiring.map((j) => ({ id: j.id, title: j.title, headcount: j.headcount, hired: j._count.engagements, startsAt: j.startsAt })))) {
      needs.push({ key: `short-${j.id}`, title: `${j.short} of ${j.headcount} ${j.headcount === 1 ? "seat" : "seats"} open`, sub: j.title, tag: "Short", state: "pending", href: `/jobs/${j.id}`, action: "Open job", when: j.startsAt ? { label: seatsWhenLabel(j.startsAt, now), at: j.startsAt } : undefined, rank: URGENCY.short });
    }
  }
  if (parts.pay && pay && disputes !== null) {
    if (pay.awaiting.length) {
      const cents = pay.awaiting.reduce((n, l) => n + l.line.amountCents, 0);
      const oldest = pay.awaiting.reduce((d, l) => (l.line.createdAt < d ? l.line.createdAt : d), pay.awaiting[0].line.createdAt);
      needs.push({ key: "pay-approve", title: `${plural(pay.awaiting.length, "pay line")} to approve`, sub: `${money(cents)} in total`, tag: "Approve", state: "pending", href: "/pay?tab=approve", action: "Approve pay", when: { label: "Oldest", at: oldest }, rank: URGENCY.payApprove, count: pay.awaiting.length });
    }
    if (disputes.overdue) needs.push({ key: "pay-disputes-overdue", title: `${plural(disputes.overdue, "dispute")} overdue`, sub: "A reply or a resolution is past its deadline", tag: "Overdue", state: "overdue", href: "/pay?tab=disputes", action: "Open disputes", rank: URGENCY.overdue, count: disputes.overdue });
    if (disputes.dueToday) needs.push({ key: "pay-disputes-today", title: `${plural(disputes.dueToday, "dispute")} due today`, sub: "Reply or resolve before the day ends", tag: "Due", state: "disputed", href: "/pay?tab=disputes", action: "Open disputes", rank: URGENCY.dueToday, count: disputes.dueToday });
    const rest = disputes.open - disputes.overdue - disputes.dueToday;
    if (rest) needs.push({ key: "pay-disputes", title: `${plural(rest, "open dispute")}`, sub: "Workers questioning their pay", tag: "Dispute", state: "disputed", href: "/pay?tab=disputes", action: "Open disputes", rank: URGENCY.dispute, count: rest });
  }

  // Until the organization can publish, what's left is on the Desk too: after live work, except a withdrawn approval, which pauses it.
  if (gate) for (const st of setupSteps(gate, jobTotal, actor)) needs.push({ ...st, rank: setupRank(st) });

  const today = parts.today || parts.readOnly ? ops : null;
  return {
    parts,
    needs: byUrgency(needs),
    today,
    work: today ? await loadWork(orgId, today.rows.map((r) => r.shift.engagement.job), now) : null,
    // The week ahead: live jobs that run during the next 7 days (undated ones too).
    week: parts.week && jobs && upcoming
      ? weekAhead(
          [...jobs.filter((j) => !j.startsAt || j.startsAt < weekEnd), ...closedWithShifts],
          upcoming.map((s) => ({ jobId: s.engagement.jobId, workerId: s.engagement.workerId, startsAt: s.startsAt, endsAt: s.endsAt })),
          now,
        )
      : null,
    noCheckoutCount: stillInCount,
    live: parts.readOnly && jobs ? jobs.map((j) => ({ id: j.id, title: j.title, startsAt: j.startsAt, endsAt: j.endsAt })) : null,
  };
}

/** Today's poll answers: from the same start as the day's shifts (loadOps: shifts ending in the last 12 hours). */
const POLL_DAY_MS = 12 * 3_600_000;

/**
 * The kinds of work the organization does now: its open jobs (published or paused, not ended) and the jobs of
 * today's shifts. Each kind picks its count on the Overview (lib/desk fieldTallies). Doors polled shows for a
 * canvass organization with a poll now, or with doors polled today (a job closed since, or its questions replaced).
 */
async function loadWork(orgId: string, todayJobs: Array<{ id: string; type: string }>, now: Date): Promise<{ tallies: FieldTally[]; polled: number }> {
  const open = await db().job.findMany({
    where: { orgId, status: { in: ["PUBLISHED", "PAUSED"] }, OR: [{ endsAt: null }, { endsAt: { gt: openJobsEndAfter(now) } }] },
    select: { id: true, type: true },
  });
  const jobs = [...open, ...todayJobs];
  const canvass = jobs.filter((j) => j.type === "CANVASS").map((j) => j.id);
  const [withPolls, polled] = canvass.length
    ? await Promise.all([jobsWithPolls(canvass), doorsPolledSince(orgId, new Date(now.getTime() - POLL_DAY_MS))])
    : [new Set<string>(), 0];
  return { tallies: fieldTallies({ types: jobs.map((j) => j.type), polls: withPolls.size > 0 || polled > 0 }), polled };
}
