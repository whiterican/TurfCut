"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { autosaveDraft, forgetDraftCopies, saveJob, type JobFormState } from "@/app/jobs/actions";
import { AFFILIATIONS, affiliationLabel, COMPENSATION_METHODS, discoveryLabelFor, formToObject, HIRING_MODES, isVolunteer, offeredJobTypes, PAID_METHODS, validateJobInBrowser, type JobType } from "@/lib/jobs";
import { CALL_TIME_ZONES, CALLING_HOURS_RULE, callingHoursText, PHONE_MODES, phoneModeLabel, type PhoneMode } from "@/lib/job-phone";
import { PLANNED_CATEGORIES } from "@/lib/job-categories";
import { BUILDER_STEPS, errorsForStep, firstStepWithErrors, isLiveEdit, REVIEW_STEP, saveLabel, stepBlurb, stepOfField } from "@/lib/job-builder";
import { LAUNCH_MODES, readLaunch, validateLaunch } from "@/lib/job-launch";
import { CANVASS_APPS } from "@/lib/job-tools";
import { CAMPAIGN_TYPES, ISSUES } from "@/lib/political-fit";
import { US_STATES } from "@/lib/experience";
import { StagingPointsEditor } from "@/components/StagingPointsEditor";
import { placeOfCity } from "@/app/jobs/place-actions";
import { ChevronLeft } from "lucide-react";
import { ReadableSelect } from "@/components/ReadableSelect";

const initial: JobFormState = { message: "", errors: {} };
const optional = <span className="font-normal text-subtle">(optional)</span>;
const FIX = "Fix the highlighted fields.";

/** Autosave (P0 3) runs on every step change and this long after the last edit; never on a keystroke. */
const AUTOSAVE_IDLE_MS = 15_000;
type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date; waiting: number } | { kind: "incomplete" | "error"; reason: string };
function saveWords(s: SaveState): string {
  switch (s.kind) {
    case "idle":
      return "Your draft saves as you go.";
    case "saving":
      return "Saving draft…";
    case "saved":
      // Fields with a problem were left out of the save (an invalid rate is never saved): say so, rather than "saved" alone.
      return `Draft saved ${s.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${s.waiting ? ` · ${s.waiting === 1 ? "1 field waits" : `${s.waiting} fields wait`} for a fix` : ""}`;
    case "incomplete":
      return `Not saved yet: ${s.reason}`;
    case "error":
      return `Couldn't save: ${s.reason}`;
  }
}

export interface JurisdictionOption {
  id: string;
  label: string;
  problems: string[];
}

/**
 * The job builder (C4.1): six steps over one form. Every step stays in the
 * form (hidden when it isn't the current one), so one save sends it all.
 * Next checks the current step's fields with the same validator the server
 * runs, and jumping ahead checks every step on the way; the review reads
 * the form afresh each time it opens, each line pointing back to its step.
 * The form is submitted inside our own transition, so React doesn't reset
 * it when the server answers with a problem; that answer sends the builder
 * back to the step it belongs to. Saves a draft (or, on a published or
 * paused job, its changes) — publishing is a separate step that runs the
 * jurisdiction hard stop. Campaign positions
 * use the same issue list workers answer with, so overlap is a direct
 * comparison.
 */
export function JobForm({
  jobId,
  autosave: autosaveOn = !jobId,
  defaults = {},
  jurisdictions,
  volunteeringLive = false,
  phoneBankingLive = false,
}: {
  jobId?: string;
  /** Save progress as a draft as the organizer goes (P0 3): a new job, or an existing draft; never a live job. */
  autosave?: boolean;
  defaults?: Record<string, unknown>;
  jurisdictions: JurisdictionOption[];
  /** The server's volunteer switch (lib/jobs volunteeringLive), which the browser can't read. The server decides either way. */
  volunteeringLive?: boolean;
  /** The server's phone banking switch (lib/jobs phoneBankingLive), likewise. */
  phoneBankingLive?: boolean;
}) {
  const [state, action, pending] = useActionState(saveJob, initial);
  const pendingRef = useRef(pending);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);
  // The draft autosave created or is editing: the final save and every later autosave update it.
  const [savedId, setSavedId] = useState(jobId);
  // Once a draft has been autosaved, leaving the builder drops the app's 30-second copies of the job pages
  // (forgetDraftCopies), so this builder and the Jobs list are never shown from before the save.
  // A save still on its way when the builder is left drops them once it has landed, not before.
  const autosaved = useRef(false);
  const savedIdRef = useRef(jobId);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const dirty = useRef(false);
  const lastSent = useRef("");
  // The id the first save creates the draft under (one per form, made in the browser), so a save whose answer
  // never arrived resumes the same draft next time instead of creating a second one.
  const draftId = useRef<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const track = useRef<HTMLOListElement>(null);
  const problems = useRef<HTMLDivElement>(null);
  const problemsId = useId();
  const [step, setStep] = useState(0);
  // Editing a saved draft: every step is open from the start.
  const [visited, setVisited] = useState(jobId ? REVIEW_STEP : 0);
  // Problems to show: the browser's own check, or the server's answer. A
  // step that passes drops its own; the message goes when none are left.
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  // What the review shows: read from the form each time it opens.
  const [summary, setSummary] = useState<Record<string, unknown>>({});
  // The server's answer sends the builder to the step it belongs to (state
  // adjusted while rendering, as React suggests, when the answer is new).
  const [answered, setAnswered] = useState(state);
  const [focusTick, setFocusTick] = useState(0);
  if (state !== answered) {
    setAnswered(state);
    setErrors(state.errors);
    setMessage(state.message);
    const serverStep = firstStepWithErrors(state.errors);
    if (serverStep !== null) {
      setStep(serverStep);
      setFocusTick((t) => t + 1);
    }
  }
  // Focus the step heading on a change of step, not on first paint (nor on
  // StrictMode's second run of the effect).
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current !== step) heading.current?.focus();
    shown.current = step;
  }, [step]);
  // After a failed jump (or the server's answer), the step's problem summary takes focus (else the first field with a problem).
  useEffect(() => {
    if (!focusTick) return;
    if (problems.current) problems.current.focus();
    else focusFirstProblem(form.current);
  }, [focusTick]);
  // On a phone the step track is one row that scrolls sideways: keep the current step in view, scrolling the track only.
  useEffect(() => {
    const t = track.current;
    const cur = t?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!t || !cur || t.scrollWidth <= t.clientWidth) return;
    const a = t.getBoundingClientRect(), b = cur.getBoundingClientRect();
    t.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  }, [step]);

  const d = (k: string, fallback = "") => (typeof defaults[k] === "string" ? (defaults[k] as string) : fallback);
  // The work type and the campaign category, kept here only to say how workers will see the job: the fields themselves stay uncontrolled.
  const [kind, setKind] = useState(d("type", "PETITION"));
  // Phone banking is offered while its switch is on, and on a job already stored as one (as volunteering, below).
  const jobTypes = offeredJobTypes(phoneBankingLive || d("type") === "PHONE");
  const planned = PLANNED_CATEGORIES.filter((c) => !(c.id === "phone_banking" && jobTypes.some((t) => t.value === "PHONE")));
  const isPhone = kind === "PHONE";
  const [phoneMode, setPhoneMode] = useState(d("workMode"));
  const [method, setMethod] = useState(d("compensationMethod", "HOURLY"));
  const unpaid = isVolunteer(method);
  // "Volunteer (unpaid)" is offered while the switch is on, and on a job already stored as one, so saving it never
  // quietly turns it into an hourly job (docs/product/VOLUNTEERS.md, slice 2).
  const storedVolunteer = isVolunteer(d("compensationMethod"));
  // Petition circulation is never volunteer work here, so the option waits for canvassing (a stored one stays shown).
  // The current choice stays offered too: dropping it would leave the select showing "Hourly" while the form still
  // treats the job as unpaid. The validator then says why a petition can't be volunteer work.
  const offerVolunteer = storedVolunteer || unpaid || (volunteeringLive && kind === "CANVASS");
  const [category, setCategory] = useState(d("campaignType"));
  const modes = Array.isArray(defaults.hiringModes) ? (defaults.hiringModes as string[]) : ["application"];
  // The stored launch, read back from the builder's own fields (one parser: validateLaunch).
  const launchRead = validateLaunch(defaults);
  const launch = launchRead.ok ? launchRead.value : readLaunch(null);
  const [launchMode, setLaunchMode] = useState(launch.mode);
  // The job's city as typed, placed on the map (bundled Census places): the staging map starts there and
  // warns about a pin far from it. A lookup that fails or can't place it leaves the map as it was.
  const [where, setWhere] = useState({ city: String(d("city") ?? ""), state: String(d("state") ?? "") });
  const [area, setArea] = useState<{ lat: number; lng: number; label: string } | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      if (!where.city.trim() || !where.state) return setArea(null);
      placeOfCity(where.city, where.state).then((p) => live && setArea(p), () => live && setArea(null));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [where.city, where.state]);
  const stepErrors = errorsForStep(errors, step);
  const err = (k: string) => (stepErrors[k] ? <p id={`err-${k}`} tabIndex={-1} className="field-error">{stepErrors[k]}</p> : null);
  const describe = (k: string) => (stepErrors[k] ? { "aria-invalid": true as const, "aria-describedby": `err-${k}` } : {});
  // A problem on this step that no field shows (an unexpected key): listed in the summary without a link.
  // A staging point's id has no control to go back to: listed as text.
  const isLoose = (k: string) => (!BUILDER_STEPS[step].fields.includes(k) && !k.startsWith("issue_") && !k.startsWith("point_")) || /^point_\d+_id$/.test(k);
  const stepProblems = Object.entries(stepErrors);
  // A summary line focuses its field: the first control that can take focus among the one its error describes (or
  // inside it, for a group), then the ones named after it (a checked radio first); else the error text itself.
  const focusField = (k: string) => {
    const f = form.current;
    if (!f) return;
    const esc = CSS.escape(k);
    const scope = "fieldset:not([hidden])";
    const canFocus = (el: Element | null | undefined): el is HTMLElement =>
      el instanceof HTMLElement && el.tabIndex >= 0 && !(el as HTMLInputElement).disabled && (el as HTMLInputElement).type !== "hidden" && el.offsetParent !== null;
    const described = f.querySelector(`${scope} [aria-describedby~="err-${esc}"]`);
    const target =
      [...f.querySelectorAll(`${scope} [name="${esc}"]:checked`), described, ...(described?.querySelectorAll("input, select, textarea, button") ?? []), ...f.querySelectorAll(`${scope} [name="${esc}"]`)].find(canFocus) ??
      f.querySelector<HTMLElement>(`${scope} #err-${esc}`);
    target?.focus();
  };

  const read = () => formToObject(new FormData(form.current!));

  /**
   * Saves what the form holds as a draft (autosaveDraft keeps the fields
   * without a problem). Skipped while the final save runs, or when nothing
   * changed since the last save; a change during a save queues one more.
   * The first save of a new job creates it, and the address becomes the
   * draft's edit page so a reload resumes it.
   */
  const autosave = (): Promise<void> => {
    if (!autosaveOn || !form.current || pendingRef.current) return Promise.resolve();
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const fd = new FormData(form.current);
    // What the form holds, without the ids: the same content after the first save is still "unchanged".
    const snapshot = [...fd.entries()].filter(([k]) => k !== "jobId").map(([k, v]) => `${k}=${typeof v === "string" ? v : ""}`).join("&");
    if (snapshot === lastSent.current) return Promise.resolve();
    if (savedIdRef.current) fd.set("jobId", savedIdRef.current);
    else fd.set("draftId", (draftId.current ??= crypto.randomUUID()));
    if (inFlight.current) {
      dirty.current = true;
      return inFlight.current;
    }
    inFlight.current = (async () => {
      setSave({ kind: "saving" });
      try {
        const r = await autosaveDraft(fd);
        if (r.ok) {
          lastSent.current = snapshot;
          autosaved.current = true;
          if (!savedIdRef.current) {
            savedIdRef.current = r.jobId;
            setSavedId(r.jobId);
            window.history.replaceState(window.history.state, "", `/jobs/${r.jobId}/edit`);
          }
          setSave({ kind: "saved", at: new Date(r.savedAt), waiting: r.waiting });
        } else {
          // Nothing to save yet, or nothing that can be saved this way (the job went live elsewhere): no retry until something changes.
          if (r.kind !== "limited") lastSent.current = snapshot;
          setSave({ kind: r.kind === "incomplete" ? "incomplete" : "error", reason: r.reason });
        }
      } catch {
        setSave({ kind: "error", reason: "couldn't reach Turfcut; it'll try again after your next change." });
      } finally {
        inFlight.current = null;
        if (dirty.current) {
          dirty.current = false;
          void autosave();
        }
      }
    })();
    return inFlight.current;
  };
  // An edit starts the quiet-time clock; a step change saves at once.
  const touched = () => {
    if (!autosaveOn) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void autosave(), AUTOSAVE_IDLE_MS);
  };
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    []
  );

  const goTo = (n: number) => {
    if (!form.current) return;
    if (n > step) {
      // Every step on the way has to pass; the first that doesn't is shown.
      const r = validateJobInBrowser(read(), volunteeringLive, phoneBankingLive);
      const stop = r.ok ? null : [...Array(n - step).keys()].map((i) => step + i).find((i) => Object.keys(errorsForStep(r.errors, i)).length) ?? null;
      // The steps checked drop their old problems (the stop step's are replaced by fresh ones); later steps keep theirs.
      const keep = (k: string) => {
        const s = stepOfField(k);
        return s < step || (stop === null ? s >= n : s > stop);
      };
      const remaining = { ...Object.fromEntries(Object.entries(errors).filter(([k]) => keep(k))), ...(r.ok || stop === null ? {} : errorsForStep(r.errors, stop)) };
      setErrors(remaining);
      if (stop !== null) {
        setMessage(FIX);
        setStep(stop);
        setFocusTick((t) => t + 1);
        return;
      }
      if (!Object.keys(remaining).length) setMessage((m) => (m === FIX ? "" : m));
    }
    if (n === REVIEW_STEP) setSummary(read());
    setStep(n);
    setVisited((v) => Math.max(v, n));
    void autosave();
  };
  // Keyed apart from the save button and with the default stopped: React
  // re-renders the button before the browser runs the click's default
  // action, which would otherwise submit the form from the last step.
  const next = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    goTo(step + 1);
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // An autosave still in flight may be creating the draft: wait for it, so the final save updates that draft rather than making a second one.
    const run = () => {
      if (savedIdRef.current) fd.set("jobId", savedIdRef.current);
      pendingRef.current = true; // so no autosave starts before React reports the transition as pending
      startTransition(() => action(fd));
    };
    if (inFlight.current) void inFlight.current.then(run);
    else run();
  };

  const current = BUILDER_STEPS[step];
  // Leaving the builder after an autosave: see autosaved above.
  useEffect(() => () => {
    const forget = () => {
      if (autosaved.current) void forgetDraftCopies().catch(() => {});
    };
    if (inFlight.current) void inFlight.current.then(forget, forget);
    else forget();
  }, []);
  const live = isLiveEdit({ autosave: autosaveOn, jobId });
  const show = (i: number) => (i === step ? undefined : true); // `hidden` attribute

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      className="space-y-6"
      onChange={touched}
      onKeyDown={(e) => {
        // Enter in a text field goes to the next step, as it would submit a one-page form (not in the staging-point list, which has its own buttons).
        const t = e.target;
        if (e.key === "Enter" && step < REVIEW_STEP && t instanceof HTMLInputElement && ["text", "date", "number"].includes(t.type) && !t.closest("[data-list]")) {
          e.preventDefault();
          goTo(step + 1);
        }
      }}
    >
      {savedId && <input type="hidden" name="jobId" value={savedId} />}

      <ol ref={track} className="step-track" aria-label="Steps">
        {BUILDER_STEPS.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className={`step ${i === step ? "step-current" : i <= visited ? "step-done" : ""}`}
              aria-current={i === step ? "step" : undefined}
              aria-disabled={i > visited || undefined}
              onClick={() => i <= visited && goTo(i)}
            >
              <span aria-hidden>{i + 1}.</span> {s.title}
            </button>
          </li>
        ))}
      </ol>
      {/* Always present once autosave is on, so a change of words is announced. A live job saves only when you finish. */}
      {autosaveOn ? (
        <p role="status" aria-live="polite" className="text-hint">
          {saveWords(save)}
        </p>
      ) : (
        live && <p className="text-hint">Changes save when you finish.</p>
      )}

      <div className="space-y-1">
        <h2 ref={heading} tabIndex={-1} className="section-title rounded-[var(--radius-xs)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
          Step {step + 1} of {BUILDER_STEPS.length}: {current.title}
        </h2>
        <p className="text-muted-sm">{stepBlurb(step, live)}</p>
      </div>
      {stepProblems.length > 0 && (
        <div ref={problems} tabIndex={-1} role="group" aria-labelledby={problemsId} className="problem-summary">
          <p id={problemsId}>
            {stepProblems.length} {stepProblems.length === 1 ? "thing" : "things"} to fix on this step
          </p>
          <ul className="text-sm">
            {stepProblems.map(([k, v]) => (
              <li key={k}>
                {isLoose(k) ? (
                  v
                ) : (
                  <a
                    className="link"
                    href={`#err-${k}`}
                    onClick={(e) => {
                      e.preventDefault();
                      focusField(k);
                    }}
                  >
                    {v}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <fieldset hidden={show(0)} className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">The work</legend>
        <label className="space-y-1.5 sm:col-span-2">
          <span className="label">Title</span>
          <input name="title" className="field" required maxLength={120} defaultValue={d("title")} {...describe("title")} />
          {err("title")}
        </label>
        <label className="space-y-1.5">
          <span className="label">Type</span>
          <select name="type" className="field" defaultValue={d("type", "PETITION")} onChange={(e) => setKind(e.target.value)} {...describe("type")}>
            {jobTypes.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            {/* What's coming, visible but not postable: a planned category is never a job type. */}
            {planned.map((c) => <option key={c.id} value="" disabled>{c.label} (planned)</option>)}
          </select>
          {err("type")}
        </label>
        {isPhone && (
          // Chosen with the type, never defaulted: remote and office phone banking are different jobs (PHONE_BANKING.md).
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="label">Where the calls are made</legend>
            {PHONE_MODES.map((m) => (
              <label key={m.value} className="flex items-start gap-2 text-sm">
                <input type="radio" name="workMode" value={m.value} checked={phoneMode === m.value} onChange={() => setPhoneMode(m.value)} className="mt-0.5 size-4" {...describe("workMode")} />
                <span>
                  <span className="font-medium text-fg">{m.label}</span>
                  <span className="block text-muted">{m.blurb}</span>
                </span>
              </label>
            ))}
            {err("workMode")}
          </fieldset>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <label className="space-y-1.5 block">
            <span className="label">Campaign type</span>
            <ReadableSelect name="campaignType" className="field" defaultValue={d("campaignType")} required onChange={(e) => setCategory(e.target.value)} {...describe("campaignType")} aria-describedby={["hint-campaignType", describe("campaignType")["aria-describedby"]].filter(Boolean).join(" ")}>
              <option value="" disabled>Choose…</option>
              {CAMPAIGN_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </ReadableSelect>
            {err("campaignType")}
          </label>
          {/* The work and the campaign are two separate choices; this is what they add up to on the worker's side, once the disclosure is complete. Outside the label so the select's own name stays "Campaign type". */}
          <p id="hint-campaignType" className="text-hint" aria-live="polite">
            {category ? (
              <>Once the disclosure is complete, workers will see this job as <strong className="font-semibold text-fg">{discoveryLabelFor(kind as JobType, category)}</strong>.</>
            ) : (
              "Pick who the campaign is for: workers see it with the work type, before they apply."
            )}
            {category === "candidate" && kind === "CANVASS" && " Candidate campaign canvassing is in development: a candidate job can be posted, and workers see it tagged so until its own tools launch."}
          </p>
        </div>
        <label className="space-y-1.5">
          <span className="label">Jurisdiction rule profile</span>
          <select name="jurisdictionId" className="field" defaultValue={d("jurisdictionId")} required {...describe("jurisdictionId")}>
            <option value="" disabled>Choose…</option>
            {jurisdictions.map((j) => (
              <option key={j.id} value={j.id}>{j.label}{j.problems.length ? " — can't publish" : ""}</option>
            ))}
          </select>
          {err("jurisdictionId")}
        </label>
        <label className="space-y-1.5 sm:col-span-2">
          <span className="label">Description {optional}</span>
          <textarea name="description" className="field min-h-24" maxLength={2000} defaultValue={d("description")} {...describe("description")} />
          {err("description")}
        </label>
      </fieldset>

      <fieldset hidden={show(1)} className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">When and where</legend>
        <label className="space-y-1.5">
          <span className="label">Starts</span>
          <input type="date" name="startsAt" className="field" required defaultValue={d("startsAt")} {...describe("startsAt")} />
          {err("startsAt")}
        </label>
        <label className="space-y-1.5">
          <span className="label">Ends</span>
          <input type="date" name="endsAt" className="field" required defaultValue={d("endsAt")} {...describe("endsAt")} />
          {err("endsAt")}
        </label>
        <label className="space-y-1.5">
          <span className="label">City</span>
          <input name="city" className="field" required maxLength={80} defaultValue={d("city")} onChange={(e) => setWhere((w) => ({ ...w, city: e.target.value }))} {...describe("city")} />
          {err("city")}
        </label>
        <label className="space-y-1.5">
          <span className="label">State</span>
          <select name="state" className="field" defaultValue={d("state")} onChange={(e) => setWhere((w) => ({ ...w, state: e.target.value }))} required {...describe("state")}>
            <option value="" disabled>—</option>
            {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {err("state")}
        </label>
        <p className="text-hint sm:col-span-2">
          The state must match the jurisdiction rule profile from step 1; the draft is checked when it&apos;s saved.
          {isPhone && phoneMode === "REMOTE" && " For remote calling this is the place the job is filed under. Turfcut never asks a caller where they are."}
        </p>
        {isPhone ? (
          <PhoneFields d={d} mode={phoneMode} err={err} describe={describe} />
        ) : (
        <>
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="label">How each day starts</legend>
          {LAUNCH_MODES.map((m) => (
            <label key={m.value} className="flex items-start gap-2 text-sm">
              <input type="radio" name="launchMode" value={m.value} checked={launchMode === m.value} onChange={() => setLaunchMode(m.value)} className="mt-0.5 size-4" {...describe("launchMode")} />
              <span>
                <span className="font-medium text-fg">{m.label}</span>
                <span className="block text-muted">{m.hint}</span>
              </span>
            </label>
          ))}
          {err("launchMode")}
        </fieldset>
        <StagingPointsEditor initial={launch.points} errors={stepErrors} describe={describe} disabled={launchMode !== "STAGED"} area={area} />
        </>
        )}
      </fieldset>

      <fieldset hidden={show(2)} className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">Pay and hiring</legend>
        <label className="space-y-1.5">
          <span className="label">Pay</span>
          <select
            name="compensationMethod"
            className="field"
            value={method}
            onChange={(e) => {
              setMethod(e.target.value);
              // A rate problem means nothing once the job is unpaid (its field goes), and comes back on its own if not.
              if (isVolunteer(e.target.value)) setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== "payRate")));
            }}
            {...describe("compensationMethod")}
            aria-describedby={[stepErrors.compensationMethod && "err-compensationMethod", unpaid && "volunteer-hint"].filter(Boolean).join(" ") || undefined}
          >
            {(offerVolunteer ? COMPENSATION_METHODS : PAID_METHODS).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          {err("compensationMethod")}
        </label>
        {/* A volunteer job has no rate: the field goes, and nothing is sent (the server refuses a rate on one). */}
        <label className="space-y-1.5" hidden={unpaid}>
          <span className="label">Gross rate ($)</span>
          <input name="payRate" inputMode="decimal" className="field" required={!unpaid} disabled={unpaid} defaultValue={d("payRate")} placeholder="25.00" {...describe("payRate")} />
          {err("payRate")}
        </label>
        {unpaid && (
          <p id="volunteer-hint" className="text-hint">
            Nobody is paid on a volunteer job, and it says so everywhere it shows. Door-to-door canvass only, and it publishes only where Turfcut has cleared volunteers for that state.
          </p>
        )}
        <label className="space-y-1.5">
          <span className="label">Headcount</span>
          <input name="headcount" inputMode="numeric" className="field" required defaultValue={d("headcount")} {...describe("headcount")} />
          {err("headcount")}
        </label>
        <div className="space-y-1.5 sm:col-span-3" role="group" aria-label="How you hire" {...describe("hiringModes")}>
          <span className="label">How you hire</span>
          <div className="flex flex-wrap gap-2">
            {HIRING_MODES.map((m) => (
              <label key={m.value} className="chip">
                <input type="checkbox" name="hiringModes" value={m.value} defaultChecked={modes.includes(m.value)} className="sr-only" />
                {m.label}
              </label>
            ))}
          </div>
          {err("hiringModes")}
        </div>
        <label className="space-y-1.5 sm:col-span-3">
          <span className="label">Cancellation notice (hours)</span>
          <input name="cancellationNoticeHours" inputMode="numeric" className="field sm:max-w-40" defaultValue={d("cancellationNoticeHours", "24")} {...describe("cancellationNoticeHours")} />
          <p className="text-hint">A worker cancelling a shift with less notice than this counts as a no-show on their scorecard.</p>
          {err("cancellationNoticeHours")}
        </label>
      </fieldset>

      <fieldset hidden={show(3)} className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">Requirements and contacts</legend>
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          {[
            ["registration", "Circulator registration"],
            ["badge", "Badge"],
            ["affidavit", "Signed affidavit"],
          ].map(([k, label]) => (
            <label key={k} className="chip">
              <input type="checkbox" name={k} defaultChecked={defaults[k] === "on"} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
        <p className="text-hint sm:col-span-3">For petition jobs, the jurisdiction&apos;s circulator requirements are added to the job card automatically.</p>
        <label className="space-y-1.5">
          <span className="label">Training {optional}</span>
          <input name="training" className="field" maxLength={120} defaultValue={d("training")} {...describe("training")} />
          {err("training")}
        </label>
        <div className="space-y-1.5 sm:col-span-3">
          <label className="chip">
            <input type="checkbox" name="providesTraining" defaultChecked={defaults.providesTraining === "on"} className="sr-only" aria-describedby={["hint-providesTraining", describe("providesTraining")["aria-describedby"]].filter(Boolean).join(" ")} aria-invalid={describe("providesTraining")["aria-invalid"]} />
            We provide training
          </label>
          <p id="hint-providesTraining" className="text-hint">Tick this only if your organization trains workers for every badge and training course this job needs, including a badge the state requires. When it&apos;s on, workers can be hired without those. A required circulator registration or signed affidavit is always required, and turning this off later doesn&apos;t change anyone already hired.</p>
          {err("providesTraining")}
        </div>
        <label className="space-y-1.5 sm:col-span-3">
          <span className="label">Script {optional}</span>
          <textarea name="script" className="field min-h-24" maxLength={4000} defaultValue={d("script")} {...describe("script")} />
          {err("script")}
        </label>
        <p className="label sm:col-span-3">Canvassing app {optional}</p>
        <label className="space-y-1.5">
          <span className="label">App</span>
          <ReadableSelect name="canvassApp" className="field" defaultValue={d("canvassApp")} {...describe("canvassApp")}>
            <option value="">None: counts are logged in Turfcut</option>
            {CANVASS_APPS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </ReadableSelect>
          {err("canvassApp")}
        </label>
        <label className="space-y-1.5">
          <span className="label">List or turf in the app {optional}</span>
          <input name="toolList" className="field" maxLength={120} defaultValue={d("toolList")} placeholder="Turf 12" {...describe("toolList")} />
          {err("toolList")}
        </label>
        <label className="space-y-1.5 sm:col-span-3">
          <span className="label">Getting in {optional}</span>
          <textarea name="toolNotes" className="field min-h-16" maxLength={500} defaultValue={d("toolNotes")} placeholder="Sam hands out the tablets at 8:45." aria-describedby={["hint-toolNotes", describe("toolNotes")["aria-describedby"]].filter(Boolean).join(" ")} aria-invalid={describe("toolNotes")["aria-invalid"]} />
          <p id="hint-toolNotes" className="text-hint">
            Shown on the shift brief once a worker is hired. No passwords or login codes here — workers get those from their supervisor in person. At the end of a shift the worker enters the app&apos;s returned totals (doors, contacts); those replace what they logged by hand.
          </p>
          {err("toolNotes")}
        </label>
        <p className="label sm:col-span-3">Who handles problems</p>
        <label className="space-y-1.5">
          <span className="label">Emergencies</span>
          <input name="contactEmergency" className="field" required maxLength={200} defaultValue={d("contactEmergency")} {...describe("contactEmergency")} />
          {err("contactEmergency")}
        </label>
        <label className="space-y-1.5">
          <span className="label">Pay disputes</span>
          <input name="contactDisputes" className="field" required maxLength={200} defaultValue={d("contactDisputes")} {...describe("contactDisputes")} />
          {err("contactDisputes")}
        </label>
        <label className="space-y-1.5">
          <span className="label">Lost materials</span>
          <input name="contactLostMaterials" className="field" required maxLength={200} defaultValue={d("contactLostMaterials")} {...describe("contactLostMaterials")} />
          {err("contactLostMaterials")}
        </label>
      </fieldset>

      <fieldset hidden={show(4)} className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Campaign disclosure</legend>
        <p className="text-muted-sm sm:col-span-2">
          Workers see this before they apply. Issue positions you disclose are the only basis for &ldquo;issue overlap&rdquo; —
          and only with workers who chose to share theirs. The campaign type is in step 1, with the work.
        </p>
        <label className="space-y-1.5">
          <span className="label">Affiliation</span>
          <select name="affiliation" className="field" defaultValue={d("affiliation")} required {...describe("affiliation")}>
            <option value="" disabled>Choose…</option>
            {AFFILIATIONS.map((a) => <option key={a} value={a}>{affiliationLabel(a)}</option>)}
          </select>
          {err("affiliation")}
        </label>
        <label className="space-y-1.5">
          <span className="label">Candidate or measure name {optional}</span>
          <input name="campaignName" className="field" maxLength={120} defaultValue={d("campaignName")} {...describe("campaignName")} />
          {err("campaignName")}
        </label>
        <label className="space-y-1.5">
          <span className="label">Ballot measure IDs {optional}</span>
          <input name="measureIds" className="field" defaultValue={d("measureIds")} placeholder="I-305, I-12" {...describe("measureIds")} />
          {err("measureIds")}
        </label>
        <label className="space-y-1.5 sm:col-span-2">
          <span className="label">Campaign message</span>
          <textarea name="message" className="field min-h-20" required maxLength={500} defaultValue={d("message")} {...describe("message")} />
          {err("message")}
        </label>
        <div className="space-y-2 sm:col-span-2" role="group" aria-label="Public issue positions" {...describe("issues")}>
          <span className="label">Public issue positions {optional}</span>
          <div className="list-card">
            {ISSUES.map((i) => (
              <label key={i.key} className="flex flex-col gap-1.5 px-4 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <span className="text-fg">{i.label}</span>
                <select name={`issue_${i.key}`} className="field sm:max-w-36" defaultValue={d(`issue_${i.key}`)}>
                  <option value="">Not disclosed</option>
                  <option value="support">Support</option>
                  <option value="oppose">Oppose</option>
                </select>
              </label>
            ))}
          </div>
          {err("issues")}
        </div>
      </fieldset>

      {step === REVIEW_STEP && <Review raw={summary} jurisdictions={jurisdictions} goTo={goTo} live={live} />}

      <div className="flex flex-wrap items-center gap-3">
        {step < REVIEW_STEP ? (
          <button key="next" type="button" className="btn-primary w-full sm:w-auto" onClick={next}>
            Next: {BUILDER_STEPS[step + 1].title}
          </button>
        ) : (
          <button key="save" className="btn-primary w-full sm:w-auto" disabled={pending}>
            {saveLabel({ pending, autosave: autosaveOn, jobId, savedId })}
          </button>
        )}
        {step > 0 && (
          <button type="button" className="btn-ghost" onClick={() => goTo(step - 1)}>
            <ChevronLeft aria-hidden className="size-4 shrink-0" />
            Back
          </button>
        )}
        {/* Always present, so a change of text is announced. */}
        <p role="status" aria-live="polite" className="text-danger-msg">{message}</p>
      </div>
    </form>
  );
}

/** A phone job's calling hours and place of work, in place of how a field day starts (lib/job-phone). */
function PhoneFields({ d, mode, err, describe }: { d: (k: string, fallback?: string) => string; mode: string; err: (k: string) => React.ReactNode; describe: (k: string) => Record<string, unknown> }) {
  return (
    <>
      <label className="space-y-1.5">
        <span className="label">Calling from</span>
        <input type="time" name="callFrom" className="field" min="08:00" max="21:00" required defaultValue={d("callFrom")} {...describe("callFrom")} />
        {err("callFrom")}
      </label>
      <label className="space-y-1.5">
        <span className="label">Calling until</span>
        <input type="time" name="callUntil" className="field" min="08:00" max="21:00" required defaultValue={d("callUntil")} {...describe("callUntil")} />
        {err("callUntil")}
      </label>
      <label className="space-y-1.5">
        <span className="label">Time zone of those hours</span>
        <select name="callTimeZone" className="field" defaultValue={d("callTimeZone")} required {...describe("callTimeZone")}>
          <option value="" disabled>—</option>
          {CALL_TIME_ZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
        </select>
        {err("callTimeZone")}
      </label>
      <p className="text-hint sm:col-span-2">{CALLING_HOURS_RULE}</p>
      <label className="space-y-1.5 sm:col-span-2">
        <span className="label">What a caller needs{mode === "REMOTE" ? "" : " (optional)"}</span>
        <input name="callEquipment" className="field" maxLength={300} placeholder="A phone, a computer with Chrome, a headset, steady internet" defaultValue={d("callEquipment")} required={mode === "REMOTE"} {...describe("callEquipment")} />
        {err("callEquipment")}
      </label>
      {mode === "ONSITE" && (
        <>
          <label className="space-y-1.5 sm:col-span-2">
            <span className="label">Office address</span>
            <input name="officeAddress" className="field" maxLength={200} autoComplete="off" defaultValue={d("officeAddress")} required {...describe("officeAddress")} />
            {err("officeAddress")}
          </label>
          <label className="space-y-1.5 sm:col-span-2">
            <span className="label">How to check in (optional)</span>
            <textarea name="officeCheckIn" className="field" rows={2} maxLength={500} defaultValue={d("officeCheckIn")} {...describe("officeCheckIn")} />
            {err("officeCheckIn")}
          </label>
        </>
      )}
    </>
  );
}

/** Moves focus to the first field with a problem on the shown step, else the heading. */
function focusFirstProblem(form: HTMLFormElement | null) {
  if (!form) return;
  (form.querySelector<HTMLElement>('fieldset:not([hidden]) [aria-invalid="true"]') ?? form.querySelector<HTMLElement>("h2"))?.focus();
}

/** What was entered, step by step, each with a way back to change it. */
function Review({ raw, jurisdictions, goTo, live }: { raw: Record<string, unknown>; jurisdictions: JurisdictionOption[]; goTo: (n: number) => void; live: boolean }) {
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const list = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as string[]) : s(k) ? [s(k)] : []);
  const labelOf = (xs: readonly { value: string; label: string }[], v: string) => xs.find((x) => x.value === v)?.label ?? v;
  const on = (k: string) => raw[k] === "on";
  const issues = ISSUES.filter((i) => s(`issue_${i.key}`)).map((i) => `${i.label}: ${s(`issue_${i.key}`)}`);
  const points: string[] = [];
  for (let i = 0; `point_${i}_name` in raw; i++) if (s(`point_${i}_name`)) points.push(`${s(`point_${i}_name`)} (${s(`point_${i}_radius`) || "250"} m)`);
  const phone = s("type") === "PHONE";
  const launchText = s("launchMode") === "SELF" ? "Self-launch: workers start from wherever they are" : points.length ? `Staged: ${points.join(", ")}` : "Staged, no staging point yet (needed to publish)";
  const rows: Array<{ step: number; label: string; value: string }> = [
    { step: 0, label: "Title", value: s("title") },
    { step: 0, label: "Type", value: `${labelOf(offeredJobTypes(true), s("type"))}${phone && s("workMode") ? ` · ${phoneModeLabel(s("workMode") as PhoneMode)}` : ""} · ${labelOf(CAMPAIGN_TYPES, s("campaignType")) || "no campaign type yet"}` },
    { step: 0, label: "Jurisdiction", value: jurisdictions.find((j) => j.id === s("jurisdictionId"))?.label ?? "—" },
    { step: 0, label: "Description", value: s("description") || "—" },
    { step: 1, label: "Dates", value: `${s("startsAt") || "—"} to ${s("endsAt") || "—"}` },
    { step: 1, label: "Where", value: [s("city"), s("state")].filter(Boolean).join(", ") || "—" },
    ...(phone
      ? [
          { step: 1, label: "Calling hours", value: s("callFrom") && s("callUntil") && s("callTimeZone") ? callingHoursText({ callFrom: s("callFrom"), callUntil: s("callUntil"), timeZone: s("callTimeZone") }) : "—" },
          { step: 1, label: "What a caller needs", value: s("callEquipment") || "—" },
          ...(s("workMode") === "ONSITE" ? [{ step: 1, label: "Office", value: [s("officeAddress"), s("officeCheckIn")].filter(Boolean).join(" · ") || "—" }] : []),
        ]
      : [{ step: 1, label: "How each day starts", value: launchText }]),
    { step: 2, label: "Pay", value: isVolunteer(s("compensationMethod")) ? "Volunteer (unpaid)" : `$${s("payRate") || "—"} ${labelOf(COMPENSATION_METHODS, s("compensationMethod")).toLowerCase() || "—"}` },
    { step: 2, label: "Headcount", value: s("headcount") || "—" },
    { step: 2, label: "Hiring", value: list("hiringModes").map((m) => labelOf(HIRING_MODES, m)).join(", ") || "—" },
    { step: 2, label: "Cancellation notice", value: `${s("cancellationNoticeHours") || "24"} hours` },
    { step: 3, label: "Requirements", value: [on("registration") && "Circulator registration", on("badge") && "Badge", on("affidavit") && "Signed affidavit", s("training") && `Training: ${s("training")}`, on("providesTraining") && "We provide training (badges and training waived; registration and affidavit still required)"].filter(Boolean).join(", ") || "None beyond the jurisdiction's" },
    { step: 3, label: "Script", value: s("script") || "—" },
    { step: 3, label: "Canvassing app", value: s("canvassApp") ? `${labelOf(CANVASS_APPS, s("canvassApp"))}${s("toolList") ? `: ${s("toolList")}` : ""}` : "None" },
    { step: 3, label: "Contacts", value: `Emergencies: ${s("contactEmergency") || "—"} · Disputes: ${s("contactDisputes") || "—"} · Lost materials: ${s("contactLostMaterials") || "—"}` },
    { step: 4, label: "Campaign", value: `${s("affiliation") ? affiliationLabel(s("affiliation")) : "—"}${s("campaignName") ? ` · ${s("campaignName")}` : ""}` },
    { step: 4, label: "Ballot measure IDs", value: s("measureIds") || "—" },
    { step: 4, label: "Message", value: s("message") || "—" },
    { step: 4, label: "Issue positions", value: issues.join(", ") || "None disclosed" },
  ];
  return (
    <section className="space-y-3" aria-label="Review">
      {BUILDER_STEPS.slice(0, REVIEW_STEP).map((st, i) => (
        <div key={st.id} className="space-y-2">
          <h3 className="label">
            <span aria-hidden>{i + 1} · </span>
            {st.title}
          </h3>
          <dl className="list-card">
            {rows
              .filter((r) => r.step === i)
              .map((r) => (
                <div key={r.label} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                  <dt className="text-muted">{r.label}</dt>
                  <dd className="min-w-0 flex-1 whitespace-pre-line text-fg sm:text-right">{r.value}</dd>
                  <dd>
                    <button type="button" className="link text-sm" onClick={() => goTo(r.step)}>
                      Change<span className="sr-only"> {r.label}</span>
                    </button>
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      ))}
      {/* A live job is already published: the draft/publish footnote is for drafts only (the live notice above the form stands). */}
      {!live && <p className="text-hint">Saved as a draft. You publish it from the job page once every check passes, including the jurisdiction&apos;s rules.</p>}
    </section>
  );
}
