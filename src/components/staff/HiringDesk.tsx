import Link from "next/link";
import { ArrowRight, CalendarDays, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LocalTime } from "@/components/LocalTime";
import { Masthead } from "@/components/Masthead";
import { TodayDate } from "@/components/TodayDate";
import { WorkspacePage } from "@/components/layout/Page";
import { hiringDesk, openSpots, type PipelineRow } from "@/lib/hiring";
import { HiringDay } from "./HiringDay";
import styles from "./HiringDesk.module.css";

export type HiringDeskRow = PipelineRow & {
  startsAt: Date | null;
  onSite: boolean;
  activity?: string;
  hiringPaused: boolean;
  matches: number | null;
};

const applicants = (id: string, stage?: "applied" | "offered") => `/hiring/${id}/applicants${stage ? `?stage=${stage}` : ""}`;
const countLabel = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const paused = (job: HiringDeskRow) => job.status === "PAUSED" || job.hiringPaused;

function HiringPriority({ job }: { job: HiringDeskRow }) {
  const spots = openSpots(job);
  const isPaused = paused(job);
  const headline = isPaused ? "Hiring is paused" : spots && spots > 0 ? `${countLabel(spots, "spot")} to fill` : job.applied ? "Applications to review" : job.offered ? "Offers awaiting a reply" : "Next on the schedule";
  const stage = job.applied > 0 ? "applied" : job.offered > 0 ? "offered" : undefined;
  return (
    <section className={styles.priority} aria-label="Hiring priority">
      <div className={styles.cover}>
        <p className={styles.coverLabel}><CalendarDays aria-hidden className="size-4 shrink-0" />{job.onSite ? "Upcoming field day" : "Upcoming job"}</p>
        <h2>{job.title}</h2>
        {job.startsAt && <p><LocalTime iso={job.startsAt.toISOString()} /></p>}
      </div>
      <div className={styles.action}>
        <p className={styles.actionLabel}>Staffing priority</p>
        <h3>{headline}</h3>
        <p>{isPaused ? "You can still review the applications on this job." : `${countLabel(job.applied, "application")} to review · ${countLabel(job.offered, "offer")} awaiting a reply`}</p>
        <Link href={applicants(job.jobId, stage)} className="btn-primary">
          {stage === "applied" ? `Review ${countLabel(job.applied, "application")}` : stage === "offered" ? "See offers" : "Open applicants"}
          <ArrowRight aria-hidden className="size-4 shrink-0" />
        </Link>
      </div>
    </section>
  );
}

function HiringRows({ rows, title, showJobsLink }: { rows: HiringDeskRow[]; title: string; showJobsLink?: boolean }) {
  return (
    <section className={styles.jobs} aria-label={title}>
      <div className={styles.sectionHead}>
        <h2>{title}</h2>
        {showJobsLink && <Link href="/jobs" className="btn-ghost btn-sm">All jobs <ChevronRight aria-hidden className="size-4 shrink-0" /></Link>}
      </div>
      {rows.length > 0 ? (
        <>
          <div className={styles.columnLabels} aria-hidden><span>Job / Start date</span><span>Staffing</span><span>Applications</span></div>
          <ul className={styles.rows}>
            {rows.map((job) => {
              const staffed = job.engaged + job.completed;
              return (
                <li key={job.jobId} className={styles.row}>
                  <div className={styles.identity}>
                    <div className={styles.date}>
                      {job.startsAt ? <HiringDay iso={job.startsAt.toISOString()} /> : <CalendarDays aria-hidden className="size-4" />}
                    </div>
                    <div className="min-w-0">
                      <h3><Link href={applicants(job.jobId)}>{job.title}</Link></h3>
                      <p>{[job.activity, !job.startsAt && "No start date", paused(job) && "Hiring paused"].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                  <div className={styles.staffed}>
                    <strong>{staffed}{job.headcount !== null ? ` / ${job.headcount}` : ""}</strong> staffed
                    {job.headcount !== null && job.headcount > 0 && <progress aria-hidden value={Math.min(staffed, job.headcount)} max={job.headcount} />}
                  </div>
                  <div className={styles.statuses}>
                    <Link href={applicants(job.jobId, "applied")}>{job.applied} to review</Link>
                    <Link href={applicants(job.jobId, "offered")}>{job.offered} awaiting a reply</Link>
                    {(job.invited > 0 || (job.matches ?? 0) > 0) && (
                      <div className={styles.secondary}>
                        {job.invited > 0 && <Link href={`/hiring/${job.jobId}/invites`}>{job.invited} invited</Link>}
                        {job.matches !== null && job.matches > 0 && <Link href={`/hiring/${job.jobId}/matches`}>{job.matches} {job.matches === 1 ? "match" : "matches"}</Link>}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : <p className="text-muted-sm">No upcoming starts are scheduled.</p>}
    </section>
  );
}

export function HiringDesk({ rows, now, canCreate = false }: { rows: HiringDeskRow[]; now: Date; canCreate?: boolean }) {
  const { upcoming, other, priority } = hiringDesk(rows, now);
  return (
    <WorkspacePage head={<Masthead title="Hiring" meta={<TodayDate />} />} gap={8}>
      {!rows.length ? (
        <EmptyState
          art="jobs"
          title="No open jobs"
          actions={<Link href={canCreate ? "/jobs/new" : "/jobs"} className="btn-primary">{canCreate ? "Create a job" : "All jobs"}</Link>}
        >Publish a job to start reviewing applications and staffing crews here.</EmptyState>
      ) : (
        <>
          {priority && <HiringPriority job={priority} />}
          <HiringRows rows={upcoming} title="Upcoming crews" showJobsLink />
          {other.length > 0 && <HiringRows rows={other} title="Other open jobs" />}
        </>
      )}
    </WorkspacePage>
  );
}
