"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

type Answer = { homes: number; blocks: number; partial: boolean; year: number; books: number; perBook: number };

/** The drawing as the form holds it now ("" until the turf is a valid shape). */
const drawn = (form: RefObject<HTMLFormElement | null>) => (form.current ? String(new FormData(form.current).get("turfArea") ?? "") : "");

/**
 * "About how many homes are here?" for a turf being drawn: the Census Bureau's
 * 2020 count of housing units in the blocks inside the drawing, asked for when
 * the button is pressed. A count to size the turf by, not a list of doors: the
 * Census publishes no addresses. The answer belongs to the drawing it was asked
 * for: once a corner moves, it is no longer shown.
 */
export function CensusHomes({ form }: { form: RefObject<HTMLFormElement | null> }) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ of: string; a: Answer } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The latest request wins: an older answer landing late is dropped; nothing lands after the panel is gone.
  const seq = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => () => void seq.current++, []);
  // The drawing is the map's own state; this only needs to know when it stops matching the answer.
  const [current, setCurrent] = useState("");
  useEffect(() => {
    if (!answer) return;
    const t = setInterval(() => setCurrent(drawn(form)), 500);
    return () => clearInterval(t);
  }, [answer, form]);
  const shown = answer && (current === "" || current === answer.of) ? answer.a : null;

  async function count() {
    if (inFlight.current) return;
    const raw = drawn(form);
    setAnswer(null);
    if (!raw) return setError("Draw the turf first.");
    let polygon: unknown;
    try {
      polygon = JSON.parse(raw);
    } catch {
      return setError("Couldn't read the turf. Clear it and draw it again.");
    }
    const mine = ++seq.current;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/field/census-homes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ polygon }) });
      const body = (await res.json().catch(() => null)) as (Answer & { error?: string }) | null;
      if (mine !== seq.current) return;
      if (!res.ok || !body || typeof body.homes !== "number") setError(body?.error ?? "Couldn't count just now. Try again.");
      else {
        setCurrent(raw);
        setAnswer({ of: raw, a: body });
      }
    } catch {
      if (mine === seq.current) setError("Couldn't count just now. Try again.");
    } finally {
      inFlight.current = false;
      if (mine === seq.current) setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button type="button" className="btn-ghost btn-sm" onClick={() => void count()} disabled={busy} aria-busy={busy || undefined}>
        {busy ? "Counting…" : "Count homes here"}
      </button>
      <p role="status" className="text-sm text-fg">
        {shown && (
          <>
            {shown.partial ? "At least " : "About "}
            <span className="font-semibold tabular-nums">{shown.homes.toLocaleString("en-US")}</span> {shown.homes === 1 ? "home" : "homes"}
            {shown.books > 0 && <> · {shown.books.toLocaleString("en-US")} {shown.books === 1 ? "walkbook" : "walkbooks"} of {shown.perBook}</>}
            <span className="text-muted"> · {shown.year} Census</span>
          </>
        )}
        {error && <span className="text-danger-msg">{error}</span>}
      </p>
    </div>
  );
}
