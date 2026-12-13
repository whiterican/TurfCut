import { affiliationLabel, cardAffiliation, isVolunteer, jobCardAnswers, readDisclosure, type CompensationMethod, type JobType } from "@/lib/jobs";
import { readLaunch } from "@/lib/job-launch";
import { readTools, toolsText } from "@/lib/job-tools";
import { CAMPAIGN_TYPES, issueLabel } from "@/lib/political-fit";
import { plural } from "@/lib/format";
import { categoryStatusOf } from "@/lib/job-categories";
import { CategoryStatusTag } from "@/components/CategoryStatusTag";
import { Row } from "@/components/Row";

const day = (d: Date | null) =>
  d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";

/** The five questions every job card answers (spec p.7), plus the campaign's own disclosure. */
export function JobCard({
  job,
}: {
  job: {
    type: JobType;
    compensationMethod: CompensationMethod;
    payRateCents: number | null;
    requirements: unknown;
    supportContacts: unknown;
    campaignDisclosure: unknown;
    measureIds: string[];
    startsAt: Date | null;
    endsAt: Date | null;
    headcount: number | null;
    cancellationNoticeHours: number;
    launch?: unknown;
    tools?: unknown;
    providesTraining?: boolean;
    orgName: string;
    jurisdictionRules: unknown;
  };
}) {
  const a = jobCardAnswers(job);
  const launch = readLaunch(job.launch);
  const d = readDisclosure(job.campaignDisclosure);
  const aff = cardAffiliation(job.campaignDisclosure);
  const issues = Object.entries(d?.issues ?? {});
  // Volunteer work (VOLUNTEERS.md): the card asks the same questions without promising pay, and has no pay disputes.
  const unpaid = isVolunteer(job.compensationMethod);
  return (
    <div className="space-y-4">
      <dl className="list-card">
        <Row label="Who you work for">{a.who}</Row>
        <Row label={unpaid ? "Pay" : "What you're paid"}>{a.paidFor}</Row>
        <Row label={unpaid ? "What gets verified" : "What counts as payable"}>{a.payable}</Row>
        <Row label="Credentials needed">{a.credentials.join(" · ") || "None"}</Row>
        {job.providesTraining && (
          <Row label="We provide training">
            The organization provides training for the badges and courses this job needs, including any badge the state requires. You still need any required circulator registration or signed affidavit.
          </Row>
        )}
        <Row label="Who handles problems">
          {a.contacts ? (
            <>
              <span className="block">Emergencies: {a.contacts.emergency}</span>
              {!unpaid && <span className="block">Pay disputes: {a.contacts.disputes}</span>}
              <span className="block">Lost materials: {a.contacts.lostMaterials}</span>
            </>
          ) : "Not set"}
        </Row>
        <Row label="Dates">{day(job.startsAt)} – {day(job.endsAt)} · {job.headcount ? plural(job.headcount, "worker") : "—"}</Row>
        {toolsText(readTools(job.tools)) && <Row label="Canvassing app">{toolsText(readTools(job.tools))}; workers enter its returned totals at the end of each shift</Row>}
        <Row label="How each day starts">
          {launch.mode === "SELF"
            ? "Self-launch: you start from wherever you are; check-in records the time only"
            : launch.points.length
              ? `Staged: you report to ${launch.points.length === 1 ? "a staging point" : `one of ${launch.points.length} staging points`}; when a shift has one, check-in compares your phone's position with it once`
              : "Staged: you report to a staging point set per shift; when a shift has one, check-in compares your phone's position with it once"}
        </Row>
        <Row label="Cancellation notice">{job.cancellationNoticeHours} hours; later cancellations count as no-shows</Row>
      </dl>

      {d && (
        <div className="card space-y-2">
          <p className="flex flex-wrap items-center gap-2 font-medium text-fg">
            Campaign
            <span className="tag">{CAMPAIGN_TYPES.find((c) => c.value === d.campaignType)?.label ?? d.campaignType}</span>
            {/* Coloured as on the job feed: the campaign's own declared affiliation. */}
            <span className={aff ? `badge-party badge-party-${aff.affiliation}` : "tag"}>{affiliationLabel(d.affiliation)}</span>
            <CategoryStatusTag status={categoryStatusOf(job.type, job.campaignDisclosure)} />
          </p>
          {(d.campaignName || job.measureIds.length > 0) && (
            <p className="text-muted-sm">{[d.campaignName, ...job.measureIds].filter(Boolean).join(" · ")}</p>
          )}
          <p className="text-fg">{d.message}</p>
          {issues.length > 0 && (
            <p className="text-muted-sm">
              Public positions: {issues.map(([k, side]) => `${side === "support" ? "supports" : "opposes"} ${issueLabel(k).toLowerCase()}`).join("; ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
