"use client";

import { useMemo, useSyncExternalStore } from "react";
import { WalkbookMap, type StopView } from "@/components/WalkbookStops";
import { entries, nextToDo, overlayByStop, stateOf, subscribe, type OutboxEntry } from "@/lib/stop-outbox";

const NONE: OutboxEntry[] = [];

/**
 * The worker's own walkbook map. It reads the same list of doors saved on this phone as the stops beside it, so the
 * two never disagree: a door recorded with no signal takes its colour here at once, and the map moves on to the same
 * "Next door" the list offers (the first door, in walking order, with nothing recorded). It opens close on that door,
 * where houses can be told apart, with its dot ringed. Once every door has an outcome it shows them all.
 */
export function WorkerMap({ userId, stops, className }: { userId: string; stops: StopView[]; className?: string }) {
  const items = useSyncExternalStore(subscribe, () => entries(userId), () => NONE);
  // Every door this phone holds counts, however long ago it was saved (0: no cut-off by the clock).
  const overlay = useMemo(() => overlayByStop(items, 0), [items]);
  const shown = useMemo(() => stops.map((s) => (overlay.has(s.id) ? { ...s, result: stateOf(overlay.get(s.id)!) } : s)), [stops, overlay]);
  // Only a door not yet knocked: the doors to come back to are the worker's to pick from the list, in their own order.
  const next = nextToDo(stops, overlay);
  return <WalkbookMap stops={shown} className={className} openOnTap nextId={next?.why === "new" ? next.stop.id : null} />;
}
