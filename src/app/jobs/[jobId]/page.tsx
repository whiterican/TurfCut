import { StatusBadge } from "@/components/StatusBadge";
import Link from "next/link";
import { readLaunch } from "@/lib/job-launch";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { canUse } from "@/lib/access";
import { HiringTabs } from "@/components/staff/HiringTabs";
import { BackLink } from "@/components/staff/BackLink";
import { pipeline } from "@/lib/hiring";
import { hiringCounts } from "@/lib/invitations-data";
import { ACCEPTED_STATUSES, inviteLapsed, offerLapsed, type EngagementStatus, type HiringSnapshot } from "@/lib/engagements";
import { hasPaidWorkWithOrg, loadPipelineFacts, volunteerSignUpsWith } from "@/lib/engagements-data";
import { endsVolunteeringNote, joinLabels, paidVolunteerMessage } from "@/lib/volunteer-engagements";
import { EngagementHistory } from "@/components/EngagementHistory";
import { HiringActions, timeLeft } from "@/components/HiringActions";
import { engagementStatus, JOB_STATUS_LABELS } from "@/lib/engagement-labels";
import { UUID_RE, exclusionReasons, fitReasons, hiringPausedMessage, hiringPausedReasons, jobCardAnswers, jobCredentials, jobDiscoveryLabel, jobFreezeReasons, jobRulesLabel, isVolunteer, payShort, payText, publishBlockerList, readDisclosure, readHiringModes } from "@/lib/jobs";
import { categoryStatusOf } from "@/lib/job-categories";
import { CategoryStatusTag } from "@/components/CategoryStatusTag";
import { JobPhoto } from "@/components/JobPhoto";
import { mediaUrl } from "@/lib/campaign-media";
import { loadScorecard } from "@/lib/scorecard-data";
import { loadSharing } from "@/lib/sharing-data";
import { PART_DETAILS, RELATIONSHIP_PHRASE, SHARE_PARTS, visibleParts, type SharePart, type SharingChoices } from "@/lib/sharing";

import { effectivePreference } from "@/lib/political-fit";
import { loadLatestPreference } from "@/lib/political-fit-data";
import { JobCard } from "@/components/JobCard";
import { JobFacts } from "@/components/JobFacts";
import { SnapshotView } from "@/components/SnapshotView";
import { ActionButton } from "@/components/ActionButton";
import { Sheet } from "@/components/Sheet";
import { RecordPage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { PublishBlockers } from "@/components/PublishBlockers";

import { acceptInvitation, apply, claim, closeJobAction, declineAsWorker, leaveChangedJob, publish, withdrawApplication } from "../actions";
import { openRelease } from "@/lib/job-changes-data";
import { loadJobChanges } from "@/lib/jobs-data";
import { listText as andList, materialText, RELEASE_HOURS } from "@/lib/job-changes";
import { JobChangedNotice } from "@/components/JobChangedNotice";
import { shiftState, shiftStatusLabel, type ShiftFacts } from "@/lib/field-day";
import { listSupervisors } from "@/lib/field-day-data";
import { LocalTime } from "@/components/LocalTime";
import { ScheduleShiftForm } from "@/components/ScheduleShiftForm";
import { OpenShifts } from "@/components/staff/OpenShifts";
import { loadJobSlots, seatsOnOffer } from "@/lib/shift-slots-data";
import { loadSharedAvailabilities } from "@/lib/availability-data";
import { orgAvailabilityView, withoutPastDates } from "@/lib/availability";
import { followState } from "@/lib/campaign-follow-data";
import { CampaignCard } from "@/components/campaign/CampaignCard";
import { BadgeCheck, Building2, CircleCheck, Info, MapPinned, Tag } from "lucide-react";
import { JobHeadActions } from "@/components/JobHeadActions";
import { loadMarks } from "@/lib/job-marks-data";

/** A view-transition name and class as inline style (React knows the name; the class property isn't in its CSS types yet). */
const shareStyle = (name: string) => ({ viewTransitionName: name, viewTransitionClass: "job-share" }) as React.CSSProperties;

// An invitation's deadline, as a day (the job's own dates are in the facts list).
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const dayTime = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Denver" }) + " MT";

/**
 * The record of edits to a live job (C4.3), newest first. The organization
 * sees who made each; a worker sees when and what parts changed (the words
 * their notice points them to), never the staff member's name.
 */
async function ChangeList({ jobId, viewer, changes: loaded }: { jobId: string; viewer: "org" | "worker"; changes?: Awaited<ReturnType<typeof loadJobChanges>> }) {
  const changes = loaded ?? (await loadJobChanges(jobId));
  if (!changes.length) return null;
  return (
    <Sheet label={viewer === "org" ? "Changes since publishing" : "What changed on this job"} trigger={`${viewer === "org" ? "Changes since publishing" : "What changed on this job"} (${changes.length})`} triggerClassName="btn-secondary w-full sm:w-auto" closeOnSubmit={false}>
      <ul className="divide-y divide-border">
        {changes.map((c) => (
          <li key={c.id} className="px-4 py-2.5 text-sm">
            <span className="text-fg">{dayTime(c.createdAt)}</span> · {viewer === "org" ? `${c.by ?? "a member"} changed` : "changed"} {andList(c.labels)}
            {c.material.length > 0 && (
              <span className="text-muted"> · material: {andList(c.material)}; {viewer === "org" ? "hired workers could" : "if you were hired before it, you could"} leave until {dayTime(new Date(c.createdAt.getTime() + RELEASE_HOURS * 3_600_000))}</span>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

const loadJob = (id: string) =>
  db().job.findUnique({ where: { id }, include: { org: true, jurisdiction: true, campaignProfile: { select: { id: true, handle: true, displayName: true, avatarKey: true, headerKey: true, publishedAt: true, verifiedAt: true } } } });
type JobWithRefs = NonNullable<Awaited<ReturnType<typeof loadJob>>>;

export default async function JobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!UUID_RE.test(jobId)) notFound();
  const session = await requireAuth();
  const job = await loadJob(jobId);
  if (!job) notFound();
  // A volunteer job (docs/product/VOLUNTEERS.md) says so where the pay would be, never "gross".
  const unpaid = isVolunteer(job.compensationMethod);

  const isWorker = session.role === "WORKER" && !!session.workerId;
  const isOwnOrg = canUse(session, "jobs", "read") && session.orgId === job.orgId;
  const engagement = isWorker
    ? await db().engagement.findUnique({ where: { jobId_workerId: { jobId, workerId: session.workerId! } } })
    : null;
  // Workers see published jobs and any job they're already engaged on; orgs see their own.
  if (!isOwnOrg && !(isWorker && (job.status === "PUBLISHED" || engagement))) notFound();

  const acceptedCount = await db().engagement.count({ where: { jobId, status: { in: ACCEPTED_STATUSES } } });
  const modes = readHiringModes(job.hiringMethod);
  const status = JOB_STATUS_LABELS[job.status];

  // The record head (#111, screen 3): the photograph with back, save and share over it; then the title with the
  // gross pay beside it, the organization with Turfcut's approval mark, the facts, the chips. The title and pay are
  // shared with the feed row that was tapped (P1.6), so they grow into place.
  const photo = job.campaignProfile?.publishedAt && job.org.approved ? mediaUrl(job.campaignProfile.headerKey) : null;
  const saved = isWorker ? (await loadMarks(session.workerId!)).saved.has(job.id) : false;
  const head = (
    <>
    {/* The photograph is the worker's page; the organization manages the job, so it opens on the job, not a picture. */}
    {!isOwnOrg && (
      <div className="job-photo-head">
        <JobPhoto type={job.type} src={photo} sizes="(min-width: 48rem) 720px, 100vw" priority />
        <JobHeadActions jobId={job.id} back="/jobs" saved={saved} canSave={isWorker} title={job.title} />
      </div>
    )}
    {isOwnOrg ? (
      <Masthead
        back={<BackLink href="/jobs">Jobs</BackLink>}
        className="job-head"
        eyebrow={`${jobDiscoveryLabel(job.type, job.campaignDisclosure)} · ${jobRulesLabel(job.geography, job.jurisdiction)}`}
        title={job.title}
        titleClassName="w-fit"
        titleStyle={shareStyle(`job-${job.id}`)}
        meta={job.org.name}
        chips={
          <>
            <StatusBadge status={status} />
            <CategoryStatusTag status={categoryStatusOf(job.type, job.campaignDisclosure)} />
          </>
        }
      >
        <span className="text-end">
          <span className="masthead-figure block pt-0 text-2xl" style={shareStyle(`pay-${job.id}`)}>{unpaid ? "Volunteer" : payShort(job.compensationMethod, job.payRateCents, job.type)}</span>
          <span className="block text-xs text-muted">{unpaid ? "unpaid: nobody is paid on this job" : `gross · ${payText(job.compensationMethod, job.payRateCents).replace(/ \(gross\)$/, "")}`}</span>
        </span>
      </Masthead>
    ) : (
      <header className="job-head-sheet">
        <div className="flex items-start justify-between gap-4">
          <h1 className="t-headline min-w-0 text-fg" style={shareStyle(`job-${job.id}`)}>{job.title}</h1>
          {/* The gross pay, in the feed row's words so the shared element grows rather than swaps its text. */}
          <span className="shrink-0 text-end">
            <span className="t-headline block whitespace-nowrap text-fg tabular-nums" style={shareStyle(`pay-${job.id}`)}>{unpaid ? "Volunteer" : payShort(job.compensationMethod, job.payRateCents, job.type)}</span>
            <span className="block whitespace-nowrap text-xs text-subtle">{unpaid ? "unpaid" : "gross"}</span>
          </span>
        </div>
        <p className="mt-2 flex items-center gap-2 text-sm text-muted">
          <span className="org-mark" aria-hidden><Building2 className="size-3.5" /></span>
          <span className="min-w-0 truncate">{job.org.name}</span>
          {/* Turfcut's approval of the organization (not the campaign's verification: a different fact, on the campaign card). */}
          {job.org.approved && (
            <>
              <BadgeCheck aria-hidden className="size-5 shrink-0 text-[var(--success)]" />
              <span className="sr-only">Approved by Turfcut</span>
            </>
          )}
        </p>
        <div className="mt-4">
          <JobFacts job={job} acceptedCount={acceptedCount} compact />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className="fact-chip"><Tag aria-hidden className="size-4" />{jobDiscoveryLabel(job.type, job.campaignDisclosure)}</span>
          <span className="fact-chip"><MapPinned aria-hidden className="size-4" />{readLaunch(job.launch).mode === "SELF" ? "Self-launch" : "Staged"}</span>
          <CategoryStatusTag status={categoryStatusOf(job.type, job.campaignDisclosure)} />
        </div>
      </header>
    )}
    </>
  );
  const fullCard = (
    <section className="section">
      <h2 className="section-title">Full job card</h2>
      <JobCard job={{ ...job, orgName: job.org.name, jurisdictionRules: job.jurisdiction.rules }} />
    </section>
  );

  // A RecordPage (redesign §5). An organizer's object is the staffing, with the job's facts beside it;
  // a worker's is the job itself, with what they can do about it beside it (below it on a phone).
  if (isOwnOrg) {
    return (
      <RecordPage org head={head} aside={<JobFacts job={job} acceptedCount={acceptedCount} />} panelLabel="Job facts" tail={fullCard}>
        {/* The job's own workspace nav (the hiring pages show it too), for anyone who can open those pages. */}
        {canUse(session, "hiring", "read") && <HiringTabs jobId={job.id} current="job" counts={await hiringCounts(job.id, job.orgId)} />}
        <OrgPanel job={job} canHire={canUse(session, "hiring")} canEdit={canUse(session, "jobsEdit")} canSchedule={canUse(session, "scheduling")} canField={canUse(session, "field", "read")} canReadSettings={canUse(session, "orgSettings", "read")} userId={session.userId} />
        {job.description && <p className="lead">{job.description}</p>}
      </RecordPage>
    );
  }
  // One read of the worker's own preferences decides the panel and the foot alike.
  const pref = effectivePreference(await loadLatestPreference(session.workerId!));
  // Hiring paused (organization approval on hold, rules failing the gate): the server refuses joining and accepting,
  // so the page doesn't offer them (hiringPausedReasons, as the feed). Not only on a published job: the server checks
  // an offer or invitation on a job the organization has paused for editing too (CLOSED has its own text).
  const paused = job.status !== "CLOSED" ? hiringPausedReasons(job.org, job.jurisdiction, new Date()) : [];
  // The join action as the page's foot, exactly where the panel shows it: no place on the job yet, a way to join, and not hidden by the worker's own preferences.
  // Paid or volunteer, never both, per organization (VOLUNTEERS.md): the server refuses the place, so the page says why instead.
  // Asked while a place can still be taken: none yet, or an invitation or offer waiting on the worker.
  const deciding = !engagement || engagement.status === "INVITED" || engagement.status === "OFFERED";
  const paidHere = unpaid && deciding ? await hasPaidWorkWithOrg(session.workerId!, job.orgId) : false;
  // A paid hire here ends the worker's volunteer sign-ups with the organization: said before they join, not after.
  const volunteerEnds = !unpaid && deciding ? await volunteerSignUpsWith(session.workerId!, job.orgId) : 0;
  const joinFoot = !engagement && canJoin(modes) && !paused.length && !paidHere && ownExclusions(pref, job).length === 0 ? (
    <div className="job-cta-bar">
      <JoinButtons jobId={job.id} modes={modes} volunteer={unpaid} />
    </div>
  ) : undefined;
  return (
    // The full card is the tail: after the Apply panel on a phone, under the job beside it from 1280.
    <RecordPage head={head} aside={<WorkerPanel job={job} engagement={engagement} modes={modes} workerId={session.workerId!} acceptedCount={acceptedCount} pref={pref} paused={paused} paidHere={paidHere} volunteerEnds={volunteerEnds} />} panelLabel="Your place on this job" foot={joinFoot} tail={fullCard}>
      {/* The facts a worker decides on are in the head (D2); the description follows, then the full card below keeps every detail. */}
      {job.description && (
        <section className="section">
          <h2 className="section-title">About this job</h2>
          <p className="text-base leading-6 text-muted">{job.description}</p>
        </section>
      )}
      {/* The campaign this job works for (S2): its page and a Follow control, while the campaign is public. */}
      {job.campaignProfile?.publishedAt && job.org.approved && (
        <CampaignCard campaign={job.campaignProfile} follow={await followState(session.workerId!, job.campaignProfile.id)} viewer="worker" back={`/jobs/${job.id}`} />
      )}
    </RecordPage>
  );
}

/**
 * The ways to join a job: the one Forest action (#111, screen 3). Drawn in the aside from 1280, where a worker's
 * aside stands beside the page, and as the page's foot below that, where it stays above the dock while the page
 * scrolls (the green board's bottom action).
 */
function JoinButtons({ jobId, modes, volunteer }: { jobId: string; modes: string[]; volunteer: boolean }) {
  // A volunteer job is signed up for, never applied to for pay (VOLUNTEERS.md, slice 3).
  const words = joinLabels(volunteer);
  return (
    <>
      {modes.includes("application") && (
        <ActionButton action={apply} fields={{ jobId }} label={words.apply} pendingLabel={words.applying} variant="btn-primary btn-lg w-full" />
      )}
      {modes.includes("instant_claim") && (
        <ActionButton action={claim} fields={{ jobId }} label={words.claim} pendingLabel={words.claiming} variant={modes.includes("application") ? "btn-secondary btn-lg w-full" : "btn-primary btn-lg w-full"} />
      )}
    </>
  );
}

/** Hiring is paused: the reason, as the server gives it when anyone tries to join or accept. */
function PausedNote({ reasons }: { reasons: string[] }) {
  return (
    <p role="status" className="alert-info text-sm">
      {hiringPausedMessage(reasons)} You can join or accept once it&apos;s cleared.
    </p>
  );
}

type WorkerPref = ReturnType<typeof effectivePreference>;
/** Why the worker's own do-not-match answers keep this job from them (shown to them alone, never to the organization). */
const ownExclusions = (pref: WorkerPref, job: JobWithRefs) => exclusionReasons(pref, { disclosure: readDisclosure(job.campaignDisclosure), orgName: job.org.name, measureIds: job.measureIds });
const canJoin = (modes: string[]) => modes.includes("application") || modes.includes("instant_claim");

async function WorkerPanel({
  job,
  engagement,
  modes,
  workerId,
  acceptedCount,
  pref,
  paused,
  paidHere,
  volunteerEnds,
}: {
  job: JobWithRefs;
  engagement: { id: string; jobId: string; status: EngagementStatus; createdAt: Date; applicationSnapshot: unknown; inviteNote: string | null; inviteExpiresAt: Date | null } | null;
  modes: string[];
  workerId: string;
  acceptedCount: number;
  /** The worker's own preferences, read once by the page: they decide the panel and the page's foot alike. */
  pref: WorkerPref;
  /** Why hiring is paused on this job (empty = open): no joining or accepting is offered while it is. */
  paused: string[];
  /** A volunteer job with an organization the worker has had paid work with: no place is offered (VOLUNTEERS.md). */
  paidHere: boolean;
  /** On a paid job: the worker's volunteer sign-ups with this organization that a hire here would end (0 = none). */
  volunteerEnds: number;
}) {
  const reasons = ownExclusions(pref, job);
  const excluded = (
    <section className="alert-info space-y-2">
      <p className="font-medium">Hidden from your feed by your own preferences</p>
      <ul className="list-disc pl-5">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      <Link href="/profile/preferences" className="link">Change your preferences</Link>
    </section>
  );

  if (engagement) {
    // An invitation is the org's act: the worker's do-not-match answers
    // still keep them off the job (the org is never told why).
    if (engagement.status === "INVITED" && reasons.length) return excluded;
    const facts = (await loadPipelineFacts([engagement.id])).get(engagement.id) ?? { events: [], inReview: false, offerExpiresAt: null };
    const offerDeadline = engagement.status === "OFFERED" ? facts.offerExpiresAt : null;
    const offerExpired = offerLapsed(engagement.status, offerDeadline, new Date());
    const closed = job.status === "CLOSED";
    const inviteExpired = inviteLapsed(engagement.status, engagement.inviteExpiresAt, new Date());
    const fields = { jobId: job.id, engagementId: engagement.id };
    // A material change since they were hired, while the release window is open (C4.3).
    const release = await openRelease(engagement);
    // Declining and withdrawing end this job for good: no second application or invitation (C3 decision).
    const final = "You can't apply to or be invited to this job again afterwards.";
    return (
      <section className="card space-y-3">
        <p className="flex items-center gap-2 font-medium text-fg">
          Your status <StatusBadge status={engagementStatus(engagement, facts, new Date())} />
        </p>
        {paused.length > 0 && (engagement.status === "INVITED" || engagement.status === "OFFERED") && <PausedNote reasons={paused} />}
        {paidHere && <p role="status" className="alert-info text-sm">{paidVolunteerMessage("worker")}</p>}
        {volunteerEnds > 0 && <p role="note" className="alert-warning text-sm">{endsVolunteeringNote(volunteerEnds)}</p>}
        {engagement.status === "INVITED" && (
          <>
            {closed ? (
              <p className="text-muted-sm">This job has closed.</p>
            ) : inviteExpired ? (
              <p className="text-muted-sm">This invitation expired before you answered.</p>
            ) : (
              engagement.inviteExpiresAt && <p className="text-muted-sm">Answer by {day(engagement.inviteExpiresAt)}. The organization&apos;s note, if any, is in the history below.</p>
            )}
            <div className="flex flex-wrap items-start gap-2">
              {!closed && !inviteExpired && !paused.length && !paidHere && <ActionButton action={acceptInvitation} fields={fields} label="Accept invitation" />}
              <ActionButton action={declineAsWorker} fields={fields} label="Decline" pendingLabel="Declining…" variant="btn-ghost" confirm={{ text: `Decline this invitation? ${final}`, label: "Yes, decline" }} />
            </div>
            <WillSee sharing={(await loadSharing(workerId)).choices} approved={job.org.approved} invited kept={engagement.applicationSnapshot != null} volunteer={isVolunteer(job.compensationMethod)} />
          </>
        )}
        {engagement.status === "OFFERED" && (
          <div className="space-y-2">
            <p className="text-sm text-fg">
              {closed
                ? "This job closed before you answered the offer."
                : offerExpired || !offerDeadline
                  ? "This offer expired before you answered. The organization can send a new one."
                  : `The organization offered you a spot. Nothing starts until you accept (${timeLeft(offerDeadline)}). Any note it sent is in the history below.`}
            </p>
            <div className="flex flex-wrap items-start gap-2">
              {!offerExpired && offerDeadline && !closed && !paused.length && !paidHere && <ActionButton action={acceptInvitation} fields={fields} label="Accept offer" pendingLabel="Accepting…" />}
              <ActionButton action={declineAsWorker} fields={fields} label="Decline offer" pendingLabel="Declining…" variant="btn-ghost" confirm={{ text: `Decline this offer? ${final}`, label: "Yes, decline the offer" }} />
            </div>
          </div>
        )}
        {release && (
          <div className="alert-warning space-y-2">
            <p className="font-medium">This job&apos;s terms changed on {dayTime(release.createdAt)}: {andList(release.material)}.</p>
            <p className="text-sm">
              You were hired under the earlier terms, so you can leave until {dayTime(release.deadline)} with no effect on your reliability: your upcoming
              shifts would be cancelled as excused. Staying means the new terms apply. If a shift is under way, check out of it first.
            </p>
            <ActionButton
              action={leaveChangedJob}
              fields={fields}
              label="Leave this job (no penalty)"
              pendingLabel="Leaving…"
              variant="btn-secondary btn-sm"
              confirm={{ text: `Leave ${job.title}? Your upcoming shifts are cancelled as excused. ${final}`, label: "Yes, leave" }}
            />
          </div>
        )}
        {engagement.status === "APPLIED" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-sm">The organization will review your application.</p>
            <ActionButton action={withdrawApplication} fields={fields} label="Withdraw application" pendingLabel="Withdrawing…" variant="btn-ghost btn-sm" confirm={{ text: `Withdraw your application? ${final}`, label: "Yes, withdraw" }} />
          </div>
        )}
        {(engagement.status === "ACTIVE" || engagement.status === "CLAIMED") && <WorkerShifts engagementId={engagement.id} workerId={workerId} jobId={job.id} />}
        <ChangeList jobId={job.id} viewer="worker" />
        <EngagementHistory events={facts.events} />
      </section>
    );
  }

  if (reasons.length) return excluded;

  // Why it fits: the worker's own verified record against the job's rules.
  const [card, sharing] = await Promise.all([loadScorecard(workerId), loadSharing(workerId)]);
  const answers = jobCardAnswers({ ...job, orgName: job.org.name, jurisdictionRules: job.jurisdiction.rules });
  const reasons2 = fitReasons({
    canJoin: modes.includes("application") || modes.includes("instant_claim"),
    type: job.type,
    state: job.jurisdiction.state,
    verifiedShiftsOfType: card.segments.filter((x) => x.workType === job.type).reduce((n, x) => n + x.shiftsCount, 0),
    statesWorked: [...new Set(card.segments.flatMap((x) => x.statesWorked))],
    credentials: answers.credentials,
    // The same check as the feed's "No credentials" filter.
    noExtraCredentials: jobCredentials({ type: job.type, requirements: job.requirements, jurisdictionRules: job.jurisdiction.rules }).length === 0,
    spotsLeft: job.headcount === null ? null : Math.max(0, job.headcount - acceptedCount),
    // Only claim "within your boundaries" when they were actually checked:
    // matching-mode answers, a disclosed campaign, at least one do-not-match.
    hasBoundaries:
      !!pref &&
      pref.visibilityMode !== "PRIVATE" &&
      !!readDisclosure(job.campaignDisclosure) &&
      (pref.campaignBoundaries ?? []).some((b) => b.stance === "do_not_match"),
  });

  return (
    <>
    {/* The action first (redesign §5: the aside leads with the apply panel), then why it fits. */}
    <section className="space-y-4" aria-label="Apply">
      {/* From 1280 the action sits here, in the aside beside the page. Below that it is the page's foot, which stays on screen. */}
      {paused.length ? (
        <PausedNote reasons={paused} />
      ) : paidHere ? (
        <p role="status" className="alert-info text-sm">{paidVolunteerMessage("worker")}</p>
      ) : canJoin(modes) ? (
        <>
        {volunteerEnds > 0 && <p role="note" className="alert-warning text-sm">{endsVolunteeringNote(volunteerEnds)}</p>}
        <div className="job-cta-bar hidden xl:block">
          <JoinButtons jobId={job.id} modes={modes} volunteer={isVolunteer(job.compensationMethod)} />
        </div>
        </>
      ) : (
        <p className="text-muted-sm">This job hires by invitation only.</p>
      )}
      <WillSee sharing={sharing.choices} approved={job.org.approved} join={joinText(modes, isVolunteer(job.compensationMethod))} volunteer={isVolunteer(job.compensationMethod)} />
    </section>
    <section className="section">
      <h2 className="section-title">Why it fits</h2>
      <ul className="divide-y divide-border">
        {reasons2.map((r) => (
          <li key={r.title} className="flex items-start gap-3 py-3">
            {r.kind === "yes" ? (
              <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-fg" />
            ) : (
              <Info aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
            )}
            <span className="min-w-0">
              <span className="block font-semibold text-fg">{r.title}</span>
              <span className="block text-sm text-muted">{r.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-hint">From your verified record and this job&apos;s rules — no hidden score.</p>
    </section>
    </>
  );
}

/** What a worker can do on an open job, in words; null when it hires by invitation only. */
const joinText = (modes: string[], volunteer = false) => {
  const apply = modes.includes("application");
  const claim = modes.includes("instant_claim");
  if (volunteer) return apply && claim ? "sign up or volunteer for a spot" : apply ? "sign up" : claim ? "volunteer for a spot" : null;
  return apply && claim ? "apply or claim a spot" : apply ? "apply" : claim ? "claim a spot" : null;
};

/** "a, b and c" */
const listText = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
 * Before the worker applies, claims or accepts an invitation: what this
 * organization will see once they do (they become a related organization).
 * The same rules as orgProfileView: name, the parts shared with it (with
 * experience as part of hours and history), and the fit answers shared.
 * `kept`: the invitation holds a copy of what was shared when it was sent
 * (invitations from before hiring copies don't).
 */
function WillSee({
  sharing,
  approved,
  invited = false,
  kept = false,
  join = "apply or claim a spot",
  volunteer = false,
}: {
  sharing: SharingChoices;
  approved: boolean;
  invited?: boolean;
  kept?: boolean;
  /** What the worker can do here ("apply", "claim a spot", both), or null for an invitation-only job. */
  join?: string | null;
  /** A volunteer job: signing up never shares political-fit answers (orgHasFitRelationship), and it runs the shifts. */
  volunteer?: boolean;
}) {
  if (!approved) {
    // Its hiring pages still list your name (and any copy it already kept), so say exactly that.
    const now = invited
      ? "Turfcut hasn't approved this organization (or no longer does), so it sees only your name, none of your profile."
      : join
        ? `Turfcut hasn't approved this organization, so if you ${join} it sees only your name, none of your profile.`
        : "Turfcut hasn't approved this organization, so it sees none of your profile.";
    return (
      <p className="text-hint">
        {now} If Turfcut approves it, it sees what you share with organizations you {RELATIONSHIP_PHRASE}.
        {invited && kept ? " The copy it kept when it invited you stays on its record." : ""}{" "}
        <Link href="/profile/sharing" className="link">Who sees what</Link>
      </p>
    );
  }
  const parts = visibleParts(sharing, { kind: "org", approved: true, relationship: true });
  // Experience goes with hours and history, so it's named right there.
  const name = (p: SharePart) => (p === "history" ? "hours and history (with your experience)" : PART_DETAILS[p].label.toLowerCase());
  const seen = SHARE_PARTS.filter((p) => parts[p]).map(name);
  const hidden = SHARE_PARTS.filter((p) => !parts[p]).map(name);
  return (
    <div className="space-y-1.5 text-sm">
      <p className="font-medium text-fg">This organization will see</p>
      <p className="text-muted">
        Your name{seen.length ? `, your ${listText(seen)}` : ""}
        {volunteer ? ", and none of your political-fit answers: signing up to volunteer never shares them. It sees the volunteer shifts it runs." : ", and only the political-fit answers you chose to share."}
        {hidden.length > 0 && ` Not your ${listText(hidden)}: it sees "Not shared" there.`}{" "}
        {invited
          ? kept && "It also kept a copy of what you shared when it invited you; accepting doesn't change that copy."
          : join && `If you ${join}, it keeps a copy of what you share at that moment.`}
      </p>
      <p className="flex flex-wrap gap-x-4">
        <Link href="/profile/sharing" className="link">Change who sees what</Link>
        <Link href="/profile/preview" className="link">See what organizations see</Link>
        <Link href="/profile/preferences" className="link">Political-fit answers</Link>
      </p>
    </div>
  );
}

const SHIFT_LIST = { events: true, validations: true, engagement: { include: { worker: { select: { id: true, displayName: true, profileId: true } }, job: true } } } as const;

function ShiftList({ shifts, showWorker }: { shifts: Array<Parameters<typeof shiftRow>[0]>; showWorker: boolean }) {
  return (
    <ul className="list-card">
      {shifts.map((s) => shiftRow(s, showWorker))}
    </ul>
  );
}

function shiftRow(
  s: { id: string; startsAt: Date; endsAt: Date; status: "SCHEDULED" | "ACTIVE" | "COMPLETED" | "CANCELLED"; stagingLocation: string | null; events: Array<{ type: string; payload: unknown; actorId: string | null; createdAt: Date }>; validations: Array<{ workEventId: string | null; status: "PENDING" | "APPROVED" | "REJECTED" | "FLAGGED"; reason: string | null; createdAt: Date }>; engagement: { worker: { displayName: string }; job: { type: ShiftFacts["workType"] } } },
  showWorker: boolean
) {
  const b = shiftStatusLabel(shiftState({ status: s.status, startsAt: s.startsAt, endsAt: s.endsAt, workType: s.engagement.job.type, events: s.events, validations: s.validations }), { endsAt: s.endsAt, now: new Date() });
  return (
    <li key={s.id}>
      <Link transitionTypes={["nav-forward"]} href={`/shifts/${s.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-surface-2">
        <span className="space-y-0.5">
          {showWorker && <span className="block font-semibold text-fg">{s.engagement.worker.displayName}</span>}
          <span className="block text-muted">
            <LocalTime iso={s.startsAt.toISOString()} /> – <LocalTime iso={s.endsAt.toISOString()} mode="time" from={s.startsAt.toISOString()} />
            {s.stagingLocation ? ` · ${s.stagingLocation}` : ""}
          </span>
        </span>
        <StatusBadge status={b} />
      </Link>
    </li>
  );
}

async function WorkerShifts({ engagementId, workerId, jobId }: { engagementId: string; workerId: string; jobId: string }) {
  const [shifts, offer] = await Promise.all([
    db().shift.findMany({ where: { engagementId }, include: SHIFT_LIST, orderBy: { startsAt: "asc" } }),
    seatsOnOffer(workerId, new Date(), jobId),
  ]);
  const open = offer.get(jobId) ?? 0;
  const seats = open > 0 && (
    <p className="text-sm">
      <Link transitionTypes={["nav-forward"]} href="/shifts#open-shifts" className="link">{open === 1 ? "1 open shift" : `${open} open shifts`} on this job</Link>
      <span className="text-muted"> · take a seat, first come, first served.</span>
    </p>
  );
  return shifts.length ? (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-fg">Your shifts</p>
      <ShiftList shifts={shifts} showWorker={false} />
      {seats}
    </div>
  ) : (
    <div className="space-y-2">
      <p className="text-muted-sm">You&apos;re hired. The organization will schedule your shifts or post open ones to take — they&apos;ll appear here and in My schedule.</p>
      {seats}
    </div>
  );
}

async function OrgPanel({ job, canHire, canEdit, canSchedule, canField, canReadSettings, userId }: { job: JobWithRefs; canHire: boolean; canEdit: boolean; canSchedule: boolean; canField: boolean; canReadSettings: boolean; userId: string }) {
  const blockers = job.status === "DRAFT" || job.status === "PAUSED"
    ? publishBlockerList({ job, jurisdiction: job.jurisdiction, org: job.org })
    : [];
  const engagements = canHire
    ? await db().engagement.findMany({
        where: { jobId: job.id },
        include: { worker: { select: { id: true, displayName: true, closedAt: true } } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const facts = await loadPipelineFacts(engagements.map((e) => e.id));
  const now = new Date();
  const changes = canEdit && job.status !== "DRAFT" ? await loadJobChanges(job.id) : [];
  // A live job can freeze under it without anyone editing it (M10.3): a newer version of its place's rules, or a withdrawn approval.
  const live = job.status === "PUBLISHED" || job.status === "PAUSED";
  const current = live ? await db().jurisdictionProfile.findFirst({ where: { state: job.jurisdiction.state, locality: job.jurisdiction.locality, isCurrent: true }, select: { id: true, rules: true } }) : null;
  const frozen = live ? jobFreezeReasons(job, job.jurisdiction, current, now) : [];
  // The server refuses an offer while hiring is paused (hiringPausedReasons), so the applicants' rows don't show one.
  const hiringPaused = live ? hiringPausedReasons(job.org, job.jurisdiction, now) : [];

  // Where the hiring stands, in the Pipeline's own figures (lib/hiring pipeline): nothing here is a score.
  const stand = canHire && job.status !== "DRAFT"
    ? pipeline([{ id: job.id, title: job.title, status: job.status === "PAUSED" ? "PAUSED" : "PUBLISHED", headcount: job.headcount, startsAt: job.startsAt }], engagements, now)[0]
    : null;

  return (
    <>
      {stand && (
        <section aria-labelledby="job-hiring-heading">
          <h2 id="job-hiring-heading" className="sr-only">Hiring at a glance</h2>
          <dl className="summary-band">
            <div><dt>{stand.applied === 1 ? "application waiting" : "applications waiting"}</dt><dd>{stand.applied}</dd></div>
            <div><dt>{stand.offered === 1 ? "offer out" : "offers out"}</dt><dd>{stand.offered}</dd></div>
            <div><dt>invited</dt><dd>{stand.invited}</dd></div>
            <div><dt>working</dt><dd>{stand.engaged}</dd></div>
            {stand.headcount !== null && <div><dt>filled</dt><dd>{stand.engaged + stand.completed} of {stand.headcount}</dd></div>}
          </dl>
        </section>
      )}
      {job.status !== "DRAFT" && canEdit && (job.status !== "CLOSED" || changes.length > 0) && (
        <section className="section">
          <h2 className="section-title">Terms</h2>
          {job.status !== "CLOSED" && (
            <>
              <JobChangedNotice />
              <Link transitionTypes={["nav-forward"]} href={`/jobs/${job.id}/edit`} className="btn-secondary w-fit">Edit job</Link>
              <details className="text-muted-sm">
                <summary className="cursor-pointer font-semibold text-fg">How edits to a live job work</summary>
                <p className="mt-2">
                  Edits to a live job are recorded and everyone on it is told. After a change to the {materialText()}, hired workers may leave within{" "}
                  {RELEASE_HOURS} hours with no penalty.
                </p>
              </details>
            </>
          )}
          <ChangeList jobId={job.id} viewer="org" changes={changes} />
        </section>
      )}
      {frozen.length > 0 && (
        <section className="section">
          <h2 className="section-title">Frozen</h2>
          <div className="alert-warning space-y-2">
            <p className="font-medium">No new shifts or seats until this job fits the current rules</p>
            <ul className="list-disc space-y-0.5 pl-5">{frozen.map((f) => <li key={f}>{f}</li>)}</ul>
            {canEdit && <Link transitionTypes={["nav-forward"]} href={`/jobs/${job.id}/edit`} className="link">Edit the job to file it under the current rules</Link>}
          </div>
        </section>
      )}
      {(job.status === "DRAFT" || job.status === "PAUSED") && (
        <section className="section">
          <h2 className="section-title">Publishing</h2>
          {blockers.length > 0 ? (
            <PublishBlockers blockers={blockers} canReadSettings={canReadSettings} />
          ) : (
            <p className="text-muted-sm">Every check passes. Publishing re-runs them at that moment.</p>
          )}
          {canEdit && (
            <div className="flex flex-wrap items-start gap-3">
              <ActionButton action={publish} fields={{ jobId: job.id }} label="Publish" pendingLabel="Publishing…" disabled={blockers.length > 0} />
              {job.status === "DRAFT" && <Link transitionTypes={["nav-forward"]} href={`/jobs/${job.id}/edit`} className="btn-secondary">Edit draft</Link>}
            </div>
          )}
        </section>
      )}


      {canHire && job.status !== "DRAFT" && (
        <section className="section">
          <h2 className="section-title">Workers</h2>
          <p className="text-muted-sm">In the order they arrived.</p>
          {engagements.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-title">No one yet</p>
              <p className="empty-state-body">Applications, claims and invitations appear here.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {engagements.map((e) => {
                const f = facts.get(e.id) ?? { events: [], inReview: false, offerExpiresAt: null };
                return (
                  <li key={e.id} className="card space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="flex items-center gap-2 font-medium text-fg">
                        {/* The applicant page (C3.2) shows the live profile only while the worker has a relationship with you (C1). */}
                        <Link transitionTypes={["nav-forward"]} href={`/hiring/${job.id}/people/${e.id}`} className="link">{e.worker.displayName}</Link>
                        <StatusBadge status={engagementStatus(e, f, now)} />
                      </p>
                    </div>
                    <HiringActions
                      jobId={job.id}
                      jobStatus={job.status}
                      engagementId={e.id}
                      status={e.status}
                      inReview={f.inReview}
                      offerExpiresAt={f.offerExpiresAt}
                      inviteExpiresAt={e.inviteExpiresAt}
                      hiringPaused={hiringPaused}
                    />
                    {/* Folded: the list is for acting on people; the record behind each one is a tap away, in full. */}
                    <details className="group">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-link underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">
                        History and what they shared<span className="sr-only">: {e.worker.displayName}</span>
                      </summary>
                      <div className="space-y-3 pt-2">
                        <EngagementHistory events={f.events} />
                        {e.applicationSnapshot ? (
                          <SnapshotView snapshot={e.applicationSnapshot as unknown as HiringSnapshot} />
                        ) : (
                          <p className="text-hint">No snapshot — this engagement predates hiring snapshots.</p>
                        )}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {canSchedule && (job.status === "PUBLISHED" || job.status === "CLOSED") && <ShiftsSection job={job} userId={userId} />}
      {canField && (
        <section className="section">
          <h2 className="section-title">Walkbooks</h2>
          <p className="text-muted-sm">Address lists, cut into numbered walkbooks for the people hired here.</p>
          <Link href={`/jobs/${job.id}/walkbooks`} className="btn-secondary">Open walkbooks</Link>
        </section>
      )}
      {/* Last, and quiet: ending the hiring is not what a manager does most. */}
      {canEdit && (job.status === "PUBLISHED" || job.status === "PAUSED") && (
        <section className="section">
          <h2 className="section-title">Close this job</h2>
          <p className="text-muted-sm">When you&apos;re done hiring. People already hired stay hired, and you can keep scheduling their shifts.</p>
          <ActionButton
            action={closeJobAction}
            fields={{ jobId: job.id }}
            label="Close job"
            pendingLabel="Closing…"
            variant="btn-secondary"
            confirm={{ text: "Close this job? Nobody can apply or be invited afterwards. Open applications, offers and invitations end now, and each worker is told the job closed. It can't be reopened.", label: "Yes, close it" }}
          />
        </section>
      )}
    </>
  );
}

async function ShiftsSection({ job, userId }: { job: JobWithRefs; userId: string }) {
  const [shifts, hired, supervisors, slots] = await Promise.all([
    db().shift.findMany({ where: { engagement: { jobId: job.id } }, include: SHIFT_LIST, orderBy: { startsAt: "asc" } }),
    db().engagement.findMany({
      where: { jobId: job.id, status: { in: ["ACTIVE", "CLAIMED"] }, worker: { closedAt: null } },
      select: { id: true, worker: { select: { id: true, displayName: true } } },
      orderBy: { createdAt: "asc" },
    }),
    listSupervisors(job.orgId),
    loadJobSlots(job.orgId, job.id),
  ]);
  const hiredList = hired.map((e) => ({ engagementId: e.id, name: e.worker.displayName }));
  // Each worker's availability, only where they share it with this organization (C2): a hint, never a gate.
  const shared = await loadSharedAvailabilities(hired.map((e) => e.worker.id), job.orgId);
  const today = new Date().toISOString().slice(0, 10);
  const schedulable = hired.map((e) => {
    const a = shared.get(e.worker.id) ?? "withheld";
    // The browser gets only what the outside-hours hint needs: the usual week and dates still to come (the note shows in the statement).
    const hint = a === "withheld" ? null : { ...withoutPastDates(a, today), note: null };
    return { engagementId: e.id, name: e.worker.displayName, availability: hint, view: a === "withheld" ? ("withheld" as const) : orgAvailabilityView(a, true, today) };
  });
  const labels = supervisors.map((p) => ({
    id: p.id,
    label: p.id === userId ? "You" : `${p.role === "OWNER" ? "Owner" : "Supervisor"} · ${p.id.slice(0, 8)}`,
  }));
  return (
    <section className="section">
      <h2 className="section-title">Shifts</h2>
      {shifts.length > 0 ? (
        <ShiftList shifts={shifts} showWorker />
      ) : (
        <p className="text-muted-sm">No shifts yet.</p>
      )}
      {hired.length > 0 ? (
        <details className="group">
          <summary className="btn-secondary cursor-pointer list-none [&::-webkit-details-marker]:hidden">Schedule a shift</summary>
          <div className="mt-3">
            <ScheduleShiftForm jobId={job.id} workers={schedulable} supervisors={labels} launch={readLaunch(job.launch)} />
          </div>
        </details>
      ) : (
        <p className="text-hint">Accept a worker first — only hired workers can be scheduled.</p>
      )}
      <h3 className="pt-4 text-base font-bold text-fg">Open shifts</h3>
      <p className="text-muted-sm">People hired here take a seat, first come, first served.</p>
      <OpenShifts slots={slots} hired={hiredList} now={new Date()} />
      <details className="group">
        <summary className="btn-secondary cursor-pointer list-none [&::-webkit-details-marker]:hidden">Post an open shift</summary>
        <div className="mt-3">
          <ScheduleShiftForm jobId={job.id} workers={[]} supervisors={labels} launch={readLaunch(job.launch)} variant="slot" />
        </div>
      </details>
    </section>
  );
}
