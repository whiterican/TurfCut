/**
 * The job builder's six steps (C4.1): which fields each one holds, so a
 * step can be checked on its own and a problem found later can point back
 * to the step it belongs to. The fields are the job form's input names
 * (validateJob reads the same keys).
 */
export interface BuilderStep {
  id: string;
  title: string;
  /** What the step asks, in one line. */
  blurb: string;
  /** The form field names (and error keys) that belong here. */
  fields: readonly string[];
}

export const BUILDER_STEPS: readonly BuilderStep[] = [
  { id: "work", title: "The work", blurb: "What the job is, who it is for, and where its rules come from.", fields: ["title", "type", "workMode", "campaignType", "jurisdictionId", "description"] },
  { id: "when", title: "When and where", blurb: "The dates, the city, and how each day starts.", fields: ["startsAt", "endsAt", "city", "state", "launchMode", "points", "callTimeZone", "callFrom", "callUntil", "callEquipment", "officeAddress", "officeCheckIn"] },
  { id: "pay", title: "Pay and hiring", blurb: "What it pays, how many people, and how they get in.", fields: ["compensationMethod", "payRate", "headcount", "hiringModes", "cancellationNoticeHours"] },
  { id: "requirements", title: "Requirements and contacts", blurb: "What workers must hold, the app the work runs in, and who they call when something goes wrong.", fields: ["registration", "badge", "affidavit", "training", "providesTraining", "script", "canvassApp", "toolList", "toolNotes", "contactEmergency", "contactDisputes", "contactLostMaterials"] },
  { id: "campaign", title: "Campaign disclosure", blurb: "What workers see about the campaign before they apply.", fields: ["affiliation", "campaignName", "measureIds", "message", "issues"] },
  { id: "review", title: "Review", blurb: "Check everything, then save the draft.", fields: [] },
];

/** The review step's index. */
export const REVIEW_STEP = BUILDER_STEPS.length - 1;

/**
 * The step an error key belongs to (issue positions are `issue_<key>`
 * fields under one `issues` error; staging points `point_<i>_<f>` under
 * `points`). A key no step claims lands on the first step, where it's
 * listed under the heading rather than lost on the review.
 */
export function stepOfField(key: string): number {
  return fieldStep(key) ?? 0;
}

/** The step that claims a field, or null when none does. */
export function fieldStep(key: string): number | null {
  const k = key.startsWith("issue_") ? "issues" : key.startsWith("point_") ? "points" : key;
  const i = BUILDER_STEPS.findIndex((s) => s.fields.includes(k));
  return i === -1 ? null : i;
}

/** "Step 5 · Campaign disclosure" for the step that claims a field, or null when none does. */
export function stepLabel(field: string): string | null {
  const i = fieldStep(field);
  return i === null ? null : `Step ${i + 1} · ${BUILDER_STEPS[i].title}`;
}

/** The first step that has one of these errors, or null when none do. */
export function firstStepWithErrors(errors: Record<string, string>): number | null {
  const steps = Object.keys(errors).map(stepOfField);
  return steps.length ? Math.min(...steps) : null;
}

/** Only the errors that belong to one step. */
export function errorsForStep(errors: Record<string, string>, step: number): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).filter(([k]) => stepOfField(k) === step));
}

/**
 * The builder's final button: "Save changes" on a live job (it saves only
 * when you finish), "Save draft" once a draft exists, "Create draft" before.
 */
export function saveLabel({ pending, autosave, jobId, savedId }: { pending: boolean; autosave: boolean; jobId?: string; savedId?: string | null }): string {
  if (pending) return "Saving…";
  if (isLiveEdit({ autosave, jobId })) return "Save changes";
  return savedId ? "Save draft" : "Create draft";
}

/** Editing a published or paused job: no autosave, an existing job. A new job or a draft autosaves. */
export function isLiveEdit({ autosave, jobId }: { autosave: boolean; jobId?: string }): boolean {
  return !autosave && !!jobId;
}

/** The step's line under its heading: on a live edit the review saves changes, never a draft. */
export function stepBlurb(step: number, live: boolean): string {
  return live && step === REVIEW_STEP ? "Check everything, then save your changes." : BUILDER_STEPS[step].blurb;
}
