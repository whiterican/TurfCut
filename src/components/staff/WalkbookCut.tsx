"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cutWalkbooksAction, type WalkbookFormState } from "@/app/jobs/[jobId]/walkbooks/actions";
import { bookSizes, cutWords, DEFAULT_STOPS_PER_BOOK, MAX_BOOKS_PER_CUT, MAX_STOPS_PER_BOOK } from "@/lib/walkbooks";
import { Minus, Plus } from "lucide-react";
import { PendingButton } from "@/components/PendingButton";
import { TurfMap } from "@/components/TurfMap";
import { UNVISITED_COLOR } from "@/lib/stop-outcomes";

const initial: WalkbookFormState = { ok: false, message: "", errors: {} };

const NO_POINTS: Array<{ lat: number; lng: number }> = [];

/** The map an area is drawn on, with a dot per door. The dots are the same array from one render to the next, so typing in the form doesn't redraw them. */
function AreaMap({ points }: { points: Array<{ lat: number; lng: number }> }) {
  const pins = useMemo(() => points.map((p, i) => ({ id: `p${i}`, lat: p.lat, lng: p.lng, color: UNVISITED_COLOR, label: "A door still to cut" })), [points]);
  return <TurfMap editable allowStaging={false} className="h-80" label="Draw the area to cut walkbooks from" noun="area" pins={pins} />;
}

/** The cut before it is made: one small tile per walkbook with its doors, then the same in words. */
function CutPreview({ sizes, tooBig, inArea }: { sizes: number[] | null; tooBig: boolean; inArea: boolean }) {
  const shown = !inArea && !tooBig && sizes?.length ? sizes.slice(0, 10) : [];
  const words = inArea ? "Sized from the doors inside your area, in walking order." : tooBig ? `More than ${MAX_STOPS_PER_BOOK} doors in a walkbook. Ask for more walkbooks.` : sizes?.length ? cutWords(sizes) : "";
  return (
    <div className="space-y-1.5">
      {shown.length > 0 && (
        <div aria-hidden className="flex flex-wrap gap-1.5">
          {shown.map((n, i) => (
            <span key={i} className="grid h-11 min-w-9 place-items-center rounded-[var(--radius-xs)] border border-border bg-surface-2 px-1.5 text-xs font-bold tabular-nums text-fg">
              {n}
            </span>
          ))}
          {sizes!.length > shown.length && <span className="grid h-11 place-items-center px-1 text-xs font-semibold text-muted">+{(sizes!.length - shown.length).toLocaleString("en-US")}</span>}
        </div>
      )}
      {/* One line that is always on the page, so a screen reader hears it change (an inserted region often goes unread). */}
      <p aria-live="polite" className={tooBig ? "field-error" : inArea ? "text-hint" : "text-sm font-semibold text-fg"}>{words}</p>
      {shown.length > 0 && <p className="text-hint">In walking order, street by street.</p>}
    </div>
  );
}

/**
 * Cut an imported file's addresses into numbered walkbooks on this job, in walking order.
 *
 * `areaFile`: the file "only doors inside an area I draw" is switched on for (it lives in the address, `?area=`, so
 * the page reads that one file's points and no other's). The switch is on exactly when it is the file chosen here.
 */
export function WalkbookCut({ jobId, imports, areaFile = null }: { jobId: string; areaFile?: string | null; imports: Array<{ id: string; label: string; unassigned: number; hasPoints?: boolean; points?: Array<{ lat: number; lng: number }>; pointsMore?: boolean }> }) {
  const [state, action] = useActionState(cutWalkbooksAction, initial);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [loadingMap, startMap] = useTransition();
  const open = imports.filter((i) => i.unassigned > 0);
  const [importId, setImportId] = useState(areaFile && open.some((i) => i.id === areaFile) ? areaFile : (open[0]?.id ?? ""));
  const [per, setPer] = useState(String(DEFAULT_STOPS_PER_BOOK));
  // Sized by doors in each walkbook, or by how many walkbooks to make. Each keeps its own number.
  const [by, setBy] = useState<"doors" | "books">("doors");
  const [count, setCount] = useState("4");
  const [handOut, setHandOut] = useState(false);
  // After a cut empties the chosen file, fall back to the next one with addresses left.
  const chosen = open.find((i) => i.id === importId) ?? open[0];
  // Off: the whole file. On: only the doors inside an area drawn on the map. One value decides the hint, the map and
  // the field that is sent, so what the organizer sees is what the cut does.
  const inArea = !!chosen && chosen.id === areaFile && !!chosen.hasPoints;
  const shown = inArea ? (chosen?.points?.length ?? 0) : 0;
  // A form that has just been sent puts each field back to its "default". For a select that is the option marked
  // as the default one, which React never marks: without this the picker would show the first file again while the
  // map and the cut stay on the chosen one.
  const picker = useRef<HTMLSelectElement>(null);
  const chosenId = chosen?.id ?? "";
  useEffect(() => {
    for (const o of picker.current?.options ?? []) o.defaultSelected = o.value === chosenId;
  }, [chosenId, open.length]);
  const setArea = (id: string | null) => {
    const q = new URLSearchParams(search.toString());
    if (id) q.set("area", id);
    else q.delete("area");
    const qs = q.toString();
    startMap(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  const value = by === "doors" ? per : count;
  const setValue = by === "doors" ? setPer : setCount;
  const most = by === "doors" ? MAX_STOPS_PER_BOOK : MAX_BOOKS_PER_CUT;
  const n = Number(value);
  const valid = /^\d+$/.test(value.trim()) && n >= 1 && n <= most;
  // The plan as it would come out for the whole file. With an area, how many doors are inside is known only once it is cut.
  const sizes = chosen && valid && !inArea ? bookSizes(chosen.unassigned, by === "doors" ? { by, doors: n } : { by, books: n }) : null;
  // By fives for doors, landing on the fives (3 + 5 is 5, not 8); by ones for walkbooks.
  const step = (d: number) => {
    const from = valid ? n : 0;
    const size = Math.abs(d);
    const next = size > 1 ? (d > 0 ? Math.floor(from / size) + 1 : Math.ceil(from / size) - 1) * size : from + d;
    setValue(String(Math.min(most, Math.max(1, next))));
  };
  // Always on the page, whatever is shown with it: a screen reader announces a region that changes, often not one
  // that appears already holding its message. A cut that used up the last addresses still says what it did.
  const result = <p role="status" className={state.message ? (state.ok ? "text-success-msg" : "text-danger-msg") : "sr-only"}>{state.message}</p>;
  if (!open.length)
    return (
      <div className="space-y-2">
        <p className="text-muted-sm">Every imported address is already on one of this job&apos;s walkbooks. Import another file to cut more.</p>
        {/* Second in both returns, so the same region stays mounted when the last cut empties the file. */}
        {result}
      </div>
    );
  return (
    <div className="space-y-2">
    <form
      action={action}
      className="card space-y-4"
      // While the map is on its way, what would be sent is still "the whole file": nothing is sent until it has landed.
      onSubmit={(e) => {
        if (loadingMap) e.preventDefault();
      }}
    >
      <input type="hidden" name="jobId" value={jobId} />
      <div>
        <label className="min-w-0 space-y-1.5">
          <span className="label">File</span>
          {/* The file travels in a hidden field that follows the state: a form that has just been sent resets its
              select to the first option, and the cut must go to the file whose dots are on the map. */}
          <input type="hidden" name="importId" value={chosen?.id ?? ""} />
          <select
            ref={picker}
            className="field"
            required
            value={chosen?.id ?? ""}
            onChange={(e) => {
              setImportId(e.target.value);
              // With the switch on, the map follows the file: its dots are that file's doors, or the switch goes off where there are none.
              if (inArea) setArea(imports.find((i) => i.id === e.target.value)?.hasPoints ? e.target.value : null);
            }}
          >
            {open.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label} · {i.unassigned.toLocaleString("en-US")} not yet on a walkbook
              </option>
            ))}
          </select>
        </label>
      </div>
      {/* Hidden fields that follow the state: a form that has just been sent resets its own controls. */}
      <input type="hidden" name="cutBy" value={by} />
      <input type="hidden" name="stopsPerBook" value={per} />
      <input type="hidden" name="bookCount" value={count} />
      <input type="hidden" name="handOut" value={handOut ? "on" : ""} />
      <div className="space-y-3">
        <div role="group" aria-label="Size walkbooks by" className="segmented">
          <button type="button" aria-pressed={by === "doors"} onClick={() => setBy("doors")}>Doors each</button>
          <button type="button" aria-pressed={by === "books"} onClick={() => setBy("books")}>Walkbooks</button>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary size-12 shrink-0 justify-center !p-0" onClick={() => step(by === "doors" ? -5 : -1)} aria-label={by === "doors" ? "5 fewer doors" : "One fewer walkbook"}>
            <Minus aria-hidden className="size-5" />
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={most}
            step={1}
            required
            className="field text-center text-xl font-bold tabular-nums"
            aria-label={by === "doors" ? "Doors in each walkbook" : "Number of walkbooks"}
            aria-invalid={!valid || undefined}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button type="button" className="btn-secondary size-12 shrink-0 justify-center !p-0" onClick={() => step(by === "doors" ? 5 : 1)} aria-label={by === "doors" ? "5 more doors" : "One more walkbook"}>
            <Plus aria-hidden className="size-5" />
          </button>
        </div>
        {(state.errors.stopsPerBook || state.errors.bookCount) && <p className="field-error">{state.errors.stopsPerBook || state.errors.bookCount}</p>}
        <CutPreview sizes={sizes} tooBig={!!chosen && valid && !inArea && sizes === null} inArea={inArea} />
      </div>
      {/* A button and a hidden field, not a checkbox: a form that has just been sent resets its checkboxes, and a
          lost tick here would turn "only this area" into "the whole file". The field follows the state, always. */}
      <input type="hidden" name="inArea" value={inArea ? "on" : ""} />
      {chosen?.hasPoints && (
        <div className="space-y-2">
          <button type="button" role="switch" aria-checked={inArea} aria-busy={loadingMap} disabled={loadingMap} className="switch-btn" onClick={() => setArea(inArea ? null : chosen.id)}>
            {loadingMap ? "One moment…" : "Only doors inside an area I draw"}
          </button>
          {inArea && (
            <>
              <AreaMap key={chosen.id} points={chosen.points ?? NO_POINTS} />
              <p className="text-hint">
                Each dot is a door of this file not yet on a walkbook{chosen.pointsMore ? ` (the first ${shown.toLocaleString("en-US")} are shown; doors inside the area that aren't shown are cut too)` : ""}. Tap the map to draw around the ones you want. Doors outside it, and doors without a map point, stay for a later cut.
              </p>
            </>
          )}
        </div>
      )}
      <button type="button" role="switch" aria-checked={handOut} className="switch-btn" onClick={() => setHandOut(!handOut)}>
        Hand them out to hired workers
      </button>
      <PendingButton pendingLabel="Making…" doneLabel="Made" result={state.message ? state : null}>
        Make walkbooks
      </PendingButton>
    </form>
    {result}
    </div>
  );
}
