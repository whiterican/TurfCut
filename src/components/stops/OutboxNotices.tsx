"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { dismissMany, entries, flush, orphanRefusals, subscribe, type OutboxEntry } from "@/lib/stop-outbox";

const NONE: OutboxEntry[] = [];

/**
 * Doors the worker saved that the server refused, for stops that aren't on the
 * page any more (the walkbook was taken back or handed on before they were
 * sent). A stop on the page says its own refusal; these have nowhere else to
 * be said, and the worker must know they weren't recorded.
 */
export function OutboxNotices({ userId, stopIds }: { userId: string; stopIds: string[] }) {
  const items = useSyncExternalStore(subscribe, () => entries(userId), () => NONE);
  const onPage = useMemo(() => new Set(stopIds), [stopIds]);
  // With no walkbook left on the page nothing else here sends what still waits: send it, so it is answered (and said below).
  useEffect(() => {
    const t = setTimeout(() => void flush(userId).catch(() => {}), 0);
    return () => clearTimeout(t);
  }, [userId]);
  const lost = orphanRefusals(items, onPage);
  if (!lost.length) return null;
  return (
    <div role="alert" className="space-y-2 rounded-[var(--radius-inner)] border border-border bg-surface p-3">
      <p className="text-danger-msg">
        {lost.length} {lost.length === 1 ? "door you saved wasn't" : "doors you saved weren't"} recorded: {lost.every((e) => e.gone) ? "the walkbook isn't yours any more." : lost[0].rejected}
      </p>
      <p className="text-sm text-muted">Tell whoever runs the field if those doors need recording.</p>
      <button type="button" className="btn-secondary" onClick={() => dismissMany(userId, lost.map((e) => e.clientId))}>
        Dismiss
      </button>
    </div>
  );
}
