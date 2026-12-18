"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, Check, CloudOff, RefreshCw } from "lucide-react";
import { RecordableStop, type SavedDoor } from "@/components/stops/RecordableStop";
import { streetOf, type StopView } from "@/components/stops/StopLine";
import { OPEN_PIN_EVENT } from "@/lib/map-events";
import { dismiss, enqueue, entries, flush, nextToDo, outboxMemoryOnly, overlayByStop, prune, stateOf, subscribe, type OutboxEntry } from "@/lib/stop-outbox";
import type { JobType } from "@/lib/jobs";
import type { PollQuestionView } from "@/lib/poll";
import { ProgressBar } from "@/components/stops/Outcomes";
import { progressOf, type StopState } from "@/lib/stop-outcomes";

const NONE: OutboxEntry[] = [];
/** While doors wait, the phone tries again this often (as well as when it comes back online or the app is reopened). */
const RETRY_MS = 20_000;

/**
 * A worker's own walkbook stops, recordable with or without signal. Every Save
 * goes to the phone's list of doors first (lib/stop-outbox) and is sent from
 * there: at once when there is signal, and again when the phone comes back
 * online, when the app is reopened, and every 20 seconds while any wait. The
 * list shows each door in what the worker last saved for it.
 */
export function WorkerStops({ userId, stops, jobType, poll, holding, map }: { map?: React.ReactNode; userId: string; stops: StopView[]; jobType: JobType; poll?: PollQuestionView[]; /** This hand-over of the book (its id), kept with each door saved from this page. */ holding?: string }) {
  const router = useRouter();
  const items = useSyncExternalStore(subscribe, () => entries(userId), () => NONE);
  const mine = useMemo(() => new Set(stops.map((s) => s.id)), [stops]);
  // The clock the list is judged by: moved on by the retry timer and on coming back to the app, so a saved door past
  // its limit stops showing on a page left open (0 until the page is on the phone: a render reads no clock).
  const [clock, setClock] = useState(0);
  const overlay = useMemo(() => overlayByStop(items, clock || undefined), [items, clock]);
  const refusedBy = useMemo(() => new Map(items.filter((e) => e.rejected && mine.has(e.stopId)).map((e) => [e.stopId, e])), [items, mine]);
  const waitingHere = items.filter((e) => !e.rejected && !e.savedAt && mine.has(e.stopId)).length;
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = useCallback(async () => {
    setSending(true);
    try {
      const r = await flush(userId);
      if (r.busy) return;
      setNote(r.problem);
      // The page's own data catches up with what was just saved (and with anything refused as no longer theirs).
      if (r.saved > 0 || r.rejected > 0) router.refresh();
    } finally {
      setSending(false);
    }
  }, [userId, router]);

  // Saved doors the page now shows are done with; so are ones saved too long ago to wait for.
  useEffect(() => {
    const shown = new Map<string, StopState>(stops.map((s) => [s.id, s.result]));
    prune(userId, shown);
  }, [userId, stops, clock]);
  useEffect(() => {
    const tick = () => setClock(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 60_000);
    const seen = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", seen);
    };
  }, []);

  // Send what waits: on opening the page, on coming back online or back to the app, and on a timer while any wait.
  useEffect(() => {
    // After this render, not inside it.
    const first = setTimeout(() => void send(), 0);
    const again = () => void send();
    const seen = () => document.visibilityState === "visible" && void send();
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearTimeout(first);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [send]);
  useEffect(() => {
    if (!waitingHere) return;
    const t = setInterval(() => void send(), RETRY_MS);
    return () => clearInterval(t);
  }, [waitingHere, send]);

  const save = (door: SavedDoor) => {
    enqueue(userId, { ...door, ...(holding ? { holding } : {}), at: Date.now() });
    void send();
  };

  // The first door in walking order with nothing recorded, counting what is saved on this phone; then the ones to come
  // back to; then, for a second pass, the ones where nobody was home.
  const [lastOffered, setLastOffered] = useState<string | null>(null);
  const next = nextToDo(stops, overlay, lastOffered);
  // How many doors nobody answered, counting what this phone has saved: the second pass is over these.
  const notHome = stops.filter((st) => (overlay.get(st.id)?.outcome ?? st.result.outcome) === "NOT_HOME").length;

  // Use exactly the outcomes shown on the rows. An unsent door counts on this phone, not as a successful sync.
  const progress = progressOf(stops.map((s) => {
    const waiting = overlay.get(s.id);
    return waiting ? stateOf(waiting) : s.result;
  }));

  return (
    <div className={map ? "grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-4" : "max-w-2xl space-y-3"}>
      <div className="min-w-0 space-y-3">
        <ProgressBar progress={progress} />
        {(!next || next.why === "notHome") && stops.length > 0 && (
          // Nothing left that has to be knocked: said once, in words, above any offer to try a door again.
          <p role="status" className="walk-done-in flex items-center gap-2 rounded-[var(--radius-inner)] border border-border bg-surface px-3 py-2 text-sm font-semibold text-fg">
            <Check aria-hidden className="size-4 shrink-0" />
            Every door in this walkbook has an outcome.{notHome > 0 && ` Nobody was home at ${notHome} ${notHome === 1 ? "door" : "doors"}.`}
          </p>
        )}
        {next?.stop.purged && <p className="text-muted-sm">Addresses deleted. You can still review the outcomes below.</p>}
        {next && !next.stop.purged && (
          // The same message a tap on the door's map pin sends: its row opens and comes into view.
          // A second pass at a door where nobody was home is an offer, not the job still to do: the quieter button.
          <button type="button" className={`${next.why === "notHome" ? "btn-secondary" : "btn-primary"} w-full justify-between gap-3 py-3 text-left`} onClick={() => {
              window.dispatchEvent(new CustomEvent(OPEN_PIN_EVENT, { detail: next.stop.id }));
              // The next press offers the one after this, not this one again.
              if (next.again) setLastOffered(next.stop.id);
            }}
          >
            {/* Keyed by the door, so the words rise in afresh each time the next door changes. */}
            <span key={next.stop.id} className="next-in min-w-0 [overflow-wrap:anywhere]">
              <span className="block text-xs tabular-nums">
                {next.why === "back" ? "Come back to" : next.why === "notHome" ? "Try again" : "Next door"} · Stop {next.stop.stopNumber}
              </span>
              <span className="block text-base font-bold">{streetOf(next.stop)}</span>
            </span>
            <ArrowDown aria-hidden className="btn-icon shrink-0" />
          </button>
        )}
        {waitingHere > 0 && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-inner)] border border-dashed border-border bg-surface px-3 py-2 text-sm text-fg">
            <span className="flex min-w-0 items-center gap-2">
              <CloudOff aria-hidden className="size-4 shrink-0" />
              <span>
                {waitingHere} {waitingHere === 1 ? "door is" : "doors are"} saved on this phone and waiting to send.
                {outboxMemoryOnly(userId) && " This phone's storage is full: keep this page open until they have gone."}
                {note && ` ${note}`}
              </span>
            </span>
            <button type="button" className="btn-secondary min-h-11" onClick={() => void send()} aria-disabled={sending} aria-busy={sending || undefined}>
              <RefreshCw aria-hidden className="btn-icon" />
              {sending ? "Sending…" : "Send now"}
            </button>
          </div>
        )}
      </div>
      {/* Keep the single recording action before the map on phones, and the map beside both action and list on desktop. */}
      {map && <div className="walk-host min-w-0 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">{map}</div>}
      <ol className="list-card divide-y divide-border">
        {stops.map((s) => {
          const w = overlay.get(s.id) ?? null;
          return (
            <RecordableStop
              key={s.id}
              stop={s}
              jobType={jobType}
              poll={poll}
              waiting={w}
              refused={refusedBy.get(s.id) ?? null}
              onSave={save}
              onDismiss={(id) => dismiss(userId, id)}
              onRefresh={() => router.refresh()}
            />
          );
        })}
      </ol>
    </div>
  );
}
