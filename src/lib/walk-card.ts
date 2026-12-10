import { fieldsFor, type OutcomeKind } from "@/lib/stop-outcomes";
import type { OutboxAnswers } from "@/lib/stop-outbox";
import type { JobType } from "@/lib/jobs";

/**
 * The rules of the door card on a worker's full-screen map (components/stops/WorkerMap), kept apart from the
 * component so they can be tested: what a tap on an outcome does, what is saved with it, and which door the card
 * shows.
 */

/** What a Save records beside the outcome: the work type's own fields at that outcome, exactly as the list's panel builds them. */
export function answersFor(jobType: JobType, outcome: OutcomeKind, flags: Readonly<Record<string, boolean>>, count: number): OutboxAnswers {
  const answers: OutboxAnswers = {};
  for (const f of fieldsFor(jobType, outcome)) {
    if (f.kind === "bool") answers[f.key as "talked_to" | "left_literature"] = !!flags[f.key];
    else answers.signatures = Math.min(f.max ?? 50, Math.max(0, Math.trunc(count) || 0));
  }
  return answers;
}

/**
 * What a tap on an outcome does.
 * - A door with nothing recorded, and an outcome that asks nothing more: it is saved at once (one tap a door).
 * - An outcome that asks for more (who was there, signatures): it is chosen, and Save records it.
 * - A door that already holds an outcome: its own outcome does nothing; any other is chosen and waits for Save, so a
 *   brush of the thumb never replaces what was recorded.
 */
export function tapOutcome(jobType: JobType, held: OutcomeKind | null, tapped: OutcomeKind): "save" | "choose" | "nothing" {
  if (held === tapped) return fieldsFor(jobType, tapped).length > 0 ? "choose" : "nothing";
  if (held) return "choose";
  return fieldsFor(jobType, tapped).length > 0 ? "choose" : "save";
}

/**
 * The door the card shows: the one the worker picked (a dot, an arrow, or the door just saved, which stays until
 * they move on), else the walk's next door with nothing recorded. Doors to come back to are offered, never jumped
 * to. Null: every door has an outcome and none is picked.
 */
export function doorInHand<T extends { id: string }>(stops: readonly T[], picked: string | null, next: { stop: T; why: "new" | "back" | "notHome" } | null): T | null {
  const mine = picked ? stops.find((s) => s.id === picked) : undefined;
  if (mine) return mine;
  return next?.why === "new" ? next.stop : null;
}

/** A save this soon after the card changed door is a second tap meant for the door before: it is dropped. */
export const DOOR_SETTLE_MS = 500;
