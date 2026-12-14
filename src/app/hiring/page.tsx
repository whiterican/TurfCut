import { requireArea } from "@/lib/employer-session";
import { db } from "@/lib/db";
import { canUse } from "@/lib/access";
import { hiringPausedReasons, openJobsEndAfter } from "@/lib/jobs";
import { pipeline } from "@/lib/hiring";
import { offerExpiresAt } from "@/lib/engagements";
import { activityForType, activityInfo } from "@/lib/job-taxonomy";
import { HiringDesk } from "@/components/staff/HiringDesk";
import { matchCounts } from "@/lib/matches-data";

/** One scoped workspace for the next field day and its real staffing decisions. */
export default async function HiringPage() {
  const session = await requireArea("hiring");
  const now = new Date();
  const jobs = await db().job.findMany({
    where: { orgId: session.orgId, status: { in: ["PUBLISHED", "PAUSED"] }, OR: [{ endsAt: null }, { endsAt: { gt: openJobsEndAfter(now) } }] },
    select: {
      id: true, title: true, type: true, status: true, headcount: true, startsAt: true, compensationMethod: true,
      org: { select: { approved: true } },
      jurisdiction: { select: { state: true, locality: true, version: true, approved: true, isCurrent: true, effectiveFrom: true, approvalExpiresAt: true, rules: true } },
    },
  });
  const ids = jobs.map((job) => job.id);
  const [engagements, matches] = await Promise.all([
    ids.length ? db().engagement.findMany({
      where: { jobId: { in: ids }, job: { orgId: session.orgId }, status: { in: ["APPLIED", "OFFERED", "INVITED", "CLAIMED", "ACTIVE", "COMPLETED"] } },
      select: { jobId: true, status: true, inviteExpiresAt: true, events: { where: { type: "OFFERED" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } },
    }) : [],
    matchCounts(ids, session.orgId, now),
  ]);
  const byJob = new Map(jobs.map((job) => [job.id, job]));
  const rows = pipeline(
    jobs.map((job) => ({ ...job, status: job.status === "PAUSED" ? "PAUSED" : "PUBLISHED" })),
    engagements.map((e) => ({
      jobId: e.jobId, status: e.status, inviteExpiresAt: e.inviteExpiresAt,
      offerExpiresAt: e.events[0] ? offerExpiresAt(e.events[0].createdAt) : null,
    })),
    now,
  ).map((row) => {
    const job = byJob.get(row.jobId)!;
    return {
      ...row,
      startsAt: job.startsAt,
      onSite: job.type !== "PHONE",
      // Unpaid work is always labelled (docs/product/VOLUNTEERS.md).
      volunteer: job.compensationMethod === "VOLUNTEER",
      activity: activityInfo(activityForType(job.type))?.label,
      hiringPaused: hiringPausedReasons(job.org, job.jurisdiction, now).length > 0,
      matches: matches.get(row.jobId) ?? null,
    };
  });
  return <HiringDesk rows={rows} now={now} canCreate={canUse(session, "jobsEdit")} canSeeJobs={canUse(session, "jobs", "read")} />;
}
