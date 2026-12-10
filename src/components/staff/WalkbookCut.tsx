"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cutWalkbooksAction, type WalkbookFormState } from "@/app/jobs/[jobId]/walkbooks/actions";
import { DEFAULT_STOPS_PER_BOOK, MAX_STOPS_PER_BOOK } from "@/lib/walkbooks";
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
  const n = Number(per);
  const books = chosen && Number.isInteger(n) && n >= 1 && n <= MAX_STOPS_PER_BOOK ? Math.ceil(chosen.unassigned / n) : null;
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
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
        <label className="min-w-0 space-y-1.5">
          <span className="label">Stops per walkbook</span>
          <input name="stopsPerBook" type="number" inputMode="numeric" min={1} max={MAX_STOPS_PER_BOOK} step={1} className="field" required value={per} onChange={(e) => setPer(e.target.value)} />
          {state.errors.stopsPerBook && <p className="field-error">{state.errors.stopsPerBook}</p>}
        </label>
      </div>
      <p className="text-hint">
        Stops go in walking order: by ZIP and street, up the odd side and back down the even side.
        {books !== null && !inArea && ` That makes ${books.toLocaleString("en-US")} ${books === 1 ? "walkbook" : "walkbooks"}.`}
      </p>
      {/* A button and a hidden field, not a checkbox: a form that has just been sent resets its checkboxes, and a
          lost tick here would turn "only this area" into "the whole file". The field follows the state, always. */}
      <input type="hidden" name="inArea" value={inArea ? "on" : ""} />
      {chosen?.hasPoints && (
        <div className="space-y-2">
          <button type="button" role="switch" aria-checked={inArea} aria-busy={loadingMap} disabled={loadingMap} className="btn-secondary" onClick={() => setArea(inArea ? null : chosen.id)}>
            {loadingMap ? "One moment…" : inArea ? "Cut the whole file instead" : "Only doors inside an area I draw"}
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
      <PendingButton pendingLabel="Cutting…" doneLabel="Cut" result={state.message ? state : null}>
        Cut walkbooks
      </PendingButton>
    </form>
    {result}
    </div>
  );
}
