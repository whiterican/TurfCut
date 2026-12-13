import Link from "next/link";
import { requireWorker } from "@/lib/worker-session";
import { loadSharing } from "@/lib/sharing-data";
import { loadAvailability } from "@/lib/availability-data";
import { loadCredentials } from "@/lib/credentials-data";
import { PART_DETAILS, SETUP_COPY, SHARE_GROUPS, SHARING_COPY, SHARING_TEXT_VERSION } from "@/lib/sharing";
import { availabilitySummary, isEmptyAvailability } from "@/lib/availability";
import { credentialName } from "@/lib/credentials";
import { SETUP_STEPS, setupOrigin, setupStep } from "@/lib/setup-flow";
import { PendingButton } from "@/components/PendingButton";
import { confirmSharing, skipSetup } from "./actions";
import { ReadingPage } from "@/components/layout/Page";

// The words come from SETUP_COPY, pinned to SHARING_TEXT_VERSION (sharing-copy.test.ts): Done records the choices under them.
const SHORT = SETUP_COPY.audienceShort;
const WORK = SETUP_COPY.workWords;
const ERRORS: Record<string, string> = {
  stale: "Your choices changed since this page opened (perhaps in another window). Check them, then press Done again.",
  reworded: "How Turfcut explains who sees what changed while you were going through these steps. Here they are again as they read now.",
  invalid: "Your saved choices need a fix before they can be confirmed. Open Who sees what to fix them.",
};

/**
 * First-run setup (C2.6): four short steps, each with the current state and
 * a link to change it. It shows everything Who sees what covers (each part's
 * contents, being found and for what work), since Done records the choices
 * under the sharing wording. Skippable at any point; skipping keeps them.
 */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string; from?: string; error?: string; tv?: string }> }) {
  const { workerId } = await requireWorker();
  const sp = await searchParams;
  const n = setupStep(sp.step);
  const from = setupOrigin(sp.from);
  // Own keys only: ?error=constructor must not reach the page as a function.
  const errorKey = typeof sp.error === "string" && Object.hasOwn(ERRORS, sp.error) ? sp.error : undefined;
  // A wording change restarts the steps (shown on step 1); the others belong to Done.
  const error = errorKey && n === (errorKey === "reworded" ? 1 : SETUP_STEPS.length) ? ERRORS[errorKey] : undefined;
  // The wording the steps were first shown under, carried from step 1 to Done: Done is refused if it changed on the way.
  const tv = n > 1 && typeof sp.tv === "string" && sp.tv ? sp.tv : SHARING_TEXT_VERSION;
  const [sharing, avail, creds] = await Promise.all([loadSharing(workerId), loadAvailability(workerId), loadCredentials(workerId)]);
  const c = sharing.choices;
  const today = new Date().toISOString().slice(0, 10);
  const step = (k: number) => `/profile/setup?step=${k}${from === "profile" ? "&from=profile" : ""}&tv=${encodeURIComponent(tv)}`;

  return (
    <ReadingPage gap={6}>
      <header className="space-y-2">
        <p className="eyebrow">Step {n} of {SETUP_STEPS.length}</p>
        <h1 className="page-title">{SETUP_STEPS[n - 1]}</h1>
        <ol className="flex gap-1.5" aria-label="Progress">
          {SETUP_STEPS.map((s, i) => (
            <li key={s} aria-current={i === n - 1 ? "step" : undefined} className={`h-1.5 flex-1 rounded-full ${i < n ? "bg-[var(--focus)]" : "bg-surface-2"}`}>
              <span className="sr-only">{s}{i < n - 1 ? " (seen)" : i === n - 1 ? " (this step)" : ""}</span>
            </li>
          ))}
        </ol>
      </header>

      <section className="card space-y-3">
        {n === 1 && (
          <>
            <p className="text-muted-sm">{SETUP_COPY.scorecardIntro}</p>
            <ul className="space-y-3">
              {SHARE_GROUPS.map((g) => (
                <li key={g} className="space-y-0.5 text-sm">
                  <span className="flex flex-wrap justify-between gap-x-4">
                    <span className="text-fg">{PART_DETAILS[g].label}</span>
                    <span className="text-muted">{SHORT[c.audiences[g]]}</span>
                  </span>
                  <span className="text-hint block">{PART_DETAILS[g].covers}</span>
                </li>
              ))}
            </ul>
            {/* Volunteer work is apart from the scorecard, with its own audience (VOLUNTEERS.md slice 5). */}
            <ul className="space-y-3">
              <li className="space-y-0.5 text-sm">
                <span className="flex flex-wrap justify-between gap-x-4">
                  <span className="text-fg">{PART_DETAILS.volunteer.label}</span>
                  <span className="text-muted">{SHORT[c.audiences.volunteer]}</span>
                </span>
                <span className="text-hint block">{SETUP_COPY.volunteerIntro(PART_DETAILS.volunteer.covers)}</span>
              </li>
            </ul>
            {/* Done records the choices under the sharing wording, so the words that widen "apply to" are shown here too. */}
            <p className="text-hint">{SHARING_COPY.volunteerHint}</p>
            <Link href="/profile/sharing" className="link text-sm">Change who sees what</Link>
          </>
        )}
        {n === 2 && (
          <>
            <p className="text-muted-sm">{SETUP_COPY.availabilityIntro(PART_DETAILS.availability.covers)}</p>
            <p className="text-muted-sm">{SETUP_COPY.seenBy(SHORT[c.audiences.availability])}</p>
            <p className="text-sm text-fg">{isEmptyAvailability(avail.availability) ? "Not set yet." : availabilitySummary(avail.availability, today).usual ?? "Only specific dates set."}</p>
            <Link href="/profile/availability" className="link text-sm">{isEmptyAvailability(avail.availability) ? "Set your availability" : "Change availability"}</Link>
          </>
        )}
        {n === 3 && (
          <>
            <p className="text-muted-sm">{SETUP_COPY.credentialsIntro(PART_DETAILS.credentials.covers)}</p>
            <p className="text-muted-sm">{SETUP_COPY.seenBy(SHORT[c.audiences.credentials])}</p>
            <p className="text-sm text-fg">{creds.length ? creds.map(credentialName).join(", ") : "None added yet."}</p>
            <Link href="/profile/credentials" className="link text-sm">{creds.length ? "Manage credentials" : "Add a credential"}</Link>
          </>
        )}
        {n === 4 && (
          <>
            <p className="text-muted-sm">{SETUP_COPY.findableIntro}</p>
            <p className="text-sm text-fg">
              {c.findable ? SETUP_COPY.findableOn(c.workTypes.map((t) => WORK[t]).join(" and "), c.travelMiles, c.homeArea) : SETUP_COPY.findableOff}
            </p>
            <Link href="/profile/sharing" className="link text-sm">Change</Link>
          </>
        )}
      </section>

      {error && (
        <p role="alert" className="alert-warning">
          {error} {sp.error === "invalid" && <Link href="/profile/sharing" className="link">Who sees what</Link>}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {n < SETUP_STEPS.length ? (
          <Link href={step(n + 1)} className="btn-primary">Next</Link>
        ) : (
          <form action={confirmSharing}>
            {/* The version on screen: Done confirms it, or is refused if a newer save landed meanwhile. */}
            <input type="hidden" name="version" value={sharing.version ?? ""} />
            {/* …and the wording the steps showed it under (from step 1). */}
            <input type="hidden" name="textVersion" value={tv} />
            <input type="hidden" name="from" value={from} />
            <PendingButton pendingLabel="Saving…">{SETUP_COPY.confirmLabel}</PendingButton>
          </form>
        )}
        {n > 1 && <Link href={step(n - 1)} className="btn-ghost">Back</Link>}
        <form action={skipSetup}>
          <input type="hidden" name="from" value={from} />
          <PendingButton className="btn-ghost" pendingLabel="Skipping…">Skip for now</PendingButton>
        </form>
      </div>
      <p className="text-hint">
        {sharing.version === null ? SETUP_COPY.skipKeepsDefaults : SETUP_COPY.skipKeepsCurrent}
      </p>
    </ReadingPage>
  );
}
