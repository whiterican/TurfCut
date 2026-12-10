"use client";

/**
 * The phone's own list of doors a worker has recorded and the server hasn't
 * confirmed yet (walkbooks, W2). Every Save goes through it, with or without
 * signal: the door is kept here first, then sent to /api/walkbooks/outcomes.
 * With no signal it waits and is sent when the phone is back; the screen shows
 * the door in its new colour meanwhile. What the server saved stays (marked
 * saved, never sent again) until the page's own data shows it, so the door
 * doesn't flicker back; what it refused stays with the reason until the worker
 * dismisses it.
 *
 * Only the stop's id, what was recorded and the id of the hand-over the page
 * was showing are kept: never an address or anything else of the walkbook. In localStorage per signed-in user, so it
 * survives the app closing; cleared on sign-out.
 */
import { OUTCOME_KINDS, type OutcomeKind, type StopState } from "@/lib/stop-outcomes";

export interface OutboxAnswers {
  talked_to?: boolean;
  left_literature?: boolean;
  signatures?: number;
}
export interface OutboxEntry {
  /** Made on the phone; the server records a given id once, so sending again is safe. */
  clientId: string;
  stopId: string;
  outcome: OutcomeKind;
  answers: OutboxAnswers;
  /** When the worker saved it, on the phone's clock. */
  at: number;
  /** The hand-over of the book the page was showing when this was saved (its id). The server refuses the door if the
   *  book has been taken back and handed out again since. Absent on a door saved by an older page: sent as before. */
  holding?: string;
  /** Set when the server refused it. */
  rejected?: string;
  /** The book isn't this worker's any more: nothing to retry. */
  gone?: boolean;
  /** When the server saved it (it's dropped once the page shows it). */
  savedAt?: number;
}

const PREFIX = "turfcut-stops:";
/** Each request carries at most this many doors (the server's limit). */
export const MAX_OUTBOX_BATCH = 25;
/** A saved entry the page never came to show is dropped after this long. */
const SAVED_TTL_MS = 10 * 60_000;
const key = (userId: string) => `${PREFIX}${userId}`;
const listeners = new Set<() => void>();
let memory: Record<string, OutboxEntry[]> = {};
/** Users whose latest entries only this page holds (the phone couldn't store them). */
const memoryOnly = new Set<string>();
/** The list as last read, so a store subscriber gets the same array until something changes. */
let snapshots: Record<string, { raw: string; items: OutboxEntry[] }> = {};

/** Only what a door can hold: a stored entry with anything else in its answers (an old build, an edited store) is not a door. */
const okAnswers = (a: unknown): a is OutboxAnswers => {
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  return Object.entries(a as Record<string, unknown>).every(([k, v]) => ((k === "talked_to" || k === "left_literature") && typeof v === "boolean") || (k === "signatures" && typeof v === "number" && Number.isInteger(v) && v >= 0));
};
const isEntry = (e: unknown): e is OutboxEntry => {
  const x = e as OutboxEntry;
  return !!x && typeof x.clientId === "string" && typeof x.stopId === "string" && (OUTCOME_KINDS as readonly string[]).includes(x.outcome) && typeof x.at === "number" && (x.holding === undefined || typeof x.holding === "string") && okAnswers(x.answers);
};

function read(userId: string): OutboxEntry[] {
  // The same array until something changes: a store subscriber compares what it is given by identity.
  if (memoryOnly.has(userId)) return memory[userId] ?? EMPTY;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key(userId));
  } catch {
    return memory[userId] ?? EMPTY;
  }
  if (raw === null) return EMPTY;
  const seen = snapshots[userId];
  if (seen && seen.raw === raw) return seen.items;
  let items: OutboxEntry[] = [];
  try {
    const parsed: unknown = JSON.parse(raw);
    items = Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    items = [];
  }
  snapshots = { ...snapshots, [userId]: { raw, items } };
  return items;
}
const EMPTY: OutboxEntry[] = [];

/** Returns false when the phone couldn't store it (kept for this page only). */
function write(userId: string, items: OutboxEntry[]): boolean {
  memory = { ...memory, [userId]: items };
  let stored = true;
  try {
    if (items.length) localStorage.setItem(key(userId), JSON.stringify(items));
    else localStorage.removeItem(key(userId));
    memoryOnly.delete(userId);
  } catch {
    stored = false;
    memoryOnly.add(userId);
  }
  listeners.forEach((l) => l());
  return stored;
}

export function subscribe(l: () => void): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key?.startsWith(PREFIX) && l();
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** Everything of this user's the phone holds, in the order recorded. */
export const entries = (userId: string): OutboxEntry[] => read(userId);

/** How many doors haven't reached the server yet. */
export const unsentStops = (userId: string): number => read(userId).filter((e) => !e.rejected && !e.savedAt).length;

/** True while the phone couldn't store the latest entries: only this tab holds them. */
export const outboxMemoryOnly = (userId: string): boolean => memoryOnly.has(userId);

/** A second Save of the same thing this soon after it was sent is a double tap, not a new visit. */
const DOUBLE_TAP_MS = 5_000;

/**
 * Keeps a door, as the stop's only entry: the worker's last word for a door is all that needs sending or showing,
 * so anything earlier for the stop goes (waiting, already saved, or refused). The same thing saved twice (a double
 * tap, or Save pressed again while the first is on its way) stays one door with one id, so it is one row.
 */
export function enqueue(userId: string, e: Omit<OutboxEntry, "rejected" | "gone" | "savedAt">): boolean {
  const all = read(userId);
  const last = [...all].reverse().find((x) => x.stopId === e.stopId && !x.rejected);
  if (last && sameState(stateOf(last), stateOf(e)) && (!last.savedAt || e.at - last.savedAt < DOUBLE_TAP_MS)) return !memoryOnly.has(userId);
  return write(userId, [...all.filter((x) => x.stopId !== e.stopId), e]);
}

/** Refused doors for stops that aren't on the page any more (the book was taken back or handed on). */
export const orphanRefusals = (items: readonly OutboxEntry[], onPage: ReadonlySet<string>): OutboxEntry[] => items.filter((e) => e.rejected && !onPage.has(e.stopId));

export function dismissMany(userId: string, clientIds: readonly string[]) {
  const gone = new Set(clientIds);
  write(userId, read(userId).filter((e) => !gone.has(e.clientId)));
}

export function dismiss(userId: string, clientId: string) {
  write(userId, read(userId).filter((e) => e.clientId !== clientId));
}

export function clearStopOutbox(userId: string) {
  const { [userId]: _gone, ...rest } = memory;
  void _gone;
  memory = rest;
  memoryOnly.delete(userId);
  try {
    localStorage.removeItem(key(userId));
  } catch {
    // nothing stored
  }
  listeners.forEach((l) => l());
}

/** The state a stop shows while one of its entries waits or was just saved: the entry's, as the page will show it. */
export function stateOf(e: OutboxEntry): StopState {
  const answers: StopState["answers"] = {};
  if (typeof e.answers.talked_to === "boolean") answers.talked_to = e.answers.talked_to;
  if (typeof e.answers.left_literature === "boolean") answers.left_literature = e.answers.left_literature;
  if (typeof e.answers.signatures === "number") answers.signatures = e.answers.signatures;
  return { outcome: e.outcome, answers };
}

/**
 * The entry of each stop that the page should show in place of its own data: one still waiting, or one saved that the
 * page hasn't caught up with. A saved one past its limit shows nothing: by then the page's own data is the truth.
 */
export function overlayByStop(items: readonly OutboxEntry[], now = Date.now()): Map<string, OutboxEntry> {
  const out = new Map<string, OutboxEntry>();
  for (const e of items) if (!e.rejected && !(e.savedAt && now - e.savedAt >= SAVED_TTL_MS)) out.set(e.stopId, e);
  return out;
}

function sameState(a: StopState, b: StopState) {
  return a.outcome === b.outcome && (["talked_to", "left_literature", "signatures"] as const).every((k) => (a.answers[k] ?? null) === (b.answers[k] ?? null));
}

/**
 * Drops saved entries the page now shows (the stop's own state matches), and any saved long enough ago that the
 * page must have them or never will (the book was handed on).
 */
export function prune(userId: string, shown: ReadonlyMap<string, StopState>, now = Date.now()) {
  const items = read(userId);
  const keep = items.filter((e) => {
    if (!e.savedAt) return true;
    const s = shown.get(e.stopId);
    return !(s && sameState(s, stateOf(e))) && now - e.savedAt < SAVED_TTL_MS;
  });
  if (keep.length !== items.length) write(userId, keep);
}

/**
 * What happened. `offline`: no answer (no signal, a timeout, server trouble); try again later. `problem`: an answer
 * that isn't about any one door (signed out, sending too fast); the doors wait, with this shown. `busy`: another
 * send was already under way.
 */
export type OutboxFlush = { saved: number; rejected: number; offline: boolean; problem: string | null; busy?: boolean };
export type OutboxResult = { clientId: string; status: "saved" | "duplicate" | "rejected"; reason?: string; gone?: boolean };
type Sender = (batch: OutboxEntry[]) => Promise<{ ok: boolean; status: number; body: { results?: OutboxResult[]; error?: string } | null }>;

async function post(batch: OutboxEntry[]): ReturnType<Sender> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetch("/api/walkbooks/outcomes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ outcomes: batch.map(({ clientId, stopId, outcome, answers, holding }) => ({ clientId, stopId, outcome, answers, ...(holding ? { holding } : {}) })) }),
      signal: ctrl.signal,
    });
    return { ok: res.ok, status: res.status, body: (await res.json().catch(() => null)) as { results?: OutboxResult[]; error?: string } | null };
  } finally {
    clearTimeout(timer);
  }
}

const inFlight = new Set<string>();
export const isSending = (userId: string) => inFlight.has(userId);

/** Sends this user's unsent doors, in the order recorded. Safe to call often. */
export async function flush(userId: string, send: Sender = post, now: () => number = Date.now): Promise<OutboxFlush> {
  const result: OutboxFlush = { saved: 0, rejected: 0, offline: false, problem: null };
  if (inFlight.has(userId)) return { ...result, busy: true };
  inFlight.add(userId);
  try {
    for (;;) {
      // One door per id: two stored entries with the same id (a damaged store) would have the server refuse the
      // whole request every time, and nothing behind them would ever go.
      const ids = new Set<string>();
      const batch = read(userId)
        .filter((e) => !e.rejected && !e.savedAt && !ids.has(e.clientId) && !!ids.add(e.clientId))
        .slice(0, MAX_OUTBOX_BATCH);
      if (!batch.length) return result;
      let res: Awaited<ReturnType<Sender>>;
      try {
        res = await send(batch);
      } catch {
        return { ...result, offline: true };
      }
      if (!res.ok || !res.body?.results) {
        if (res.status >= 500 || res.status === 0) return { ...result, offline: true };
        // The server answers door by door, so a request it refuses whole (400) is this app's mistake, not a door's:
        // nothing is given up. The doors wait, in plain words, like any other answer that isn't about one door.
        if (res.status === 400) return { ...result, problem: "These doors couldn't be sent yet. They're still saved on this phone." };
        return { ...result, problem: res.body?.error ?? (res.status === 401 ? "Sign in again to send these doors." : "These doors couldn't be sent. They'll be tried again.") };
      }
      const by = new Map(res.body.results.map((r) => [r.clientId, r]));
      const sentIds = new Set(batch.map((b) => b.clientId));
      // Judged by what the server answered, not by what is still stored: a door replaced while it was on its way has
      // gone from the list, and its answer still counts as progress (the newer one is sent on the next turn).
      const progressed = res.body.results.some((r) => sentIds.has(r.clientId));
      write(
        userId,
        read(userId).map((e) => {
          if (!sentIds.has(e.clientId)) return e;
          const r = by.get(e.clientId);
          if (!r) return e;
          if (r.status === "rejected") {
            result.rejected++;
            return { ...e, rejected: r.reason ?? "Not saved.", gone: r.gone || undefined };
          }
          result.saved++;
          return { ...e, savedAt: now() };
        })
      );
      // An answer that settles none of what was sent would loop for ever.
      if (!progressed) return { ...result, problem: "These doors couldn't be sent. They'll be tried again." };
    }
  } finally {
    inFlight.delete(userId);
  }
}

/** For tests: forget everything held in this page's memory. */
export function resetOutboxMemory() {
  memory = {};
  snapshots = {};
  memoryOnly.clear();
  inFlight.clear();
}

/**
 * The next door to knock: the first stop, in the order given (walking order), with no outcome, counting what is
 * saved on this phone as the door's outcome. Once none are blank, a door marked Come back; once none of those, a
 * door where nobody was home (the second pass). For those two (`again`) it is the first one after `afterId` (the
 * last one offered), going round, so a door still not answering doesn't hide the ones after it. `why` says which
 * of the three it is. Null when none is left.
 */
export function nextToDo<T extends { id: string; result: { outcome: unknown } }>(stops: readonly T[], overlay: ReadonlyMap<string, { outcome: unknown }>, afterId: string | null = null): { stop: T; again: boolean; why: "new" | "back" | "notHome" } | null {
  const now = (s: T) => (overlay.has(s.id) ? overlay.get(s.id)!.outcome : s.result.outcome);
  const blank = stops.find((s) => !now(s));
  if (blank) return { stop: blank, again: false, why: "new" };
  const from = afterId ? stops.findIndex((s) => s.id === afterId) + 1 : 0;
  const round = [...stops.slice(from), ...stops.slice(0, from)];
  const back = round.find((s) => now(s) === "COME_BACK");
  if (back) return { stop: back, again: true, why: "back" };
  const notHome = round.find((s) => now(s) === "NOT_HOME");
  return notHome ? { stop: notHome, again: true, why: "notHome" } : null;
}
