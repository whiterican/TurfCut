"use client";

import { useState, type RefObject } from "react";

type Answer = { homes: number; people: number; blocks: number; partial: boolean; year: number; books: number; perBook: number };

/**
 * "About how many homes are here?" for a turf being drawn: the Census Bureau's
 * 2020 count of housing units in the blocks inside the drawing, asked for when
 * the button is pressed. A count to size the turf by, not a list of doors: the
 * Census publishes no addresses.
 */
export function CensusHomes({ form }: { form: RefObject<HTMLFormElement | null> }) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function count() {
    const raw = form.current ? String(new FormData(form.current).get("turfArea") ?? "") : "";
    setAnswer(null);
    if (!raw) return setError("Draw the turf first.");
    let polygon: unknown;
    try {
      polygon = JSON.parse(raw);
    } catch {
      return setError("Couldn't read the turf. Clear it and draw it again.");
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/field/census-homes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ polygon }) });
      const body = (await res.json().catch(() => null)) as (Answer & { error?: string }) | null;
      if (!res.ok || !body || typeof body.homes !== "number") setError(body?.error ?? "Couldn't count just now. Try again.");
      else setAnswer(body);
    } catch {
      setError("Couldn't count just now. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button type="button" className="btn-ghost btn-sm" onClick={() => void count()} aria-disabled={busy} aria-busy={busy || undefined}>
        {busy ? "Counting…" : "Count homes here"}
      </button>
      <p role="status" className="text-sm text-fg">
        {answer && (
          <>
            About <span className="font-semibold tabular-nums">{answer.homes.toLocaleString("en-US")}</span> {answer.homes === 1 ? "home" : "homes"}
            {answer.partial ? " or more" : ""}
            {answer.books > 0 && <> · {answer.books.toLocaleString("en-US")} {answer.books === 1 ? "walkbook" : "walkbooks"} of {answer.perBook}</>}
            <span className="text-muted"> · {answer.year} Census</span>
          </>
        )}
        {error && <span className="text-danger-msg">{error}</span>}
      </p>
    </div>
  );
}
