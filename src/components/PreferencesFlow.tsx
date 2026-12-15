"use client";

import { useActionState, useState } from "react";
import { consentToPreferences, type ConsentState } from "@/app/profile/preferences/actions";
import { Check } from "lucide-react";
import {
  boundaryText,
  CAMPAIGN_TYPES,
  CUSTOM_ISSUE_MAX,
  customIssueText,
  isListedIssue,
  IDEOLOGY_SCALES,
  ISSUE_GROUPS,
  MAX_CUSTOM_ISSUES,
  scalePointLabels,
  scaleText,
  employerFitView,
  FIT_FIELDS,
  FLOW_STEPS,
  FREE_TEXT_KINDS,
  IDENTITY_LABELS,
  identityText,
  IMPORTANCE,
  ISSUES,
  issueText,
  PARTIES,
  partyText,
  POSITIONS,
  RELATIONSHIPS,
  SHARING_MODES,
  STANCES,
  VISIBILITY_OPTIONS,
  EXPIRY_OPTIONS,
  type ExpiryChoice,
  type Boundary,
  type BoundaryKind,
  type CustomIssue,
  type FitPreferences,
  type IssueAnswer,
  type IssueKey,
  type PartyAnswer,
  type ScalePoint,
  type Stance,
  type VisibilityMode,
} from "@/lib/political-fit";

type Draft = Omit<FitPreferences, "visibilityMode"> & { visibilityMode: VisibilityMode | null };

const STEP_TITLES: Record<(typeof FLOW_STEPS)[number], string> = {
  visibility: "Who can see your answers",
  identity: "Identity and outlook",
  party: "Party relationship",
  issues: "Issue positions",
  boundaries: "Campaign boundaries",
  review: "Review and consent",
};

const box = "card";
/** The current step's visible heading: a step's choice group takes its name from it (no new wording). */
const STEP_HEADING_ID = "preferences-step-title";
const select = "field sm:w-auto sm:min-w-44";
const input = "field";
const chip = "chip";

const nullIfEmpty = <T,>(xs: T[]) => (xs.length ? xs : null);

export function PreferencesFlow({ initial, consentText }: { initial: FitPreferences | null; consentText: string }) {
  const [step, setStepRaw] = useState(0);
  // Steps you've reached stay tappable, so you can jump back (or forward
  // again) without paging through.
  // Returning workers (saved answers) can jump anywhere straight away.
  const [reached, setReached] = useState(initial ? FLOW_STEPS.length - 1 : 0);
  const setStep = (n: number | ((s: number) => number)) => {
    const next = typeof n === "function" ? n(step) : n;
    setStepRaw(next);
    setReached((r) => Math.max(r, next));
  };
  // Starts from the worker's own latest answers, or from nothing. There are
  // no pre-selected answers: the worker picks every value themselves.
  const [draft, setDraft] = useState<Draft>(
    initial ?? { visibilityMode: null, identityLabels: null, partyRelationship: null, issuePositions: null, campaignBoundaries: null, ideologyScales: null, customIssues: null }
  );
  const [state, formAction, pending] = useActionState<ConsentState, FormData>(consentToPreferences, { ok: false, message: "" });

  const key = FLOW_STEPS[step];
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const skip = (patch: Partial<Draft>) => {
    set(patch);
    setStep((s) => s + 1);
  };

  return (
    <div className="space-y-8">
      <nav aria-label="Steps" className="space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-fg">Step {step + 1} of {FLOW_STEPS.length}</span>
          <span className="text-subtle">{Math.round(((step + 1) / FLOW_STEPS.length) * 100)}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-success transition-all" style={{ width: `${((step + 1) / FLOW_STEPS.length) * 100}%` }} />
        </div>
        <ol className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {FLOW_STEPS.map((s, i) => (
            <li key={s} className="shrink-0">
              <button
                type="button"
                className={`step min-h-10 disabled:cursor-not-allowed disabled:opacity-50 ${i === step ? "step-current" : i <= reached ? "step-done" : ""}`}
                aria-current={i === step ? "step" : undefined}
                disabled={i > reached || (i > 0 && !draft.visibilityMode)}
                onClick={() => setStep(i)}
              >
                {i < step && <Check aria-hidden className="size-3.5 shrink-0" />}
                {STEP_TITLES[s]}
              </button>
            </li>
          ))}
        </ol>
        {!draft.visibilityMode && <p className="text-hint">Choose who can see your answers first — the other steps open after that.</p>}
      </nav>

      <h2 id={STEP_HEADING_ID} className="section-title text-xl">{STEP_TITLES[key]}</h2>

      {/* One list, not a card per option (#114); the words are unchanged. */}
      {key === "visibility" && (
        <fieldset className="choice-list">
          <legend className="sr-only">Visibility</legend>
          {VISIBILITY_OPTIONS.map((o) => (
            <label key={o.value} className="choice-row">
              <input type="radio" name="visibility" checked={draft.visibilityMode === o.value} onChange={() => set({ visibilityMode: o.value })} />
              <span>
                <span className="text-fg">{o.label}</span>
                <span className="mt-0.5 block text-sm font-normal text-muted">{o.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {key === "identity" && <IdentityStep draft={draft} set={set} />}
      {key === "party" && <PartyStep value={draft.partyRelationship} onChange={(p) => set({ partyRelationship: p })} />}
      {key === "issues" && (
        <IssuesStep
          value={draft.issuePositions}
          onChange={(v) => set({ issuePositions: v })}
          custom={draft.customIssues ?? []}
          onCustomChange={(c) => set({ customIssues: nullIfEmpty(c) })}
        />
      )}
      {key === "boundaries" && <BoundariesStep value={draft.campaignBoundaries ?? []} onChange={(b) => set({ campaignBoundaries: nullIfEmpty(b) })} />}

      {key === "review" && draft.visibilityMode && (
        <Review draft={draft as FitPreferences} setDraft={(d) => setDraft(d)} consentText={consentText} formAction={formAction} pending={pending} state={state} />
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-6">
        {step > 0 && (
          <button type="button" className="btn-secondary" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        {key !== "review" && (
          <button
            type="button"
            disabled={key === "visibility" && !draft.visibilityMode}
            className="btn-primary"
            onClick={() => setStep(step + 1)}
          >
            Next
          </button>
        )}
        {key === "identity" && <button type="button" className="btn-ghost" onClick={() => skip({ identityLabels: null })}>Prefer not to answer</button>}
        {key === "party" && <button type="button" className="btn-ghost" onClick={() => skip({ partyRelationship: null })}>Prefer not to answer</button>}
        {key === "issues" && <button type="button" className="btn-ghost" onClick={() => skip({ issuePositions: null })}>Prefer not to answer</button>}
        {key === "boundaries" && <button type="button" className="btn-ghost" onClick={() => skip({ campaignBoundaries: null })}>No boundaries</button>}
      </div>
    </div>
  );
}

function IdentityStep({ draft, set }: { draft: Draft; set: (p: Partial<Draft>) => void }) {
  const labels = draft.identityLabels ?? [];
  const other = labels.find((l) => l.label === "other");
  const toggle = (label: (typeof IDENTITY_LABELS)[number]) => {
    const has = labels.some((l) => l.label === label);
    const next = has ? labels.filter((l) => l.label !== label) : [...labels, label === "other" ? { label, text: "" } : { label }];
    set({ identityLabels: nullIfEmpty(next) });
  };
  return (
    <div className="space-y-3">
      <p className="text-muted-sm">Pick any that describe you, or none.</p>
      <div className="flex flex-wrap gap-2">
        {IDENTITY_LABELS.map((l) => (
          <label key={l} className={chip}>
            <input type="checkbox" checked={labels.some((x) => x.label === l)} onChange={() => toggle(l)} />
            {l}
          </label>
        ))}
      </div>
      {other && (
        <label className="block space-y-1.5">
          <span className="label">In your own words</span>
          <input
            className={`${input} w-full`}
            maxLength={60}
            value={other.text ?? ""}
            onChange={(e) => set({ identityLabels: labels.map((l) => (l.label === "other" ? { ...l, text: e.target.value } : l)) })}
          />
        </label>
      )}
      <section className="space-y-1 pt-3">
        <h3 className="font-medium text-fg">Where you stand</h3>
        <p className="text-muted-sm">Place yourself on any of these, in your own estimation. Leave the rest blank.</p>
        <ul className="list-card">
          {IDEOLOGY_SCALES.map((sc) => {
            const a = draft.ideologyScales?.[sc.key];
            return (
              <li key={sc.key} className="flex flex-col gap-2 p-3 text-sm text-fg sm:flex-row sm:items-center sm:justify-between">
                <span>{sc.label}</span>
                <select
                  className={select}
                  aria-label={sc.label}
                  value={a?.point ?? ""}
                  onChange={(e) => {
                    const next = { ...(draft.ideologyScales ?? {}) };
                    if (e.target.value) next[sc.key] = { ...a, point: e.target.value as ScalePoint };
                    else delete next[sc.key];
                    set({ ideologyScales: Object.keys(next).length ? next : null });
                  }}
                >
                  <option value="">Not answered</option>
                  {scalePointLabels(sc.key).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function PartyStep({ value, onChange }: { value: PartyAnswer | null; onChange: (p: PartyAnswer | null) => void }) {
  const rel = RELATIONSHIPS.find((r) => r.value === value?.relationship);
  const needsText = value?.relationship === "other" || value?.party === "other";
  return (
    <div className="space-y-3">
      <p className="text-muted-sm">
        How you relate to political parties, in your own terms. This is not your voter registration, and Turfcut never looks that up.
      </p>
      {/* Named by the visible step heading ("Party relationship"), so the radio group isn't announced nameless. */}
      <fieldset className="choice-list" aria-labelledby={STEP_HEADING_ID}>
        {RELATIONSHIPS.map((r) => (
          <label key={r.value} className="choice-row text-sm">
            <input
              type="radio"
              name="relationship"
              checked={value?.relationship === r.value}
              onChange={() => onChange({ relationship: r.value, shared: value?.shared })}
            />
            {r.label}
          </label>
        ))}
      </fieldset>
      {rel?.needsParty && (
        <label className="block space-y-1.5">
          <span className="label">Party</span>
          <select
            className={select}
            value={value?.party ?? ""}
            onChange={(e) => onChange({ ...value!, party: (e.target.value || undefined) as PartyAnswer["party"], text: undefined })}
          >
            <option value="">Choose…</option>
            {PARTIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      )}
      {needsText && (
        <label className="block space-y-1.5">
          <span className="label">In your own words</span>
          <input className={`${input} w-full`} maxLength={60} value={value?.text ?? ""} onChange={(e) => onChange({ ...value!, text: e.target.value })} />
        </label>
      )}
    </div>
  );
}

function IssuesStep({
  value,
  onChange,
  custom,
  onCustomChange,
}: {
  value: FitPreferences["issuePositions"];
  onChange: (v: FitPreferences["issuePositions"]) => void;
  custom: CustomIssue[];
  onCustomChange: (c: CustomIssue[]) => void;
}) {
  const [newIssue, setNewIssue] = useState("");
  // No pre-selected answer: the worker picks the position before the issue can be added.
  const [newPosition, setNewPosition] = useState<IssueAnswer["position"] | "">("");
  const update = (k: IssueKey, a: IssueAnswer | null) => {
    const next = { ...(value ?? {}) };
    if (a) next[k] = a;
    else delete next[k];
    onChange(Object.keys(next).length ? next : null);
  };
  const updateCustom = (i: number, c: CustomIssue | null) =>
    onCustomChange(c ? custom.map((x, j) => (j === i ? c : x)) : custom.filter((_, j) => j !== i));
  const trimmed = newIssue.trim().replace(/\s+/g, " ");
  const duplicate = custom.some((c) => c.text.toLowerCase() === trimmed.toLowerCase());
  const listed = isListedIssue(trimmed);
  return (
    <div className="space-y-4">
      <p className="text-muted-sm">Answer only the issues you choose. Leave the rest blank.</p>
      {ISSUE_GROUPS.map((g) => (
        <section key={g.key} className="space-y-1">
          <h3 className="font-medium text-fg">{g.label}</h3>
          <ul className="list-card">
            {ISSUES.filter((i) => i.group === g.key).map((i) => (
              <li key={i.key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-fg">{i.label}</span>
                <PositionSelects label={i.label} value={value?.[i.key]} onChange={(a) => update(i.key, a)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="space-y-2">
        <h3 className="font-medium text-fg">Issues in your own words</h3>
        <p className="text-muted-sm">
          Add up to {MAX_CUSTOM_ISSUES} issues that aren&apos;t listed. They never change which jobs you&apos;re matched with.
          Describe the issue, not yourself: leave out your religion, race, gender and contact details.
        </p>
        {custom.length > 0 && (
          <ul className="list-card">
            {custom.map((c, i) => (
              <li key={c.text} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-fg">{c.text}</span>
                <span className="flex flex-col gap-2 sm:flex-row">
                  <PositionSelects label={c.text} value={c} required onChange={(a) => a && updateCustom(i, { ...a, text: c.text })} />
                  <button type="button" className="btn-ghost btn-sm" onClick={() => updateCustom(i, null)}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {custom.length < MAX_CUSTOM_ISSUES && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className={`${input} sm:flex-1`}
              maxLength={CUSTOM_ISSUE_MAX}
              placeholder="An issue you care about"
              aria-label="An issue you care about"
              value={newIssue}
              onChange={(e) => setNewIssue(e.target.value)}
            />
            <select className={select} aria-label="Your position on it" value={newPosition} onChange={(e) => setNewPosition(e.target.value as IssueAnswer["position"] | "")}>
              <option value="">Your position…</option>
              {POSITIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
            <button
              type="button"
              className="btn-secondary"
              disabled={!trimmed || !newPosition || duplicate || listed}
              onClick={() => {
                if (!newPosition) return;
                onCustomChange([...custom, { text: trimmed, position: newPosition }]);
                setNewIssue("");
                setNewPosition("");
              }}
            >
              Add
            </button>
          </div>
        )}
        {duplicate && <p className="text-hint">You&apos;ve already added that one.</p>}
        {listed && <p className="text-hint">That one is listed above: answer it there.</p>}
      </section>
    </div>
  );
}

/** A position and an optional importance for one issue. `required`: no "Not answered" (an added issue is removed instead). */
function PositionSelects({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: IssueAnswer | undefined;
  onChange: (a: IssueAnswer | null) => void;
  required?: boolean;
}) {
  const a = value;
  return (
    <span className="flex flex-col gap-2 sm:flex-row">
      <select
        className={select}
        aria-label={`${label} position`}
        value={a?.position ?? ""}
        onChange={(e) =>
          onChange(
            e.target.value
              ? { ...a, position: e.target.value as IssueAnswer["position"], ...(e.target.value === "private" ? { shared: undefined } : {}) }
              : null
          )
        }
      >
        {!required && <option value="">Not answered</option>}
        {POSITIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      {a && (
        <select
          className={select}
          value={a.importance ?? ""}
          onChange={(e) => onChange({ ...a, importance: (e.target.value || undefined) as IssueAnswer["importance"] })}
          aria-label={`${label} importance`}
        >
          <option value="">Importance (optional)</option>
          {IMPORTANCE.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      )}
    </span>
  );
}

function StanceSelect({ label, value, onChange }: { label: string; value: Stance | ""; onChange: (s: Stance | "") => void }) {
  return (
    <li className="flex flex-col gap-2 p-3 text-sm text-fg sm:flex-row sm:items-center sm:justify-between">
      <span>{label}</span>
      <select className={select} value={value} onChange={(e) => onChange(e.target.value as Stance | "")}>
        <option value="">No preference</option>
        {STANCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </li>
  );
}

function BoundariesStep({ value, onChange }: { value: Boundary[]; onChange: (b: Boundary[]) => void }) {
  const [freeKind, setFreeKind] = useState<(typeof FREE_TEXT_KINDS)[number]>("organization");
  const [freeTarget, setFreeTarget] = useState("");
  const stanceOf = (kind: BoundaryKind, target: string): Stance | "" => value.find((b) => b.kind === kind && b.target === target)?.stance ?? "";
  const setStance = (kind: BoundaryKind, target: string, stance: Stance | "") => {
    const rest = value.filter((b) => !(b.kind === kind && b.target === target));
    const prev = value.find((b) => b.kind === kind && b.target === target);
    onChange(stance ? [...rest, { kind, target, stance, shared: prev?.shared }] : rest);
  };
  const stanceProps = (kind: BoundaryKind, target: string) => ({
    value: stanceOf(kind, target),
    onChange: (st: Stance | "") => setStance(kind, target, st),
  });
  const named = value.filter((b) => (FREE_TEXT_KINDS as readonly string[]).includes(b.kind));

  return (
    <div className="space-y-4">
      <section className="space-y-1">
        <h3 className="font-medium text-fg">Types of campaign</h3>
        <ul className="list-card">
          {CAMPAIGN_TYPES.map((c) => <StanceSelect key={c.value} label={c.label} {...stanceProps("campaign_type", c.value)} />)}
        </ul>
      </section>
      <section className="space-y-1">
        <h3 className="font-medium text-fg">Campaigns run by a party</h3>
        <ul className="list-card">
          {PARTIES.filter((p) => p !== "other").map((p) => <StanceSelect key={p} label={`${p} party`} {...stanceProps("party", p)} />)}
        </ul>
      </section>
      <section className="space-y-1">
        <h3 className="font-medium text-fg">Issue categories</h3>
        {ISSUE_GROUPS.map((g) => (
          <div key={g.key} className="space-y-1 pt-2">
            <h4 className="text-sm text-muted">{g.label}</h4>
            <ul className="list-card">
              {ISSUES.filter((i) => i.group === g.key).map((i) => <StanceSelect key={i.key} label={i.label} {...stanceProps("issue", i.key)} />)}
            </ul>
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <h3 className="font-medium text-fg">Specific organizations, candidates or measures</h3>
        {named.length > 0 && (
          <ul className="list-card">
            {named.map((b) => (
              <li key={`${b.kind}:${b.target}`} className="flex flex-col gap-2 p-3 text-sm text-fg sm:flex-row sm:items-center sm:justify-between">
                <span>{b.kind}: {b.target}</span>
                <span className="flex flex-col gap-2 sm:flex-row">
                  <select className={select} value={b.stance} onChange={(e) => setStance(b.kind, b.target, e.target.value as Stance)}>
                    {STANCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setStance(b.kind, b.target, "")}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <select className={select} value={freeKind} onChange={(e) => setFreeKind(e.target.value as typeof freeKind)}>
            {FREE_TEXT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <input className={`${input} sm:flex-1`} maxLength={100} placeholder="Name" value={freeTarget} onChange={(e) => setFreeTarget(e.target.value)} />
          <button
            type="button"
            className="btn-secondary"
            disabled={!freeTarget.trim()}
            onClick={() => {
              setStance(freeKind, freeTarget.trim(), "do_not_match");
              setFreeTarget("");
            }}
          >
            Add
          </button>
        </div>
        <p className="text-hint">Added entries start as &quot;Do not match me&quot;; change the stance in the list.</p>
      </section>
    </div>
  );
}

function Share({
  show,
  checked,
  onChange,
  disabled,
}: {
  show: boolean;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  if (!show) return null;
  return (
    <label className="chip min-h-9 shrink-0 text-xs">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {disabled ? "Private" : "Share with organizations"}
    </label>
  );
}

function Review({
  draft,
  setDraft,
  consentText,
  formAction,
  pending,
  state,
}: {
  draft: FitPreferences;
  setDraft: (d: FitPreferences) => void;
  consentText: string;
  formAction: (fd: FormData) => void;
  pending: boolean;
  state: ConsentState;
}) {
  const mode = VISIBILITY_OPTIONS.find((o) => o.value === draft.visibilityMode)!;
  const [expiryOption, setExpiryOption] = useState<string>("");
  const [expiryDate, setExpiryDate] = useState("");
  const expiry: ExpiryChoice | null =
    expiryOption === "6" || expiryOption === "12"
      ? { kind: "months", months: Number(expiryOption) as 6 | 12 }
      : expiryOption === "date" && expiryDate
        ? { kind: "date", date: expiryDate }
        : expiryOption === "none"
          ? { kind: "none" }
          : null;
  const canShare = SHARING_MODES.includes(draft.visibilityMode);


  const row = (label: string, share: React.ReactNode, key: string) => (
    <li key={key} className="flex flex-col gap-2 py-2 text-sm text-fg sm:flex-row sm:items-center sm:justify-between">
      <span>{label}</span>
      {share}
    </li>
  );

  const empty = <p className="text-sm text-subtle">Not answered</p>;
  // Preview as an organization the worker works with, whose campaign agrees
  // with each of the worker's positions (the most that could ever show).
  const bestCase = {
    issues: Object.fromEntries(
      Object.entries(draft.issuePositions ?? {}).flatMap(([k, a]) =>
        a.position.includes("support") ? [[k, "support"]] : a.position.includes("oppose") ? [[k, "oppose"]] : []
      )
    ),
  };
  const preview = employerFitView(draft, { orgHasRelationship: true, campaign: bestCase });

  return (
    <div className="space-y-4">
      <div className={box}>
        <p className="fieldset-title">Visibility</p>
        <span className="tag-accent">{mode.label}</span>
        <p className="text-muted-sm mt-2">{mode.description}</p>
        {canShare && (
          <p className="text-hint mt-2">Approve each answer below that organizations may see. Nothing is shared unless you tick it.</p>
        )}
      </div>

      <section className={box}>
        <h3 className="fieldset-title">Identity labels</h3>
        {draft.identityLabels ? (
          <ul>
            {draft.identityLabels.map((a, i) =>
              row(
                identityText(a),
                <Share
                  show={canShare}
                  checked={!!a.shared}
                  onChange={(v) => setDraft({ ...draft, identityLabels: draft.identityLabels!.map((x, j) => (j === i ? { ...x, shared: v || undefined } : x)) })}
                />,
                `${a.label}:${a.text ?? ""}`
              )
            )}
          </ul>
        ) : empty}
      </section>

      <section className={box}>
        <h3 className="fieldset-title">Where you stand</h3>
        {draft.ideologyScales ? (
          <ul>
            {IDEOLOGY_SCALES.flatMap((sc) => {
              const a = draft.ideologyScales?.[sc.key];
              if (!a) return [];
              return [
                row(
                  scaleText(sc.key, a),
                  <Share
                    show={canShare}
                    checked={!!a.shared}
                    onChange={(v) => setDraft({ ...draft, ideologyScales: { ...draft.ideologyScales, [sc.key]: { ...a, shared: v || undefined } } })}
                  />,
                  sc.key
                ),
              ];
            })}
          </ul>
        ) : empty}
        {canShare && <p className="text-hint mt-2">A shared one is shown, as you placed yourself, to organizations you work with.</p>}
      </section>

      <section className={box}>
        <h3 className="fieldset-title">Party relationship</h3>
        {draft.partyRelationship ? (
          <ul>
            {row(
              partyText(draft.partyRelationship),
              <Share show={canShare} checked={!!draft.partyRelationship.shared} onChange={(v) => setDraft({ ...draft, partyRelationship: { ...draft.partyRelationship!, shared: v || undefined } })} />,
              "party"
            )}
          </ul>
        ) : empty}
      </section>

      <section className={box}>
        <h3 className="fieldset-title">Issue positions</h3>
        {draft.issuePositions ? (
          <ul>
            {Object.entries(draft.issuePositions).map(([k, a]) =>
              row(
                issueText(k, a),
                <Share
                  show={canShare}
                  checked={!!a.shared}
                  disabled={a.position === "private"}
                  onChange={(v) => setDraft({ ...draft, issuePositions: { ...draft.issuePositions, [k]: { ...a, shared: v || undefined } } })}
                />,
                k
              )
            )}
          </ul>
        ) : empty}
        {canShare && (
          <p className="text-hint mt-2">
            Organizations never see this list. A shared position only appears as agreement with a position the campaign has publicly disclosed.
          </p>
        )}
      </section>

      <section className={box}>
        <h3 className="fieldset-title">Issues in your own words</h3>
        {draft.customIssues ? (
          <ul>
            {draft.customIssues.map((c, i) =>
              row(
                customIssueText(c),
                <Share
                  show={canShare}
                  checked={!!c.shared}
                  disabled={c.position === "private"}
                  onChange={(v) => setDraft({ ...draft, customIssues: draft.customIssues!.map((x, j) => (j === i ? { ...x, shared: v || undefined } : x)) })}
                />,
                c.text
              )
            )}
          </ul>
        ) : empty}
        {canShare && (
          <p className="text-hint mt-2">
            A shared one is shown, in your words and with your position, to organizations you work with, whether or not their campaign agrees.
          </p>
        )}
      </section>

      <section className={box}>
        <h3 className="fieldset-title">Campaign boundaries</h3>
        {draft.campaignBoundaries ? (
          <ul>
            {draft.campaignBoundaries.map((b, i) =>
              row(
                boundaryText(b),
                b.stance === "actively_interested" || b.stance === "open_to" ? (
                  <Share
                  show={canShare}
                    checked={!!b.shared}
                    onChange={(v) => setDraft({ ...draft, campaignBoundaries: draft.campaignBoundaries!.map((x, j) => (j === i ? { ...x, shared: v || undefined } : x)) })}
                  />
                ) : canShare ? (
                  <span className="text-hint">Used for matching only</span>
                ) : null,
                `${b.kind}:${b.target}`
              )
            )}
          </ul>
        ) : empty}
      </section>

      <div className="card-flat">
        <p className="font-medium text-fg">Preview: what organizations see</p>
        <p className="text-hint mt-1">
          {canShare && draft.visibilityMode === "APPLIED_TO"
            ? "An organization you work with, if its campaign agreed with every position you shared:"
            : "Every organization:"}
        </p>
        <dl className="mt-3 divide-y divide-border text-sm">
          {FIT_FIELDS.map((f) => {
            const v = draft.visibilityMode === "APPLIED_TO" ? preview.fields[f.key] : { shared: false as const };
            return (
              <div key={f.key} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="text-muted">{f.label}</dt>
                <dd className="text-fg sm:text-right">{v.shared ? v.lines.join(" · ") : "Not shared"}</dd>
              </div>
            );
          })}
        </dl>
        {draft.visibilityMode === "APPLIED_TO" && (
          <p className="text-hint mt-2">Every other organization sees &quot;not shared&quot; for everything.</p>
        )}
      </div>

      <form action={formAction} className="space-y-3">
        <input type="hidden" name="payload" value={JSON.stringify(draft)} />
        <input type="hidden" name="expiry" value={JSON.stringify(expiry)} />
        <fieldset className="card space-y-2">
          <legend className="fieldset-title px-1">When should this consent expire?</legend>
          <div className="choice-rows">
          {EXPIRY_OPTIONS.map((o) => (
            <label key={o.value} className="choice-row text-sm">
              <input type="radio" name="expiryOption" value={o.value} checked={expiryOption === o.value} onChange={() => setExpiryOption(o.value)} />
              {o.label}
            </label>
          ))}
          </div>
          {expiryOption === "date" && (
            <input type="date" className={input} value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} required />
          )}
          <p className="text-hint">
            After it expires, organizations see &quot;not shared&quot; and nothing is used for matching until you reconfirm.
          </p>
        </fieldset>
        <label className="card flex gap-3 text-sm leading-relaxed text-fg">
          <input type="checkbox" name="consent" value="yes" required />
          <span>{consentText}</span>
        </label>
        <button type="submit" disabled={pending || !expiry} className="btn-primary w-full sm:w-auto">
          {pending ? "Saving…" : "I consent — save"}
        </button>
        <p aria-live="polite" className={state.ok ? "text-success-msg" : "text-danger-msg"}>{state.message}</p>
      </form>
    </div>
  );
}
