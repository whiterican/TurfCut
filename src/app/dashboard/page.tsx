import { StatusChip } from "@/components/StatusBadge";
import { getAuthUser, requireAuth } from "@/lib/auth";
import { pendingInvitesFor } from "@/lib/members-data";
import { ActionButton } from "@/components/ActionButton";
import { acceptOrgInvite } from "./actions";
import { db } from "@/lib/db";
import { ACCEPTED_STATUSES } from "@/lib/engagements";
import { openJobsEndAfter, payShort, payText } from "@/lib/jobs";
import { loadFeed } from "@/lib/jobs-data";
import { JobRow } from "@/components/JobRow";
import { LocalTime } from "@/components/LocalTime";
import { RelativeDay } from "@/components/RelativeDay";
import { TodayDate } from "@/components/TodayDate";
import { ShiftDayList } from "@/components/ShiftDayList";
import Link from "next/link";
import { redirect } from "next/navigation";
import { NO_ACCESS_PARAM, withNoAccess } from "@/lib/no-access";
import { workerPayTotals } from "@/lib/pay-data";
import { OfflineBrief } from "@/components/OfflineBrief";
import { briefPaths } from "@/lib/offline-brief-data";
import { approvedPhrase, money, payoutCta, payoutReadiness } from "@/lib/pay";
import { stripeProvider } from "@/lib/payout-provider";
import { PayoutSetupCta } from "@/components/PayoutSetupCta";
import { cookies } from "next/headers";
import { loadSharing } from "@/lib/sharing-data";
import { noteDismissedBy, RELATIONSHIP_PHRASE, SHARING_NOTE_COOKIE } from "@/lib/sharing";
import { DismissibleNote } from "@/components/DismissibleNote";
import { loadCredentials } from "@/lib/credentials-data";
import { credentialName, expiryReminder, expiryState, expiryToday } from "@/lib/credentials";
import { dismissSharingNote } from "./actions";
import { campaignsOn, newFeedCount } from "@/lib/campaign-follow-data";
import { FEED_SEEN_COOKIE, feedBadge, feedSeenAt } from "@/lib/campaign-follow";
import { mediaUrl } from "@/lib/campaign-media";
import { VerifiedMark } from "@/components/campaign/VerifiedMark";
import { loadLatestPreference } from "@/lib/political-fit-data";
import type { VisibilityMode } from "@/lib/political-fit";
import { seatsOnOffer } from "@/lib/shift-slots-data";
import { landingFor } from "@/lib/nav";
import { roleName } from "@/lib/org-roles";
import type { Role } from "@/lib/auth";
import { Masthead } from "@/components/Masthead";
import { ListPage } from "@/components/layout/Page";
import { ChevronRight, Clock, MapPin, Phone } from "lucide-react";
import { Elapsed } from "@/components/Elapsed";
import { NotificationsBell } from "@/components/NotificationsBell";
import { cache } from "react";
import { laterShifts, nextShiftAction, phoneHref, pickHero } from "@/lib/home-hero";
import { missingCredentials } from "@/lib/job-credentials";
import { readSupportContacts } from "@/lib/jobs";

const ROLE_LABELS: Record<string, string> = {
  WORKER: "Field worker",
  OWNER: "Organization owner",
  RECRUITER: "Recruiter",
  COMPLIANCE: "Compliance",
  SUPERVISOR: "Supervisor",
  FINANCE: "Finance",
  PUBLISHER: "Publisher",
};

function NavCard({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <Link href={href} className="card group block transition hover:border-[var(--border-strong)]">
      <p className="flex items-center justify-between font-semibold text-fg">
        {title}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
      </p>
      <p className="text-muted-sm mt-1">{body}</p>
    </Link>
  );
}

/**
 * The worker's shifts as Home needs them, read once per request and shared by
 * the hero and "Coming up" (lib/home-hero decides which shows where): the
 * shift under way, the latest one still checked in after its end, and the
 * next four scheduled ones.
 */
const homeShifts = cache(async (workerId: string) => {
  const now = new Date();
  const mine = { engagement: { workerId } };
  // What the hero needs to say whether the worker is ready (M2): the job's credential needs and who to call.
  const job = {
    engagement: {
      select: {
        job: {
          select: {
            title: true, type: true, compensationMethod: true, payRateCents: true, org: { select: { name: true } },
            requirements: true, geography: true, providesTraining: true, supportContacts: true, jurisdiction: { select: { rules: true } },
          },
        },
      },
    },
  };
  const [live, overdue, scheduled] = await Promise.all([
    db().shift.findFirst({
      where: { ...mine, status: { not: "CANCELLED" }, checkInAt: { not: null }, checkOutAt: null, endsAt: { gte: now } },
      select: { id: true, startsAt: true, endsAt: true, stagingLocation: true, status: true, checkInAt: true, checkOutAt: true, ...job },
      orderBy: [{ checkInAt: "desc" }, { id: "asc" }],
    }),
    // Still checked in after its end: the server has no check-out, so it is neither
    // live nor "next" (C2: the words say what the server has; a check-out queued on
    // the phone shows on the shift page).
    db().shift.findFirst({
      where: { ...mine, status: "ACTIVE", checkInAt: { not: null }, checkOutAt: null, endsAt: { lt: now } },
      select: { id: true, endsAt: true, engagement: { select: { job: { select: { title: true } } } } },
      orderBy: [{ endsAt: "desc" }, { id: "asc" }],
    }),
    db().shift.findMany({
      where: { ...mine, status: { not: "CANCELLED" }, endsAt: { gte: now }, checkOutAt: null, checkInAt: null },
      select: { id: true, startsAt: true, endsAt: true, stagingLocation: true, status: true, checkInAt: true, checkOutAt: true, ...job },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: 4,
    }),
  ]);
  return { live, overdue, scheduled, hero: pickHero(live, overdue, scheduled[0] ?? null) };
});

/**
 * The next few real shifts after the one in the hero (Today, #78), up to
 * three. Not started yet, so each is "Scheduled"; cancelled shifts aren't
 * listed. Grouped by the viewer's day.
 */
async function LaterShifts({ workerId }: { workerId: string }) {
  const { scheduled, hero } = await homeShifts(workerId);
  const rest = laterShifts(scheduled, hero);
  if (rest.length === 0) return null;
  return (
    <section className="section">
      <div className="section-head">
        <h2 className="section-title">Coming up</h2>
        <Link transitionTypes={["nav-forward"]} href="/shifts" className="row-link">
          All shifts
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>
      </div>
      <ShiftDayList
        shifts={rest.map((s) => ({
          id: s.id,
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
          title: s.engagement.job.title,
          org: s.engagement.job.org.name,
          staging: s.stagingLocation,
          status: { label: "Scheduled", state: "pending" },
        }))}
      />
    </section>
  );
}

/** A shift still checked in after its end: the words and the way to fix it (#111: never "on task" once the shift has ended). */
function OverdueShift({ shift, compact }: { shift: { id: string; endsAt: Date; engagement: { job: { title: string } } }; compact?: boolean }) {
  const how = "Check out, or ask your organizer to fix the end time. Pay counts verified time only.";
  return (
    <section className="work-card space-y-3" aria-label="Shift without a check-out">
      <div className="flex items-start justify-between gap-3">
        <p className="t-section text-fg">{shift.engagement.job.title}</p>
        <StatusChip state="overdue" label="No check-out received" />
      </div>
      <p className="text-sm text-muted">
        Was due to end <LocalTime iso={shift.endsAt.toISOString()} />. {how}
      </p>
      <Link transitionTypes={["nav-forward"]} href={`/shifts/${shift.id}`} className={compact ? "btn-secondary w-full" : "btn-primary btn-lg w-full"}>Open shift</Link>
    </section>
  );
}

/**
 * The day's work (#111, screen 5), on a white surface with one Forest action:
 * a live shift (its facts from the real check-in, "Open field day"), the next
 * shift ("View shift details"), a shift without a check-out ("Open shift"), or
 * nothing scheduled ("Find Jobs"). pickHero decides which; nothing here
 * invents stops, addresses or counts.
 */
async function WorkerHero({ workerId }: { workerId: string }) {
  const now = new Date();
  const { live, overdue, scheduled, hero } = await homeShifts(workerId);
  if (hero.kind === "overdue" && overdue) return <OverdueShift shift={overdue} />;
  const shift = hero.kind === "live" ? live : hero.kind === "next" ? scheduled[0] : null;
  if (shift) {
    const isLive = hero.kind === "live";
    const job = shift.engagement.job;
    return (
      <>
        {isLive && overdue && <OverdueShift shift={overdue} compact />}
        <section className="work-card space-y-4" aria-label={isLive ? "Active shift" : "Next shift"}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="t-headline text-fg">{isLive ? "Active shift" : "Next shift"}</h2>
            {isLive ? (
              <StatusChip state="live" label="On shift" />
            ) : (
              <p className="text-sm font-medium text-muted">
                <RelativeDay iso={shift.startsAt.toISOString()} pastPrefix="started" /><LocalTime iso={shift.startsAt.toISOString()} mode="date" />
              </p>
            )}
          </div>
          <div className="space-y-1">
            <p className="t-section text-fg">{job.title}</p>
            <p className="flex items-center gap-2 text-sm text-muted"><Clock aria-hidden className="size-4 shrink-0" /><LocalTime iso={shift.startsAt.toISOString()} mode="time" /> – <LocalTime iso={shift.endsAt.toISOString()} mode="time" from={shift.startsAt.toISOString()} /></p>
            {shift.stagingLocation && <p className="flex items-center gap-2 text-sm text-muted"><MapPin aria-hidden className="size-4 shrink-0" />{shift.stagingLocation}</p>}
          </div>
          <dl className="work-facts">
            {isLive && shift.checkInAt ? (
              <div><dt className="work-fact-label order-2">Elapsed since check-in</dt><dd className="work-fact-figure"><Elapsed sinceIso={shift.checkInAt.toISOString()} /></dd></div>
            ) : (
              <div><dt className="work-fact-label order-2">Starts</dt><dd className="work-fact-figure"><LocalTime iso={shift.startsAt.toISOString()} mode="time" /></dd></div>
            )}
            <div><dt className="work-fact-label order-2">{isLive ? "Checked in" : "Ends"}</dt><dd className="work-fact-figure"><LocalTime iso={(isLive && shift.checkInAt ? shift.checkInAt : shift.endsAt).toISOString()} mode="time" /></dd></div>
            <div><dt className="work-fact-label order-2">Gross rate</dt><dd className="work-fact-figure">{payShort(job.compensationMethod, job.payRateCents, job.type)}</dd></div>
          </dl>
          <Readiness workerId={workerId} shift={shift} isLive={isLive} />
          <Link transitionTypes={["nav-forward"]} href={`/shifts/${shift.id}`} className="btn-primary btn-lg w-full">{isLive ? "Open field day" : nextShiftAction(shift.startsAt, now).label}</Link>
          <p className="text-xs text-subtle">{job.org.name}{isLive ? " · time since check-in, not verified pay time" : ""}</p>
        </section>
      </>
    );
  }
  const next = await db().engagement.findFirst({
    where: { workerId, status: { in: ACCEPTED_STATUSES }, job: { endsAt: { gt: openJobsEndAfter(now) } } },
    include: { job: { select: { id: true, title: true, startsAt: true, compensationMethod: true, payRateCents: true } } },
    orderBy: { job: { startsAt: "asc" } },
  });
  if (!next) {
    return (
      <section className="work-card space-y-3" aria-label="Nothing scheduled">
        <h2 className="t-headline text-fg">Nothing scheduled</h2>
        <Link transitionTypes={["nav-forward"]} href="/jobs" className="btn-primary btn-lg w-full">Find Jobs</Link>
      </section>
    );
  }
  return (
    <section className="work-card space-y-3" aria-label="Your next job">
      {/* Relative status, never a bare date: "starts tomorrow", "started 2 days ago" (the date follows). */}
      <p className="text-sm font-medium text-muted">
        {!next.job.startsAt ? (
          "Your next job"
        ) : next.job.startsAt <= now ? (
          <>Your job · started <RelativeDay iso={next.job.startsAt.toISOString()} /><LocalTime iso={next.job.startsAt.toISOString()} mode="date" /></>
        ) : (
          <>Your next job · starts <RelativeDay iso={next.job.startsAt.toISOString()} /><LocalTime iso={next.job.startsAt.toISOString()} mode="date" /></>
        )}
      </p>
      <h2 className="t-headline text-fg">{next.job.title}</h2>
      <p className="text-sm text-muted">{payText(next.job.compensationMethod, next.job.payRateCents)} · the organization schedules your shifts; they&apos;ll appear here.</p>
      <Link transitionTypes={["nav-forward"]} href={`/jobs/${next.job.id}`} className="btn-secondary w-full">View job</Link>
    </section>
  );
}

type HeroShift = NonNullable<Awaited<ReturnType<typeof homeShifts>>["live"]>;

/**
 * Before you go (M2): whether the worker's credentials for this job are still current on the shift's day, and who
 * to call in an emergency. Only what the job asks for and the organization wrote; nothing is inferred. Credentials
 * were checked at hiring; this catches one that expires or is removed before the shift. A shift under way shows
 * only the contact: it's too late to fix a credential, and the shift page says what to do.
 */
async function Readiness({ workerId, shift, isLive }: { workerId: string; shift: HeroShift; isLive: boolean }) {
  const job = shift.engagement.job;
  const contacts = readSupportContacts(job.supportContacts);
  let missing: string[] = [];
  let needsAny = false;
  if (!isLive) {
    const geo = job.geography && typeof job.geography === "object" ? (job.geography as Record<string, unknown>) : {};
    const facts = { type: job.type, requirements: job.requirements, jurisdictionRules: job.jurisdiction.rules, state: typeof geo.state === "string" ? geo.state : null, providesTraining: job.providesTraining };
    needsAny = missingCredentials(facts, [], shift.startsAt).length > 0;
    if (needsAny) {
      const wallet = await db().workerCredential.findMany({
        where: { workerId },
        select: { id: true, kind: true, label: true, state: true, expiresOn: true, supersedesId: true, removed: true, createdAt: true },
      });
      // Counted on the shift's own day, so one that lapses before then shows now.
      missing = missingCredentials(facts, wallet, shift.startsAt);
    }
  }
  if (!needsAny && !contacts) return null;
  const tel = contacts && phoneHref(contacts.emergency);
  return (
    <section aria-label="Before you go" className="space-y-2 border-t border-[var(--border)] pt-3">
      <h3 className="label">Before you go</h3>
      <ul className="space-y-2 text-sm">
        {needsAny && (
          <li className={missing.length ? "text-danger-msg" : "text-fg"}>
            {missing.length ? (
              <>
                Missing or expired by this shift: {missing.join(", ")}.{" "}
                <Link href="/profile/credentials" className="link">Update credentials</Link>
              </>
            ) : (
              "Your credentials for this job are current through this shift."
            )}
          </li>
        )}
        {contacts && (
          <li className="flex items-center justify-between gap-3 text-fg">
            <span className="min-w-0 break-words">
              <span className="text-muted">Emergencies:</span> {contacts.emergency}
            </span>
            {tel && (
              <a href={tel} className="btn-secondary btn-sm min-h-11 shrink-0" aria-label={`Call for emergencies: ${contacts.emergency}`}>
                <Phone aria-hidden className="btn-icon" />
                Call
              </a>
            )}
          </li>
        )}
      </ul>
    </section>
  );
}

/** Open shifts on jobs the worker is hired on (M8.2): a pointer to Shifts, not a list. */
async function OpenSeats({ workerId }: { workerId: string }) {
  const n = [...(await seatsOnOffer(workerId)).values()].reduce((a, b) => a + b, 0);
  if (!n) return null;
  return (
    <Link transitionTypes={["nav-forward"]} href="/shifts#open-shifts" className="card flex items-center justify-between gap-3 transition hover:border-[var(--border-strong)]">
      <span className="min-w-0">
        <span className="block font-bold text-fg">{n === 1 ? "1 open shift" : `${n} open shifts`} on your jobs</span>
        <span className="text-muted-sm block">First come, first served. Take a seat under Jobs › My schedule.</span>
      </span>
      <span className="tag-accent">Open</span>
    </Link>
  );
}

/**
 * Note: workers choose who sees what. Gone once the worker saves a choice
 * under today's wording, or dismisses it for themselves on this device; a
 * new wording brings it back (SHARING_TEXT_VERSION).
 */
async function SharingNote({ workerId }: { workerId: string }) {
  if (noteDismissedBy((await cookies()).get(SHARING_NOTE_COOKIE)?.value, workerId)) return null;
  const sharing = await loadSharing(workerId);
  if (sharing.current) return null;
  const never = sharing.version === null;
  return (
    <DismissibleNote action={dismissSharingNote} title={never ? "You choose who sees what" : "Check who sees what"}>
      <p className="text-muted-sm">
        {never
          ? `Choose who sees your profile and whether organizations can find you. Until you do, organizations you ${RELATIONSHIP_PHRASE} see it, and nobody can find you.`
          : "We've updated how we explain who sees what. Your choices are unchanged; please confirm them. If you let organizations find you, they can't until you confirm."}
      </p>
      <Link transitionTypes={["nav-forward"]} href="/profile/setup" className="btn-secondary btn-sm">{never ? "Set it up (4 short steps)" : "Check your choices"}</Link>
    </DismissibleNote>
  );
}

/**
 * Credentials that expire within 30 days, or have expired (C2.5). From 30
 * days out it's a reminder; within 7 days, or once expired, it says so plainly.
 */
async function CredentialReminder({ workerId }: { workerId: string }) {
  const today = expiryToday();
  const due = (await loadCredentials(workerId))
    .map((c) => ({ c, when: expiryReminder(c.expiresOn, today), state: expiryState(c.expiresOn, today) }))
    .filter((x) => x.when !== null);
  if (!due.length) return null;
  return (
    <section className={`card space-y-2 ${due.some((x) => x.when !== "30") ? "border-[var(--danger)]" : ""}`} aria-label="Credentials to renew">
      <p className="font-semibold text-fg">
        {due.some((x) => x.when === "expired") ? "Expired: renew before you work" : due.some((x) => x.when === "7") ? "Renew this week" : due.length === 1 ? "A credential needs renewing soon" : "Credentials need renewing soon"}
      </p>
      <ul className="space-y-1 text-sm">
        {due.map(({ c, state }) => (
          <li key={c.id} className="text-fg">
            {credentialName(c)}:{" "}
            {state.kind === "expired"
              ? `expired ${state.days === 1 ? "yesterday" : `${state.days} days ago`}`
              : state.kind === "soon"
                ? state.days === 0 ? "expires today" : `expires in ${state.days} ${state.days === 1 ? "day" : "days"}`
                : ""}
            {/* The date itself too: "today" is counted in the furthest-west US time (expiryToday). */}
            {c.expiresOn && ` (${c.expiresOn.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })})`}
          </li>
        ))}
      </ul>
      <Link transitionTypes={["nav-forward"]} href="/profile/credentials" className="link text-sm">Update credentials</Link>
    </section>
  );
}

/** The campaigns the worker is on (S2): a strip of their pages, and the way to the feed. Nothing here ranks anything. (The "new" count keys on a cookie on this device, so it's per device, not per account.) */
async function CampaignsOn({ workerId }: { workerId: string }) {
  const seen = feedSeenAt((await cookies()).get(FEED_SEEN_COOKIE)?.value, new Date());
  const [campaigns, fresh] = await Promise.all([campaignsOn(workerId), newFeedCount(workerId, seen)]);
  if (campaigns.length === 0 && fresh === 0) return null;
  return (
    <section className="section" aria-labelledby="campaigns-on">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="campaigns-on" className="section-title">{campaigns.length ? "Campaigns you're on" : "Your campaigns"}</h2>
        <Link href="/feed" className="text-sm font-medium text-muted hover:text-fg">{feedBadge(fresh)}</Link>
      </div>
      <ul className="flex gap-2 overflow-x-auto pb-1">
        {campaigns.map((c) => {
          const avatar = mediaUrl(c.avatarKey);
          return (
            <li key={c.id} className="shrink-0">
              <Link href={`/c/${c.handle}`} className="card flex items-center gap-2 px-3 py-2 text-sm font-medium text-fg">
                {avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a public storage URL; no optimizer route for it
                  <img src={avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : (
                  <span aria-hidden className="h-6 w-6 rounded-full bg-surface-2" />
                )}
                {c.displayName}
                {c.verifiedAt && <VerifiedMark compact />}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Saves today's and the next two days' shift pages on the phone (offline brief). */
async function WorkerBrief({ workerId, userId }: { workerId: string; userId: string }) {
  return <OfflineBrief userId={userId} paths={await briefPaths(workerId)} />;
}

/** The worker's pay at a glance (their own totals only). */
async function EarningsCard({ workerId }: { workerId: string }) {
  const [t, me] = await Promise.all([workerPayTotals(workerId), db().worker.findUnique({ where: { id: workerId }, select: { payoutsEnabled: true, stripeAccountId: true } })]);
  // Approved money is "on the way" only once this worker can receive it (P0, same words as Earnings).
  const readiness = payoutReadiness(stripeProvider().configured(), me?.payoutsEnabled);
  const parts = [
    `${money(t.paid)} paid`,
    t.onTheWay ? `${money(t.onTheWay)} ${approvedPhrase(readiness)}` : null,
    t.awaiting ? `${money(t.awaiting)} awaiting approval` : null,
    t.stopped ? `${money(t.stopped)} on hold or disputed` : null,
  ].filter(Boolean);
  const any = t.paid || t.onTheWay || t.awaiting || t.stopped;
  // Approved pay blocked on payout setup: the card says so and carries the way to fix it (P0: "Set up payout"
  // wherever payout is blocked). A button can't sit inside the NavCard link, so the card opens up: title link, words, action.
  if (t.onTheWay > 0 && payoutCta(readiness, !!me?.stripeAccountId)) {
    return (
      <section className="card space-y-3">
        {/* Title and words stay one link (the same tap area as NavCard); only the action sits outside it. */}
        <Link href="/earnings" className="group block">
          <p className="flex items-center justify-between font-semibold text-fg">
            Earnings
            <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
          </p>
          <p className="text-muted-sm mt-1">{parts.join(" · ")}</p>
        </Link>
        <PayoutSetupCta readiness={readiness} stripeAccountId={me?.stripeAccountId} />
      </section>
    );
  }
  return <NavCard href="/earnings" title="Earnings" body={any ? parts.join(" · ") : "Pay appears here once a shift is approved."} />;
}

/** What's on hold until the worker reconfirms, by their own choice (Private never shows or uses anything). */
const PAUSED: Record<VisibilityMode, string> = {
  PRIVATE: "Your answers stay private. Reconfirm to keep them on record.",
  MATCHING_ONLY: "Until you reconfirm, they aren't used to keep you out of work you've ruled out.",
  APPLIED_TO: "Until you reconfirm, they aren't shown to organizations or used to keep you out of work you've ruled out.",
  APPROVED_RECRUITERS: "Until you reconfirm, they aren't used to keep you out of work you've ruled out.",
};

/**
 * Political-fit answers that need reconfirming (the wording changed) or have
 * expired authorize nothing: they're neither shown nor used to keep the worker
 * out of work they ruled out. Profile says so; Today asks.
 */
async function FitReconfirm({ workerId }: { workerId: string }) {
  const fit = await loadLatestPreference(workerId);
  if (!fit || fit.status.state === "current") return null;
  return (
    <section className="card space-y-2" aria-label="Political-fit answers">
      <p className="font-semibold text-fg">
        {fit.status.state === "expired" ? "Your political-fit answers have expired" : "Check your political-fit answers"}
      </p>
      <p className="text-muted-sm">
        {fit.status.state === "expired"
          ? "They reached the expiry you chose."
          : fit.visibilityMode === "APPLIED_TO"
            ? "We've changed how we describe who sees them: claiming a spot counts, as applying does."
            : "We've updated how we describe these choices."}{" "}
        {PAUSED[fit.visibilityMode]}
      </p>
      <Link href="/profile/preferences" className="btn-secondary btn-sm">Review and reconfirm</Link>
    </section>
  );
}

/** Open jobs, soonest first (screen mockups' "Best matches", without a ranking). */
async function OpenJobs({ workerId }: { workerId: string }) {
  const [{ jobs }, mine] = await Promise.all([
    loadFeed(workerId),
    db().engagement.findMany({ where: { workerId }, select: { jobId: true } }),
  ]);
  const engaged = new Set(mine.map((e) => e.jobId));
  const open = jobs.filter((j) => !engaged.has(j.id)).slice(0, 3);
  return (
    <section className="section">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="section-title">Open jobs</h2>
        <Link href="/jobs" className="text-sm font-medium text-muted hover:text-fg">View all</Link>
      </div>
      {open.length === 0 ? (
        <p className="text-muted-sm">No open jobs right now. New ones show up here first.</p>
      ) : (
        <ul className="list-card">
          {open.map((j) => (
            <li key={j.id}>
              <JobRow j={j} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A removed member: what happened, and any invite they can choose to accept. */
async function Detached() {
  const user = await getAuthUser();
  const invites = user ? await pendingInvitesFor(user) : [];
  return (
    <div className="space-y-4">
      <div className="empty-state">
        <p className="empty-state-title">You&apos;re no longer part of an organization</p>
        <p className="empty-state-body">
          An owner removed this login from their organization. Everything you did there stays on record.
          {invites.length === 0 && " If an owner invites you, the invite appears here."}
        </p>
      </div>
      {invites.length > 0 && (
        <ul className="list-card">
          {invites.map((i) => (
            <li key={i.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="font-medium text-fg">{i.org.name} invited you as {roleName({ role: i.role as Role, roleName: i.orgRole?.name }, ROLE_LABELS)}</p>
                <p className="text-muted-sm">Open until {i.expiresAt.toISOString().slice(0, 10)}. Nothing changes unless you accept.</p>
              </div>
              <ActionButton action={acceptOrgInvite} fields={{ inviteId: i.id }} label="Accept" pendingLabel="Joining…" variant="btn-secondary" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireAuth();
  // Organization roles live on the Desk (C1.3); workers and removed members stay here.
  if (session.role !== "WORKER" && session.orgId) {
    // A member whose role has no Desk (a role saved before every role got one) lands on the first page their role reaches, never back here.
    // A guard's "no access" flag rides along, so the page they land on says why.
    const landing = landingFor(session.role, session.grants, session.staff);
    redirect((await searchParams)[NO_ACCESS_PARAM] === "1" ? withNoAccess(landing) : landing);
  }

  const isWorker = session.role === "WORKER" && !!session.workerId;

  // Home is a ListPage (redesign §5): the day's work in the main column, and beside it from 1024
  // (below it on a phone) the pay summary, the worker's own choices and their campaigns.
  const head = isWorker ? (
    // Today is the day, not a greeting: the date under the title, no name or email (D1b).
    <Masthead title="Today" meta={<TodayDate />}><NotificationsBell /></Masthead>
  ) : (
    <Masthead title="Your account" meta={[roleName(session, ROLE_LABELS), session.email].filter(Boolean).join(" · ")} />
  );
  if (!isWorker) {
    return (
      <ListPage head={head}>
        {session.role !== "WORKER" ? (
          <Detached />
        ) : (
          <div className="empty-state">
            <p className="empty-state-title">Nothing here yet</p>
            <p className="empty-state-body">This login isn&apos;t linked to a worker profile or an organization yet.</p>
          </div>
        )}
      </ListPage>
    );
  }
  const workerId = session.workerId!;
  return (
    <ListPage
      head={head}
      panelLabel="Your summary"
      aside={
        <>
          <EarningsCard workerId={workerId} />
          <SharingNote workerId={workerId} />
          <CampaignsOn workerId={workerId} />
          <NavCard href="/guide" title="Guide" body="How jobs, shifts, pay and privacy work." />
        </>
      }
    >
      <WorkerBrief workerId={workerId} userId={session.userId} />
      <WorkerHero workerId={workerId} />
      {/* Consent that lapsed is time-sensitive: it stays in the main column, not after the jobs on a phone. */}
      <FitReconfirm workerId={workerId} />
      <CredentialReminder workerId={workerId} />
      <LaterShifts workerId={workerId} />
      <OpenSeats workerId={workerId} />
      <OpenJobs workerId={workerId} />
    </ListPage>
  );
}
