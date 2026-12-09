"use client";

import { useActionState, useState } from "react";
import { cutWalkbooksAction, type WalkbookFormState } from "@/app/jobs/[jobId]/walkbooks/actions";
import { DEFAULT_STOPS_PER_BOOK, MAX_STOPS_PER_BOOK } from "@/lib/walkbooks";
import { PendingButton } from "@/components/PendingButton";
import { TurfMap } from "@/components/TurfMap";
import { UNVISITED_COLOR } from "@/lib/stop-outcomes";

const initial: WalkbookFormState = { ok: false, message: "", errors: {} };

/** Cut an imported file's addresses into numbered walkbooks on this job, in walking order. */
export function WalkbookCut({ jobId, imports }: { jobId: string; imports: Array<{ id: string; label: string; unassigned: number; points?: Array<{ lat: number; lng: number }>; pointsMore?: boolean }> }) {
  const [state, action] = useActionState(cutWalkbooksAction, initial);
  const open = imports.filter((i) => i.unassigned > 0);
  const [importId, setImportId] = useState(open[0]?.id ?? "");
  const [per, setPer] = useState(String(DEFAULT_STOPS_PER_BOOK));
  // Off: the whole file. On: only the doors inside an area drawn on the map.
  const [inArea, setInArea] = useState(false);
  // After a cut empties the chosen file, fall back to the next one with addresses left.
  const chosen = open.find((i) => i.id === importId) ?? open[0];
  const points = chosen?.points ?? [];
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
    <form action={action} className="card space-y-4">
      <input type="hidden" name="jobId" value={jobId} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="min-w-0 space-y-1.5">
          <span className="label">File</span>
          <select name="importId" className="field" required value={chosen?.id ?? ""} onChange={(e) => setImportId(e.target.value)}>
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
      {chosen && points.length > 0 && (
        <div className="space-y-2">
          {/* A button and a hidden field, not a checkbox: a form that has just been sent resets its checkboxes, and a
              lost tick here would turn "only this area" into "the whole file". The field follows the state, always. */}
          <input type="hidden" name="inArea" value={inArea ? "on" : ""} />
          <button type="button" role="switch" aria-checked={inArea} className="btn-secondary" onClick={() => setInArea((v) => !v)}>
            {inArea ? "Cut the whole file instead" : "Only doors inside an area I draw"}
          </button>
          {inArea && (
            <>
              <TurfMap
                key={chosen.id}
                editable
                allowStaging={false}
                className="h-80"
                label="Draw the area to cut walkbooks from"
                pins={points.map((p, i) => ({ id: `p${i}`, lat: p.lat, lng: p.lng, color: UNVISITED_COLOR, label: "A door still to cut" }))}
              />
              <p className="text-hint">
                Each dot is a door of this file not yet on a walkbook{chosen.pointsMore ? ` (the first ${points.length.toLocaleString("en-US")} are shown)` : ""}. Tap the map to draw around the ones you want. Doors outside it, and doors without a map point, stay for a later cut.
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
