import Link from "next/link";
import { ArrowRight, CalendarDays, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LocalTime } from "@/components/LocalTime";
import { Masthead } from "@/components/Masthead";
import { TodayDate } from "@/components/TodayDate";
import { WorkspacePage } from "@/components/layout/Page";
import { hiringDesk, openSpots, type HiringPriorityReason, type PipelineRow } from "@/lib/hiring";
import { DataTable } from "./DataTable";
import { HiringDay } from "./HiringDay";
import styles from "./HiringDesk.module.css";

export type HiringDeskRow = PipelineRow & {
  startsAt: Date | null;
  onSite: boolean;
  /** Unpaid volunteer work: labelled wherever the job is named, so it is never read as a paid job. */
  volunteer: boolean;
  activity?: string;
  hiringPaused: boolean;
  matches: number | null;
};

const applicants = (id: string, stage?: "applied" | "offered") => `/hiring/${id}/applicants${stage ? `?stage=${stage}` : ""}`;
const countLabel = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const paused = (job: HiringDeskRow) => job.status === "PAUSED" || job.hiringPaused;

const priorityReasons: Record<HiringPriorityReason, string> = {
  firstOpening: "Soonest start with spots still available",
  upcomingQueue: "Soonest start with applications or offers pending",
  otherQueue: "Open job with applications or offers pending",
  nextStart: "Next scheduled start",
};

function HiringPriority({ job, reason }: { job: HiringDeskRow; reason: HiringPriorityReason }) {
  const spots = openSpots(job);
  const isPaused = paused(job);
  const headline = isPaused ? "Hiring is paused" : spots && spots > 0 ? `${countLabel(spots, "spot")} to fill` : job.applied ? "Applications to review" : job.offered ? "Offers awaiting a reply" : "Next on the schedule";
  const stage = job.applied > 0 ? "applied" : job.offered > 0 ? "offered" : undefined;
  return (
    <section className={styles.priority} aria-labelledby="hiring-priority-label">
      <div className={styles.cover}>
        <p className={styles.coverLabel}><CalendarDays aria-hidden className="size-4 shrink-0" />{reason === "otherQueue" ? "Open job" : job.onSite ? "Upcoming field day" : "Upcoming job"}</p>
        <h2>{job.title}</h2>
        {job.volunteer && <p className={styles.coverLabel}>Volunteer</p>}
        <p>{job.startsAt ? <>Start date: <LocalTime iso={job.startsAt.toISOString()} /></> : "No start date"}</p>
      </div>
      <div className={styles.action}>
        <p className={styles.actionLabel} id="hiring-priority-label">Staffing priority</p>
        <h3>{headline}</h3>
        <p>{priorityReasons[reason]}.</p>
        <p>{isPaused ? "You can still review the applications on this job." : `${countLabel(job.applied, "application")} to review · ${countLabel(job.offered, "offer")} awaiting a reply`}</p>
        <Link href={applicants(job.jobId, stage)} className="btn-primary">
          {stage === "applied" ? `Review ${countLabel(job.applied, "application")}` : stage === "offered" ? "See offers" : "Open applicants"}
          <ArrowRight aria-hidden className="size-4 shrink-0" />
        </Link>
      </div>
    </section>
  );
}

function HiringRows({ rows, id, title, showJobsLink = false }: { rows: HiringDeskRow[]; id: string; title: string; showJobsLink?: boolean }) {
  return (
    <section className={styles.jobs} aria-labelledby={id}>
      <div className={styles.sectionHead}>
        <h2 id={id}>{title}</h2>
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
                      <p>{[job.volunteer && "Volunteer", job.activity, !job.startsAt && "No start date", paused(job) && "Hiring paused"].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                  <div className={styles.staffed}>
                    <strong>{staffed}{job.headcount !== null ? ` of ${job.headcount}` : ""}</strong> staffed
                    {job.headcount !== null && job.headcount > 0 && <progress aria-hidden value={Math.min(staffed, job.headcount)} max={job.headcount} />}
                  </div>
                  <div className={styles.statuses}>
                    <span className={styles.reviewCount}>{job.applied > 0 ? <Link href={applicants(job.jobId, "applied")}>{job.applied} to review</Link> : "0 to review"}</span>
                    {job.offered > 0 ? <Link href={applicants(job.jobId, "offered")}>{job.offered} awaiting a reply</Link> : <span>0 awaiting a reply</span>}
                    <div className={styles.secondary}>
                      {job.invited > 0 ? <Link href={`/hiring/${job.jobId}/invites`}>{job.invited} invited</Link> : <span>0 invited</span>}
                      {job.matches ? <Link href={`/hiring/${job.jobId}/matches`}>{job.matches} {job.matches === 1 ? "match" : "matches"}</Link> : <span>{job.matches === null ? "Matches unavailable" : "0 matches"}</span>}
                    </div>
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

/** Keep the sortable pipeline available without crowding the default planning view. */
function HiringComparison({ rows }: { rows: HiringDeskRow[] }) {
  const total = (key: "applied" | "offered" | "invited" | "engaged") => rows.reduce((n, row) => n + row[key], 0);
  return (
    <details className={styles.comparison}>
      <summary>Compare all open jobs</summary>
      <dl className="summary-band" aria-label="Hiring totals">
        <div><dt>Open jobs</dt><dd>{rows.length}</dd></div>
        <div><dt>Applications waiting</dt><dd>{total("applied")}</dd></div>
        <div><dt>Offers out</dt><dd>{total("offered")}</dd></div>
        <div><dt>Invited</dt><dd>{total("invited")}</dd></div>
        <div><dt>Working</dt><dd>{total("engaged")}</dd></div>
      </dl>
      <DataTable stack caption="Open jobs and their hiring pipeline"
        columns={[
          { key: "job", label: "Job", sortable: true },
          { key: "applied", label: "Applied", numeric: true, sortable: true },
          { key: "offered", label: "Offered", numeric: true, sortable: true },
          { key: "invited", label: "Invited", numeric: true, sortable: true },
          { key: "matches", label: "Matches", numeric: true, sortable: true },
          { key: "engaged", label: "Working", numeric: true, sortable: true },
          { key: "filled", label: "Filled", numeric: true, sortable: true },
        ]}
        rows={rows.map((job) => ({
          id: job.jobId,
          cells: {
            job: { text: [job.title, job.volunteer && "Volunteer", paused(job) && "hiring paused"].filter(Boolean).join(" · "), href: applicants(job.jobId), sort: job.title },
            applied: { text: String(job.applied), sort: job.applied, href: job.applied ? applicants(job.jobId, "applied") : undefined },
            offered: { text: String(job.offered), sort: job.offered, href: job.offered ? applicants(job.jobId, "offered") : undefined },
            invited: { text: String(job.invited), sort: job.invited, href: job.invited ? `/hiring/${job.jobId}/invites` : undefined },
            matches: { text: job.matches === null ? "—" : String(job.matches), sort: job.matches, href: job.matches ? `/hiring/${job.jobId}/matches` : undefined },
            engaged: { text: String(job.engaged), sort: job.engaged },
            filled: { text: job.headcount === null ? String(job.engaged + job.completed) : `${job.engaged + job.completed} of ${job.headcount}`, sort: job.engaged + job.completed },
          },
        }))}
      />
    </details>
  );
}

/** canSeeJobs: the role reaches the job list; without it no link to /jobs is offered (it would only send them away). */
export function HiringDesk({ rows, now, canCreate = false, canSeeJobs = false }: { rows: HiringDeskRow[]; now: Date; canCreate?: boolean; canSeeJobs?: boolean }) {
  const { upcoming, other, priority, reason } = hiringDesk(rows, now);
  return (
    <WorkspacePage head={<Masthead title="Hiring" meta={<TodayDate />} />} gap={8}>
      {!rows.length ? (
        <EmptyState
          art="jobs"
          title="No open jobs"
          actions={canCreate ? <Link href="/jobs/new" className="btn-primary">Create a job</Link> : canSeeJobs ? <Link href="/jobs" className="btn-primary">All jobs</Link> : undefined}
        >Publish a job to start reviewing applications and staffing crews here.</EmptyState>
      ) : (
        <>
          {priority && reason && <HiringPriority job={priority} reason={reason} />}
          <HiringComparison rows={rows} />
          <HiringRows rows={upcoming} id="hiring-upcoming" title="Upcoming crews" showJobsLink={canSeeJobs} />
          {other.length > 0 && <HiringRows rows={other} id="hiring-other" title="Other open jobs" />}
        </>
      )}
    </WorkspacePage>
  );
}
