"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, CloudOff, Maximize2, Minus, Plus, X } from "lucide-react";
import { WalkbookMap, type StopView } from "@/components/WalkbookStops";
import { DirectionsLink, placeOf, stopColor, stopInk, streetOf } from "@/components/stops/StopLine";
import { OutcomeGlyph } from "@/components/stops/Outcomes";
import { newId } from "@/lib/client-id";
import { OPEN_PIN_EVENT, WALK_ATTR } from "@/lib/map-events";
import { dismiss, enqueue, entries, flush, nextToDo, overlayByStop, stateOf, subscribe, type OutboxAnswers, type OutboxEntry } from "@/lib/stop-outbox";
import { answersFor, doorInHand, DOOR_SETTLE_MS, tapOutcome } from "@/lib/walk-card";
import { fieldsFor, OUTCOMES, outcomeLook, type OutcomeKind } from "@/lib/stop-outcomes";
import type { JobType } from "@/lib/jobs";

const NONE: OutboxEntry[] = [];
/** The clock, read only when something is tapped. */
const clock = () => Date.now();

/** What the full-screen map needs to record a door itself. Without it the map only shows. */
export interface WalkRecord {
  jobType: JobType;
  /** This hand-over of the book (its id), kept with each door saved, as the list does. */
  holding?: string;
  /** The job has a poll: it is asked in the list, at a door saved as Done. */
  hasPoll?: boolean;
}

/**
 * The worker's own walkbook map. It reads the same list of doors saved on this phone as the stops beside it, so the
 * two never disagree: a door recorded with no signal takes its colour here at once, and the map moves on to the same
 * "Next door" the list offers (the first door, in walking order, with nothing recorded). It opens close on that door,
 * where houses can be told apart, with its dot ringed. Once every door has an outcome it shows them all.
 *
 * "Full map" fills the screen with it. One card at the foot is the door in hand: its number and address, the way
 * there, and the six outcomes. A tap on an outcome saves it (through the same list of doors on the phone, so it works
 * with no signal) and the door stays in the card, now in its colour, until "Next door" is tapped: the card never
 * changes door under a thumb. A door that already holds an outcome is never replaced by one tap (lib/walk-card).
 * A tap on any dot puts that door in the card.
 */
export function WorkerMap({ userId, stops, className, name, record }: { userId: string; stops: StopView[]; className?: string; /** The walkbook's name, for the full-screen map's label. */ name?: string; record?: WalkRecord }) {
  const router = useRouter();
  const items = useSyncExternalStore(subscribe, () => entries(userId), () => NONE);
  // Every door this phone holds counts, however long ago it was saved (0: no cut-off by the clock).
  const overlay = useMemo(() => overlayByStop(items, 0), [items]);
  const shown = useMemo(() => stops.map((s) => (overlay.has(s.id) ? { ...s, result: stateOf(overlay.get(s.id)!) } : s)), [stops, overlay]);
  const next = nextToDo(stops, overlay);

  const [full, setFull] = useState(false);
  /** The door the worker picked (a dot, or the arrows). Null: follow the next door to do. */
  const [picked, setPicked] = useState<string | null>(null);
  const shell = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  /** The last door offered for another try, so the offer moves round the ones still to come back to. */
  const [lastOffered, setLastOffered] = useState<string | null>(null);
  /** What the last send said, when it could not send (sign in again, and the like). */
  const [problem, setProblem] = useState<string | null>(null);
  /** Said to a screen reader after a save; outside the card, which changes door. */
  const [said, setSaid] = useState("");
  const inHand = full ? doorInHand(shown, picked, next) : null;
  // Once no door is blank: a door to come back to, or one where nobody was home, offered and never jumped to.
  const again = full && !inHand && next && next.why !== "new" ? nextToDo(stops, overlay, lastOffered) : null;
  /** When the card last changed door: a save straight after is a second tap meant for the door before. */
  const settledAt = useRef(0);
  const done = shown.filter((s) => s.result.outcome).length;

  const close = useCallback(() => {
    setFull(false);
    setPicked(null);
    setSaid("");
    requestAnimationFrame(() => opener.current?.focus());
  }, []);

  // While it fills the screen: the page behind neither scrolls nor answers a dot (the card does), and the bars that
  // sit over the page stand down (globals.css reads the mark on the root).
  useEffect(() => {
    if (!full) return;
    const root = document.documentElement;
    const was = document.body.style.overflow;
    root.setAttribute(WALK_ATTR, "");
    document.body.style.overflow = "hidden";
    closer.current?.focus();
    return () => {
      root.removeAttribute(WALK_ATTR);
      document.body.style.overflow = was;
    };
  }, [full]);
  useEffect(() => {
    if (!full) return;
    const mine = new Set(stops.map((s) => s.id));
    const onPin = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (mine.has(id)) setPicked(id);
    };
    window.addEventListener(OPEN_PIN_EVENT, onPin);
    return () => window.removeEventListener(OPEN_PIN_EVENT, onPin);
  }, [full, stops]);

  // Escape closes; Tab stays inside while the map fills the screen. On the document, not the shell: a door that
  // has just been saved takes its button away with it, and focus is then on the page itself.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      const box = shell.current;
      if (!box) return;
      // A sheet opened from the card (the way there) handles its own keys.
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        return close();
      }
      if (e.key !== "Tab") return;
      const stopsHere = [...box.querySelectorAll<HTMLElement>("button, a[href], input, [tabindex]:not([tabindex='-1'])")].filter((n) => n.offsetParent !== null);
      if (!stopsHere.length) return;
      const first = stopsHere[0];
      const last = stopsHere[stopsHere.length - 1];
      const at = document.activeElement;
      if (!at || !box.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [full, close]);
  // The card changed door under the worker's finger (a save moved the walk on): focus goes to the new door's card,
  // which a screen reader then reads.
  const card = useRef<HTMLDivElement>(null);
  const inHandId = inHand?.id ?? null;
  useEffect(() => {
    settledAt.current = Date.now();
    if (full && card.current && !shell.current?.contains(document.activeElement)) card.current.focus({ preventScroll: true });
  }, [full, inHandId]);

  const save = (stop: StopView, outcome: OutcomeKind, answers: OutboxAnswers) => {
    if (!record || Date.now() - settledAt.current < DOOR_SETTLE_MS) return;
    enqueue(userId, { clientId: newId(), stopId: stop.id, outcome, answers, ...(record.holding ? { holding: record.holding } : {}), at: Date.now() });
    // The door stays in the card, in its new colour, until the worker moves on.
    setPicked(stop.id);
    setSaid(`Stop ${stop.stopNumber} saved as ${outcomeLook(outcome).label}.`);
    // A save that took the tapped button with it leaves focus on the page: back to the card.
    requestAnimationFrame(() => {
      if (card.current && !shell.current?.contains(document.activeElement)) card.current.focus({ preventScroll: true });
    });
    // Sent at once when there is signal; the list beside the map keeps trying when there isn't.
    setProblem(null);
    void flush(userId).then((r) => {
      if (r.busy) return;
      setProblem(r.problem);
      if (r.saved > 0 || r.rejected > 0) router.refresh();
    });
  };

  const step = (by: 1 | -1) => {
    if (!inHand || shown.length < 2) return;
    const i = shown.findIndex((s) => s.id === inHand.id);
    setPicked(shown[(i + by + shown.length) % shown.length].id);
  };

  /** Out of the full map and into the list at this door: its panel opens there (the poll, a door's history of taps). */
  const toList = (id: string) => {
    close();
    // After the mark on the root is gone, so the row answers.
    setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_PIN_EVENT, { detail: id })), 60);
  };

  return (
    <div ref={shell} className="walk-map" data-full={full || undefined} data-no-pull={full ? "" : undefined} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? `Map${name ? `: ${name}` : ""}` : undefined}>
      <WalkbookMap stops={shown} className={className} openOnTap nextId={full ? (inHand?.id ?? null) : next?.why === "new" ? next.stop.id : null} />
      {!full && (
        <button ref={opener} type="button" className="walk-open" onClick={() => setFull(true)}>
          <Maximize2 aria-hidden className="size-4" />
          Full map
        </button>
      )}
      {full && (
        <>
          <div className="walk-top">
            <button ref={closer} type="button" className="walk-round" onClick={close}>
              <X aria-hidden className="size-5" />
              <span className="sr-only">Close the full map</span>
            </button>
            <p className="walk-count">
              <span className="walk-count-bar" aria-hidden>
                <span style={{ width: `${shown.length ? Math.round((done / shown.length) * 100) : 0}%` }} />
              </span>
              <span aria-hidden className="tabular-nums">
                {done}/{shown.length}
              </span>
              <span className="sr-only">
                {done} of {shown.length} doors have an outcome
              </span>
            </p>
          </div>
          <div ref={card} tabIndex={-1} className="walk-card outline-none">
            <span role="status" className="sr-only">
              {said}
            </span>
            {inHand ? (
              <DoorCard
                key={inHand.id}
                stop={inHand}
                record={record}
                unsent={!!overlay.get(inHand.id) && !overlay.get(inHand.id)!.savedAt}
                refused={items.find((e) => e.rejected && e.stopId === inHand.id) ?? null}
                problem={problem}
                many={shown.length > 1}
                onStep={step}
                onSave={save}
                onDismiss={(id) => dismiss(userId, id)}
                onNext={picked ? () => { setPicked(null); setSaid(""); } : null}
                onList={toList}
              />
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-2 text-fg">
                    <Check aria-hidden className="size-5" />
                  </span>
                  <p className="min-w-0 flex-1 font-semibold text-fg">Every door has an outcome.</p>
                  <button type="button" className="btn-secondary" onClick={close}>
                    Close
                  </button>
                </div>
                {again && (
                  <button
                    type="button"
                    className="btn-secondary w-full justify-between"
                    onClick={() => {
                      setPicked(again.stop.id);
                      setLastOffered(again.stop.id);
                    }}
                  >
                    <span className="min-w-0 truncate">
                      {again.why === "back" ? "Come back to" : "Try again"}: {again.stop.purged ? `stop ${again.stop.stopNumber}` : `${again.stop.stopNumber} · ${streetOf(again.stop)}`}
                    </span>
                    <ChevronRight aria-hidden className="btn-icon shrink-0" />
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** The door in hand on the full-screen map. Keyed by the door, so each one starts clean. */
function DoorCard({
  stop,
  record,
  unsent,
  refused,
  problem,
  many,
  onStep,
  onSave,
  onDismiss,
  onNext,
  onList,
}: {
  stop: StopView;
  record?: WalkRecord;
  unsent: boolean;
  /** A door saved here that the server turned down, with its reason. */
  refused: OutboxEntry | null;
  problem: string | null;
  many: boolean;
  onStep: (by: 1 | -1) => void;
  onSave: (stop: StopView, outcome: OutcomeKind, answers: OutboxAnswers) => void;
  onDismiss: (clientId: string) => void;
  /** On to the walk's next door (or, with none left, to the end). Null where this door is that next door. */
  onNext: (() => void) | null;
  onList: (id: string) => void;
}) {
  /** An outcome waiting for Save: one that asks for more, or a change to what the door already holds. */
  const [chosen, setChosen] = useState<OutcomeKind | null>(null);
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [count, setCount] = useState(0);
  const fields = chosen && record ? fieldsFor(record.jobType, chosen) : [];
  const held = stop.result.outcome;
  // The card grows and shrinks as it is used, so the button under a thumb changes: for a moment after each tap
  // that changes it, Save and Next door don't answer, and a double tap never does two things.
  const quietUntil = useRef(0);
  const hush = () => {
    quietUntil.current = clock() + DOOR_SETTLE_MS;
  };
  const quiet = () => clock() < quietUntil.current;

  const commit = (outcome: OutcomeKind) => {
    if (!record) return;
    hush();
    onSave(stop, outcome, answersFor(record.jobType, outcome, flags, count));
    setChosen(null);
  };
  const pick = (outcome: OutcomeKind) => {
    if (!record) return;
    const does = tapOutcome(record.jobType, held, outcome);
    if (does === "nothing") return setChosen(null);
    if (does === "save") return commit(outcome);
    setFlags({ talked_to: held === outcome && stop.result.answers.talked_to === true, left_literature: held === outcome && stop.result.answers.left_literature === true });
    setCount(held === outcome && typeof stop.result.answers.signatures === "number" ? stop.result.answers.signatures : 0);
    hush();
    setChosen(outcome);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="grid size-11 shrink-0 place-items-center rounded-full text-base font-bold tabular-nums" style={{ background: stopColor(stop), color: stopInk(stop) }} aria-hidden>
          {stop.stopNumber}
        </span>
        <p className="min-w-0 flex-1">
          <span className="sr-only">Stop {stop.stopNumber}: </span>
          <span className="block truncate text-base font-bold leading-tight text-fg">{streetOf(stop)}</span>
          <span className="block truncate text-sm leading-tight text-muted">
            {held ? outcomeLook(held).label : placeOf(stop)}
            {unsent && " · waiting to send"}
          </span>
        </p>
        {unsent && <CloudOff aria-hidden className="size-4 shrink-0 text-muted" />}
        <DirectionsLink stop={stop} />
        {many && (
          <span className="flex shrink-0">
            <button type="button" className="walk-step" onClick={() => onStep(-1)}>
              <ChevronLeft aria-hidden className="size-5" />
              <span className="sr-only">The stop before</span>
            </button>
            <button type="button" className="walk-step" onClick={() => onStep(1)}>
              <ChevronRight aria-hidden className="size-5" />
              <span className="sr-only">The stop after</span>
            </button>
          </span>
        )}
      </div>

      {refused && (
        <div role="alert" className="flex items-start gap-2 rounded-[var(--radius-inner)] border border-border px-3 py-2">
          <p className="text-danger-msg min-w-0 flex-1">Not recorded: {refused.rejected}</p>
          <button type="button" className="btn-ghost btn-sm shrink-0" onClick={() => onDismiss(refused.clientId)}>
            Dismiss
          </button>
        </div>
      )}
      {unsent && problem && <p className="text-sm text-muted">{problem}</p>}

      {record && (
        <div role="group" aria-label="What happened at this door?" className="grid grid-cols-3 gap-1.5">
          {OUTCOMES.map((o) => {
            const on = (chosen ?? held) === o.kind;
            return (
              <button key={o.kind} type="button" className="walk-outcome" aria-pressed={on} onClick={() => pick(o.kind)} style={{ borderColor: on ? o.color : undefined, background: on ? `color-mix(in srgb, ${o.color} 18%, var(--surface))` : undefined }}>
                <span className="grid size-7 shrink-0 place-items-center rounded-full" style={{ background: o.color, color: o.ink }}>
                  <OutcomeGlyph kind={o.kind} className="size-4" />
                </span>
                <span className="min-w-0 flex-1">{o.label}</span>
                {/* Chosen is said by a mark, not only by colour. */}
                {on && (
                  <span aria-hidden className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-fg text-surface">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {chosen && (
        <div className="flex flex-wrap items-center gap-2">
          {fields.map((f) =>
            f.kind === "bool" ? (
              <button key={f.key} type="button" className="walk-chip" aria-pressed={!!flags[f.key]} onClick={() => !quiet() && setFlags({ ...flags, [f.key]: !flags[f.key] })}>
                {flags[f.key] && <Check aria-hidden className="size-4" />}
                {f.label}
              </button>
            ) : (
              <span key={f.key} className="flex items-center gap-1">
                <button type="button" className="walk-step border border-border" onClick={() => count > 0 && setCount(count - 1)} aria-disabled={count <= 0}>
                  <Minus aria-hidden className="size-5" />
                  <span className="sr-only">One fewer signature</span>
                </button>
                <span className="min-w-10 text-center text-lg font-bold tabular-nums text-fg" aria-live="polite">
                  {count}
                  <span className="sr-only"> {count === 1 ? "signature" : "signatures"}</span>
                </span>
                <button type="button" className="walk-step border border-border" onClick={() => count < (f.max ?? 50) && setCount(count + 1)} aria-disabled={count >= (f.max ?? 50)}>
                  <Plus aria-hidden className="size-5" />
                  <span className="sr-only">One more signature</span>
                </button>
                <span aria-hidden className="text-sm font-medium text-fg">
                  signatures
                </span>
              </span>
            )
          )}
          <div className="flex w-full gap-2">
            <button type="button" className="btn-primary min-h-11 flex-1 justify-center" onClick={() => !quiet() && commit(chosen)}>
              {held && held !== chosen ? `Change to ${outcomeLook(chosen).label}` : "Save"}
            </button>
            <button type="button" className="btn-ghost min-h-11" onClick={() => setChosen(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {held && !chosen && (onNext || (held === "DONE" && record?.hasPoll)) && (
        <div className="flex flex-wrap items-center gap-2">
          {held === "DONE" && record?.hasPoll && (
            <button type="button" className="btn-secondary min-h-11" onClick={() => onList(stop.id)}>
              Ask the poll
            </button>
          )}
          {onNext && (
            <button type="button" className="btn-primary ml-auto min-h-11" onClick={() => !quiet() && onNext()}>
              Next door
              <ChevronRight aria-hidden className="btn-icon" />
            </button>
          )}
        </div>
      )}
      {!record && <p className="text-hint">Record this door in the list.</p>}
    </div>
  );
}
