"use client";

import { OPEN_PIN_EVENT, WALK_ATTR } from "@/lib/map-events";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { foldAway, unfold } from "@/lib/fold";
import { Check, ChevronDown, CloudOff, Minus, Plus } from "lucide-react";
import { newId } from "@/lib/client-id";
import { stateOf, type OutboxAnswers, type OutboxEntry } from "@/lib/stop-outbox";
import type { PollQuestionView } from "@/lib/poll";
import { WorkerPollForm } from "@/components/stops/WorkerPollForm";
import { fieldsFor, OUTCOMES, type FieldSpec, type OutcomeKind } from "@/lib/stop-outcomes";
import type { JobType } from "@/lib/jobs";
import { DirectionsLink, StopFace, stopColor, type StopView } from "@/components/stops/StopLine";
import { OutcomeGlyph } from "@/components/stops/Outcomes";

/** What Save hands to the phone's list of doors (components/stops/WorkerStops). */
export interface SavedDoor {
  clientId: string;
  stopId: string;
  outcome: OutcomeKind;
  answers: OutboxAnswers;
}

/**
 * One stop on the worker's own walkbook: tap it to record what happened. The
 * six outcomes are big coloured tiles (colour, glyph and word together); the
 * fields under them are the work type's own and appear only where that work
 * records them.
 *
 * Save never waits for the network: the door is kept on the phone (with an id
 * made here, so it is recorded once however often it is sent) and the stop
 * takes its new colour at once. `waiting` is this stop's door while it hasn't
 * reached the server or the page hasn't caught up; `refused` is one the server
 * turned down, with its reason.
 */
export function RecordableStop({
  stop: fromServer,
  jobType,
  poll = [],
  waiting = null,
  refused = null,
  onSave,
  onDismiss,
  onRefresh,
}: {
  stop: StopView;
  jobType: JobType;
  poll?: PollQuestionView[];
  waiting?: OutboxEntry | null;
  refused?: OutboxEntry | null;
  onSave: (door: SavedDoor) => void;
  onDismiss: (clientId: string) => void;
  onRefresh: () => void;
}) {
  // What the worker last saved here shows in place of the page's own state until the page has it.
  const stop: StopView = waiting ? { ...fromServer, result: stateOf(waiting) } : fromServer;
  const unsent = !!waiting && !waiting.savedAt;
  // The server has this door as a Done of this worker's own: its poll can be asked.
  const serverDone = fromServer.result.outcome === "DONE" && !!fromServer.pollMine;
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<OutcomeKind | null>(stop.result.outcome);
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [count, setCount] = useState(0);
  const [savedNote, setSavedNote] = useState(false);
  /** Saved here just now: the row's badge and chip play their small landing (globals.css, "Walkbook doors"). */
  const [justSaved, setJustSaved] = useState(false);
  /** Counts saves, so a second save in a panel kept open (a poll job) lands again (the effect below). */
  const [saves, setSaves] = useState(0);
  /** The panel is folding shut: it is told as closed already (aria-expanded, the chevron). */
  const [closing, setClosing] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLLIElement>(null);
  /** The panel is being opened by a tap on the stop's pin, not by the row's own button. */
  const viaPin = useRef(false);
  const showRow = () => rowRef.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const panelRef = useRef<HTMLFormElement>(null);
  /** The panel and what follows it (the poll), which open and fold together. */
  const panelWrap = useRef<HTMLDivElement>(null);
  /** The panel is folding shut: a tap on the row meanwhile neither reopens it nor folds it again. */
  const folding = useRef(false);
  /** A pin (or Next door) asked for this door while its panel was folding: it opens again once the fold is done. */
  const reopen = useRef(false);
  /** The panel's opening: done once it stands at its full height. */
  const opened = useRef<Promise<void>>(Promise.resolve());
  // The panel opens out from the row instead of popping in.
  useLayoutEffect(() => {
    if (open) opened.current = unfold(panelWrap.current);
  }, [open]);
  /** Folds the panel shut, then closes it; focus goes back to the stop's own button at once. */
  const shut = () => {
    if (folding.current) return;
    folding.current = true;
    setClosing(true);
    requestAnimationFrame(() => toggleRef.current?.focus());
    void foldAway(panelWrap.current).then(() => {
      folding.current = false;
      setClosing(false);
      setOpen(false);
    });
  };
  // Keyboard and screen-reader users: into the panel when it opens, back to the stop when it closes.
  useEffect(() => {
    // The chosen tile if there is one (a reopen keeps the last outcome), else the first.
    if (!open) return;
    const pinned = viaPin.current;
    viaPin.current = false;
    (panelRef.current?.querySelector<HTMLInputElement>("input[type=radio]:checked") ?? panelRef.current?.querySelector<HTMLInputElement>("input[type=radio]"))?.focus({ preventScroll: pinned });
    // Opened from the map: the row and its panel brought to the middle of the screen, once the panel has opened to
    // its full height (measured any sooner, only the row would be centred and the panel would open below the screen).
    if (pinned) void opened.current.then(showRow);
  }, [open]);

  const fields: FieldSpec[] = chosen ? fieldsFor(jobType, chosen) : [];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Save stays focusable while it can't be used (aria-disabled), so a press then does nothing here.
    if (!chosen) return;
    const answers: OutboxAnswers = {};
    for (const f of fields) {
      if (f.kind === "bool") answers[f.key as "talked_to" | "left_literature"] = !!flags[f.key];
      else answers.signatures = count;
    }
    // A new id for every Save: the phone keeps only a stop's latest unsent door, and the server records an id once.
    onSave({ clientId: newId(), stopId: stop.id, outcome: chosen, answers });
    setSavedNote(true);
    setJustSaved(true);
    setSaves((n) => n + 1);
    // At a job with a poll the panel stays open after a Done: the poll is next, once the door has been sent.
    if (!(poll.length > 0 && chosen === "DONE")) shut();
  };

  const close = shut;
  /** Opens the panel showing what this door holds now (never what an earlier visit to the panel left in it). */
  const openPanel = () => {
    if (folding.current) return;
    setSavedNote(false);
    setJustSaved(false);
    setChosen(stop.result.outcome);
    setFlags({ talked_to: stop.result.answers.talked_to === true, left_literature: stop.result.answers.left_literature === true });
    setCount(typeof stop.result.answers.signatures === "number" ? stop.result.answers.signatures : 0);
    setOpen(true);
  };
  const toggle = () => (open ? close() : openPanel());

  // A tap on this stop's pin on the map: open the panel, as the row's own button would, and bring it into view.
  const fromPin = useRef<() => void>(() => {});
  useEffect(() => {
    fromPin.current = () => {
      if (folding.current) {
        // Folding shut: let it finish, then open it afresh (the effect below), rather than focus a panel on its way out.
        reopen.current = true;
        return;
      }
      if (open) {
        // Already open: the same place a fresh open lands, so a keyboard or screen reader follows the jump.
        (panelRef.current?.querySelector<HTMLInputElement>("input[type=radio]:checked") ?? panelRef.current?.querySelector<HTMLInputElement>("input[type=radio]"))?.focus({ preventScroll: true });
        // Once the panel stands at full height, if it is still opening.
        return void opened.current.then(showRow);
      }
      viaPin.current = true;
      openPanel();
    };
  });
  // Each save plays the badge's and chip's landing from the start, even when the row is already marked as saved.
  // Restarted, not remounted: a new badge would arrive in its new colour, and the colour's own ease would be lost.
  useEffect(() => {
    if (!saves) return;
    for (const el of rowRef.current?.querySelectorAll<HTMLElement>(".stop-badge, .stop-chip") ?? []) {
      for (const a of el.getAnimations?.() ?? []) {
        if (typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) {
          a.currentTime = 0;
          a.play();
        }
      }
    }
  }, [saves]);
  // The reopen a pin asked for during a fold, now that the panel has closed.
  useEffect(() => {
    if (!open && reopen.current) {
      reopen.current = false;
      fromPin.current();
    }
  }, [open]);
  useEffect(() => {
    const onPin = (e: Event) => {
      // While the map fills the screen its own card shows the tapped door; this row, behind it, stays as it is.
      if (document.documentElement.hasAttribute(WALK_ATTR)) return;
      if ((e as CustomEvent<string>).detail === fromServer.id) fromPin.current();
    };
    window.addEventListener(OPEN_PIN_EVENT, onPin);
    return () => window.removeEventListener(OPEN_PIN_EVENT, onPin);
  }, [fromServer.id]);
  const panelId = `rec-${stop.id}`;

  return (
    <li ref={rowRef} className="relative" data-saved={justSaved || undefined}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stopColor(stop) }} />
      <span role="status" className="sr-only">{savedNote ? (unsent ? `Stop ${stop.stopNumber} saved on this phone. It will be sent when there is signal.` : `Stop ${stop.stopNumber} saved.`) : ""}</span>
      <div className="flex min-h-16 items-center gap-1 py-2 pl-3 pr-2">
        <button ref={toggleRef} type="button" onClick={toggle} aria-expanded={open && !closing} aria-controls={panelId} className="flex min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-inner)] py-0.5 text-left focus-visible:outline-2">
          <StopFace stop={stop} waiting={unsent} extra={poll.length > 0 && stop.result.outcome === "DONE" && stop.pollMine ? `Poll ${poll.filter((q) => (stop.pollLocked ?? []).includes(q.id) || (stop.poll ?? []).some((a) => a.questionId === q.id)).length} of ${poll.length}` : null} />
          <ChevronDown aria-hidden className={`size-5 shrink-0 text-muted transition-transform ${open && !closing ? "rotate-180" : ""}`} />
        </button>
        <DirectionsLink stop={stop} />
      </div>
      {refused && (
        <div role="alert" className="space-y-2 border-t border-border px-3 py-2.5">
          <p className="text-danger-msg">
            A door you saved here ({OUTCOMES.find((o) => o.kind === refused.outcome)?.label ?? "an outcome"}) wasn&apos;t recorded: {refused.rejected}
          </p>
          <div className="flex flex-wrap gap-2">
            {refused.gone && (
              <button type="button" className="btn-secondary" onClick={onRefresh}>
                Refresh
              </button>
            )}
            <button type="button" className="btn-ghost" onClick={() => onDismiss(refused.clientId)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      {open && (
        <div ref={panelWrap}>
        <form ref={panelRef} id={panelId} onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && close()} className="space-y-4 border-t border-border bg-surface-2/50 px-3 pb-4 pt-3">
          <fieldset className="space-y-2">
            <legend className="label">What happened at this door?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {OUTCOMES.map((o) => {
                const on = chosen === o.kind;
                return (
                  <label
                    key={o.kind}
                    className="relative flex min-h-16 cursor-pointer items-center gap-2.5 rounded-[var(--radius-inner)] border-2 bg-surface p-2.5 pr-8 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)]"
                    style={{ borderColor: on ? o.color : "var(--border)", background: on ? `color-mix(in srgb, ${o.color} 16%, var(--surface))` : undefined, boxShadow: on ? `inset 0 0 0 1px ${o.color}` : undefined }}
                  >
                    <input type="radio" name="outcome" value={o.kind} checked={on} onChange={() => setChosen(o.kind)} className="sr-only" required />
                    <span className="grid size-9 shrink-0 place-items-center rounded-full" style={{ background: o.color, color: o.ink }}>
                      <OutcomeGlyph kind={o.kind} className="size-5" />
                    </span>
                    {/* Chosen is said by a mark, not only by colour. */}
                    {on && (
                      <span aria-hidden className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-fg text-surface">
                        <Check className="size-3.5" strokeWidth={3} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block text-sm font-bold leading-tight text-fg">{o.label}</span>
                      <span className="block text-xs leading-tight text-muted">{o.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {fields.length > 0 && (
            <div className="space-y-2">
              {fields.map((f) =>
                f.kind === "bool" ? (
                  <label key={f.key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-[var(--radius-inner)] border border-border bg-surface px-3 text-fg">
                    <input type="checkbox" name={f.key} checked={!!flags[f.key]} onChange={(e) => setFlags({ ...flags, [f.key]: e.target.checked })} className="size-5" />
                    <span className="font-medium">{f.label}</span>
                  </label>
                ) : (
                  <div key={f.key} className="flex min-h-12 items-center justify-between gap-3 rounded-[var(--radius-inner)] border border-border bg-surface px-3">
                    <label htmlFor={`${panelId}-${f.key}`} className="font-medium text-fg">{f.label}</label>
                    <div className="flex items-center gap-1">
                      <button type="button" className="grid size-11 place-items-center rounded-full border border-border text-fg aria-disabled:opacity-40" onClick={() => count > 0 && setCount(count - 1)} aria-disabled={count <= 0} aria-label="One fewer signature">
                        <Minus aria-hidden className="size-5" />
                      </button>
                      <input id={`${panelId}-${f.key}`} name={f.key} type="number" inputMode="numeric" min={0} max={f.max} value={count} onChange={(e) => setCount(Math.min(f.max ?? 50, Math.max(0, Math.trunc(Number(e.target.value)) || 0)))} className="field h-11 w-16 text-center text-lg font-bold" />
                      <button type="button" className="grid size-11 place-items-center rounded-full border border-border text-fg aria-disabled:opacity-40" onClick={() => count < (f.max ?? 50) && setCount(count + 1)} aria-disabled={count >= (f.max ?? 50)} aria-label="One more signature">
                        <Plus aria-hidden className="size-5" />
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          <div className="flex items-center gap-3">
            {/* aria-disabled, not disabled: a focused button that turns disabled drops focus to the page (submit ignores it). */}
            <button className="btn-primary min-h-12 flex-1 aria-disabled:cursor-not-allowed aria-disabled:opacity-50" aria-disabled={!chosen}>
              Save
            </button>
            <button type="button" className="btn-ghost min-h-12" onClick={close}>Cancel</button>
          </div>
          {savedNote && unsent && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <CloudOff aria-hidden className="size-4 shrink-0" />
              Saved on this phone. It will be sent when there is signal.
            </p>
          )}
        </form>
        {/* The poll is asked at a Done door that is saved as one (the outcome is the poll's anchor). */}
        {/* A Done still on its way: the server takes a poll only at a door it has as Done. */}
        {poll.length > 0 && stop.result.outcome === "DONE" && waiting && !serverDone && <p className="border-t border-border px-3 py-2.5 text-sm text-muted">The poll opens here once this door has been sent.</p>}
        {/* Kept while a re-saved Done is on its way: the server already has this door as theirs, and what they typed stays. */}
        {poll.length > 0 && stop.result.outcome === "DONE" && serverDone && <WorkerPollForm key={stop.id} stopId={stop.id} questions={poll} answers={stop.poll ?? []} locked={stop.pollLocked ?? []} />}
        {/* A Done carried over from an earlier holder: the poll is asked by whoever reached the door, so they record it Done themselves first (the server refuses otherwise). */}
        {poll.length > 0 && stop.result.outcome === "DONE" && !waiting && fromServer.result.outcome === "DONE" && !stop.pollMine && <p className="border-t border-border px-3 py-2.5 text-sm text-muted">This door was recorded as Done by someone else. Save it as Done yourself to ask the poll.</p>}
        {poll.length > 0 && stop.result.outcome !== "DONE" && <p className="border-t border-border px-3 py-2.5 text-sm text-muted">This job has a poll. Save this door as Done to ask it.</p>}
        </div>
      )}
    </li>
  );
}
