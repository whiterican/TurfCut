"use client";

import { useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveSharingChoices, type SharingFormState } from "@/app/profile/sharing/actions";
import {
  AUDIENCE_OPTIONS,
  MAX_TRAVEL_MILES,
  PART_DETAILS,
  SHARE_PARTS,
  SHARING_COPY,
  SHARING_TEXT_VERSION,
  normalizeArea,
  unplacedAreaWarning,
  type ShareAudience,
  type SharePart,
  type SharingChoices,
  type WorkType,
} from "@/lib/sharing";

const initial: SharingFormState = { ok: false, message: "", errors: {} };
// Every work type has a label (SHARING_COPY.workTypeLabels satisfies Record<WorkType, string>).
const WORK_TYPES: Array<{ value: WorkType; label: string }> = (Object.keys(SHARING_COPY.workTypeLabels) as WorkType[]).map((value) => ({ value, label: SHARING_COPY.workTypeLabels[value] }));

/**
 * Profile → Who sees what. Every part of the profile gets one of three
 * audiences; findability is separate and off by default. Fields are
 * controlled and the form submits from onSubmit (not <form action>), so
 * React never resets it: what's on screen is always what the worker chose
 * and what the next save sends.
 */
export function SharingForm({ choices, unplacedArea = null }: { choices: SharingChoices; /** The saved home area, when findable and Turfcut can't place it. */ unplacedArea?: string | null }) {
  const [state, setState] = useState<SharingFormState>(initial);
  const [pending, start] = useTransition();
  const inFlight = useRef(false);
  const [audiences, setAudiences] = useState<Record<SharePart, ShareAudience>>(choices.audiences);
  const [findable, setFindable] = useState(choices.findable);
  const [workTypes, setWorkTypes] = useState<WorkType[]>(choices.workTypes);
  const [homeArea, setHomeArea] = useState(choices.homeArea ?? "");
  const [travelMiles, setTravelMiles] = useState(choices.travelMiles?.toString() ?? "");
  const e = state.ok ? {} : state.errors;
  const errId = (k: string) => (e[k] ? `err-${k}` : undefined);
  const err = (k: string) => e[k] && <p id={`err-${k}`} className="text-danger-msg">{e[k]}</p>;
  const failed = Object.keys(e);
  // Compared as saved (trimmed, spaces made one), so a trailing space from the keyboard doesn't hide it.
  const showUnplaced = findable && !!unplacedArea && normalizeArea(homeArea) === unplacedArea;
  const onSubmit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const fd = new FormData(ev.currentTarget);
    start(async () => {
      try {
        const r = await saveSharingChoices(state, fd);
        setState(r);
        // Saved while not findable: the server kept no place or distance, so neither does the screen.
        if (r.ok && !fd.get("findable")) {
          setWorkTypes([]);
          setHomeArea("");
          setTravelMiles("");
        }
      } catch (err) {
        unstable_rethrow(err);
        setState({ ok: false, message: "Couldn't reach Turfcut, so this may not have saved. Your choices are still here; try again.", errors: {} });
      } finally {
        inFlight.current = false;
      }
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      {/* The wording this form was drawn with; a save across a wording change is refused. */}
      <input type="hidden" name="textVersion" value={SHARING_TEXT_VERSION} />
      {failed.length > 0 && (
        <p role="alert" className="alert-warning">
          Nothing was saved. Check {failed.map((k) => (k in PART_DETAILS ? PART_DETAILS[k as SharePart].label : k === "workTypes" ? "work types" : k === "homeArea" ? "city or ZIP" : k === "travelMiles" ? "travel distance" : "your choices")).join(", ")}.
        </p>
      )}
      {SHARE_PARTS.map((part) => (
        // One card per part, its audiences as rows (#114: not a card per option). Words unchanged.
        <fieldset key={part} className={`card space-y-1 ${e[part] ? "border-[var(--danger)]" : ""}`} aria-describedby={errId(part)}>
          <legend className="float-left w-full space-y-0.5">
            <span className="block font-semibold text-fg">{PART_DETAILS[part].label}</span>
            <span className="text-muted-sm block font-normal">{PART_DETAILS[part].covers}</span>
          </legend>
          <div className="choice-rows clear-both pt-1">
            {AUDIENCE_OPTIONS.map((o) => (
              <label key={o.value} className="choice-row text-sm">
                <input
                  type="radio"
                  name={`audience.${part}`}
                  value={o.value}
                  checked={audiences[part] === o.value}
                  onChange={() => setAudiences((a) => ({ ...a, [part]: o.value }))}
                />
                {o.label}
              </label>
            ))}
          </div>
          {err(part)}
        </fieldset>
      ))}
      <p className="text-hint">{SHARING_COPY.approvedHint}</p>
      {/* Page level: "signing up to volunteer counts as applying" changes every part's first audience, not only this one. */}
      <p className="text-hint">{SHARING_COPY.volunteerHint}</p>

      <fieldset className="card space-y-4">
        <legend className="sr-only">Findability</legend>
        <label className="toggle">
          {/* `switch` is Safari's native switch, which gives the light tick on iPhone. */}
          <input
            type="checkbox"
            role="switch"
            switch=""
            name="findable"
            checked={findable}
            onChange={(ev) => setFindable(ev.target.checked)}
            aria-describedby="findable-help"
          />
          {SHARING_COPY.findableLabel}
        </label>
        <p id="findable-help" className="text-muted-sm">{SHARING_COPY.findableHelp}</p>
        {/* The saved place can't be placed: shown while the field still holds it (an edit is checked when saved). */}
        {showUnplaced && <p id="unplaced-area" className="alert-warning text-sm">{unplacedAreaWarning(unplacedArea!)}</p>}
        {/* Disabled while off: nothing hidden is submitted or checked. */}
        <fieldset disabled={!findable} className={findable ? "space-y-4" : "hidden"}>
          <legend className="sr-only">Where and what</legend>
          <fieldset className="space-y-1.5" aria-describedby={errId("workTypes")}>
            <legend className="label">{SHARING_COPY.workTypesLabel}</legend>
            <div className="flex flex-wrap gap-2">
              {WORK_TYPES.map((t) => (
                <label key={t.value} className="chip">
                  <input
                    type="checkbox"
                    name="workTypes"
                    value={t.value}
                    checked={workTypes.includes(t.value)}
                    onChange={(ev) => setWorkTypes((w) => (ev.target.checked ? [...w, t.value] : w.filter((x) => x !== t.value)))}
                    className="sr-only"
                  />
                  {t.label}
                </label>
              ))}
            </div>
            {err("workTypes")}
          </fieldset>
          <label className="block space-y-1.5">
            <span className="label">{SHARING_COPY.homeAreaLabel}</span>
            <input
              name="homeArea"
              className="field max-w-80"
              maxLength={80}
              autoComplete="off"
              value={homeArea}
              onChange={(ev) => setHomeArea(ev.target.value)}
              placeholder="Denver, CO or 80202"
              aria-invalid={e.homeArea ? true : undefined}
              aria-describedby={[errId("homeArea"), showUnplaced ? "unplaced-area" : undefined].filter(Boolean).join(" ") || undefined}
            />
            {err("homeArea")}
          </label>
          <label className="block space-y-1.5">
            <span className="label">{SHARING_COPY.travelMilesLabel(MAX_TRAVEL_MILES)}</span>
            <input
              name="travelMiles"
              inputMode="numeric"
              pattern="[0-9]*"
              className="field max-w-32"
              value={travelMiles}
              onChange={(ev) => setTravelMiles(ev.target.value)}
              aria-invalid={e.travelMiles ? true : undefined}
              aria-describedby={errId("travelMiles")}
            />
            {err("travelMiles")}
          </label>
        </fieldset>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state.message && <p role="status" className={state.ok ? "text-success-msg" : "text-danger-msg"}>{state.message}</p>}
      </div>
    </form>
  );
}
