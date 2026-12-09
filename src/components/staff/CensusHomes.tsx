"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

import { DOORS_PER_HOUR, settled, walkHours } from "@/lib/census";

type Answer = { homes: number; blocks: number; partial: boolean; year: number; doors?: number | null; books: number; perBook: number };

/** The drawing as the form holds it now ("" until the turf is a valid shape). */
const drawn = (form: RefObject<HTMLFormElement | null>) => (form.current ? String(new FormData(form.current).get("turfArea") ?? "") : "");

/**
 * "About how many homes are here?" for a turf being drawn: the Census Bureau's
 * 2020 count of housing units in the blocks inside the drawing, with how long
 * one person would take to walk them. Counted once the drawing has sat still
 * for a moment, or when the button is pressed. A count to size the turf by, not a list of doors: the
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
  // The drawing last seen, since when, and the last one counted without being asked (once each: a failure waits for the button).
  const watch = useRef({ raw: "", since: 0, asked: "" });
  const countRef = useRef<(auto?: boolean) => void>(() => {});
  useEffect(() => {
    // A saved turf that is only being opened is not counted until a corner moves (or the button is pressed).
    const first = drawn(form);
    watch.current = { raw: first, since: Date.now(), asked: first };
    const t = setInterval(() => {
      const raw = drawn(form);
      setCurrent(raw);
      // While a count is out, the look waits: a drawing must not be marked counted when it wasn't.
      if (!inFlight.current && settled(watch.current, raw, Date.now())) countRef.current(true);
    }, 500);
    return () => clearInterval(t);
  }, [form]);
  const shown = answer && (current === "" || current === answer.of) ? answer.a : null;

  /** `auto`: nobody pressed anything, so a failure says nothing (the button is there to ask). */
  async function count(auto = false) {
    if (inFlight.current) return;
    const raw = drawn(form);
    watch.current.asked = raw;
    setAnswer(null);
    setError(null);
    if (!raw) return auto ? undefined : setError("Draw the turf first.");
    let polygon: unknown;
    try {
      polygon = JSON.parse(raw);
    } catch {
      return auto ? undefined : setError("Couldn't read the turf. Clear it and draw it again.");
    }
    const mine = ++seq.current;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/field/census-homes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ polygon }) });
      const body = (await res.json().catch(() => null)) as (Answer & { error?: string }) | null;
      if (mine !== seq.current) return;
      if (!res.ok || !body || typeof body.homes !== "number") {
        if (!auto) setError(body?.error ?? "Couldn't count just now. Try again.");
      } else {
        setCurrent(drawn(form));
        setAnswer({ of: raw, a: body });
      }
    } catch {
      if (mine === seq.current && !auto) setError("Couldn't count just now. Try again.");
    } finally {
      inFlight.current = false;
      if (mine === seq.current) setBusy(false);
    }
  }

  useEffect(() => {
    countRef.current = (auto) => void count(auto);
  });
  const hours = shown && shown.homes > 0 ? walkHours(shown.homes) : 0;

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
            {typeof shown.doors === "number" && shown.doors > 0 && <> · {shown.doors.toLocaleString("en-US")} on your walkbooks</>}
            {hours > 0 && <> · about {hours.toLocaleString("en-US")} {hours === 1 ? "hour" : "hours"} for one person</>}
            {shown.books > 0 && <> · {shown.books.toLocaleString("en-US")} {shown.books === 1 ? "walkbook" : "walkbooks"} of {shown.perBook}</>}
            <span className="text-muted"> · {shown.year} Census{hours > 0 && `, ${DOORS_PER_HOUR} doors an hour`}</span>
          </>
        )}
        {error && <span className="text-danger-msg">{error}</span>}
      </p>
    </div>
  );
}
