import { missingCredentials, type WalletRow } from "@/lib/job-credentials";
import { CHECK_IN_EARLY_MIN } from "@/lib/field-day";

/**
 * What Home's hero shows (redesign §5, P0 state truth), from the worker's
 * shifts as the server has them:
 * 1. a shift under way (checked in, not past its end) — live;
 * 2. else a shift still checked in after its end — "No check-out received";
 * 3. else the next scheduled shift.
 * A live shift never hides behind an old missing check-out: that shows as a
 * separate alert above it. "Coming up" lists the scheduled shifts the hero
 * didn't show.
 */
export type HeroPick =
  | { kind: "live"; shiftId: string; overdueAlert: string | null }
  | { kind: "overdue"; shiftId: string }
  | { kind: "next"; shiftId: string }
  | { kind: "none" };

export function pickHero(live: { id: string } | null, overdue: { id: string } | null, next: { id: string } | null): HeroPick {
  if (live) return { kind: "live", shiftId: live.id, overdueAlert: overdue?.id ?? null };
  if (overdue) return { kind: "overdue", shiftId: overdue.id };
  if (next) return { kind: "next", shiftId: next.id };
  return { kind: "none" };
}

/** The scheduled shifts for "Coming up": everything not already in the hero, up to three. */
export function laterShifts<T extends { id: string }>(scheduled: T[], hero: HeroPick, max = 3): T[] {
  const shown = hero.kind === "next" ? hero.shiftId : null;
  return scheduled.filter((s) => s.id !== shown).slice(0, max);
}


/**
 * The hero's one action for the next shift (M2): "Check in" once check-in is open, else "Get ready". Both open the
 * shift page, where the check-in itself happens; the words only say what the worker can do there now.
 */
export function nextShiftAction(startsAt: Date, now: Date): { label: string; checkInOpen: boolean } {
  const checkInOpen = now.getTime() >= startsAt.getTime() - CHECK_IN_EARLY_MIN * 60_000;
  return { label: checkInOpen ? "Check in" : "Get ready for this shift", checkInOpen };
}

/**
 * The first US phone number written in a support contact ("Dana Ruiz, (303) 555-0100"): a `tel:` link and the number
 * as it is said, or null. The contact is the organization's own free text, and this is an emergency Call button, so a
 * wrong link is worse than none: the area code and exchange must be real (2-9 first), and a run of digits that only
 * ends in ten ("+49 301 234 5678", "ID 12-345-678-9012") is not read as one.
 */
export function phoneIn(text: string): { href: string; display: string } | null {
  const m = text.match(/(?<![\d+][\s.\-\u2013/(]*)(?:\+?1[\s.\-\u2013]?)?\(?([2-9]\d{2})\)?[\s.\-\u2013/]?([2-9]\d{2})[\s.\-\u2013]?(\d{4})(?!\d)/);
  return m ? { href: `tel:+1${m[1]}${m[2]}${m[3]}`, display: `(${m[1]}) ${m[2]}-${m[3]}` } : null;
}

export type ReadinessFacts = Parameters<typeof missingCredentials>[0];

/** The facts the hiring check uses (engagements-data credentialsMissing), from a job row. */
export function readinessFacts(job: { type: ReadinessFacts["type"]; requirements: unknown; geography: unknown; providesTraining: boolean; jurisdiction: { rules: unknown } }): ReadinessFacts {
  const geo = job.geography && typeof job.geography === "object" ? (job.geography as Record<string, unknown>) : {};
  return { type: job.type, requirements: job.requirements, jurisdictionRules: job.jurisdiction.rules, state: typeof geo.state === "string" ? geo.state : null, providesTraining: job.providesTraining };
}

/** Whether the job asks for any credential the worker must hold (needs the providesTraining waiver doesn't cover). */
export function hasCredentialNeeds(facts: ReadinessFacts): boolean {
  // An empty wallet covers nothing, so what it lacks is exactly the job's unwaived needs.
  return missingCredentials(facts, []).length > 0;
}

/**
 * The job's credentials the worker won't hold through the end of this shift (M2), by the same rule as hiring. Counted
 * on the shift's end, not its start: one that lapses mid-shift (overnight, or the furthest-west US day boundary that
 * expiryToday uses) shows now.
 */
export function missingForShift(facts: ReadinessFacts, wallet: WalletRow[], endsAt: Date): string[] {
  return missingCredentials(facts, wallet, endsAt);
}
