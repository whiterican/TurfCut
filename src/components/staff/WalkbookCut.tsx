"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cutWalkbooksAction, previewCutAction, type WalkbookFormState } from "@/app/jobs/[jobId]/walkbooks/actions";
import type { CutPreview } from "@/lib/walkbooks-data";
import { DEFAULT_STOPS_PER_BOOK, MAX_BOOKS_PER_CUT, MAX_STOPS_PER_BOOK, partyLabel, type PartyFilter, type PartySide } from "@/lib/walkbooks";
import { BookMarked, CircleCheck, CircleSlash, FileText, HelpCircle, MapPinOff, Maximize, Minus, Pentagon, Plus, RotateCcw, SquareDashed } from "lucide-react";
import { PendingButton } from "@/components/PendingButton";
import { TurfMap, type MapPin } from "@/components/TurfMap";
import { bookColor, UNCUT_DOOR } from "@/lib/book-colors";
import type { TurfPolygon } from "@/lib/field-day";

const initial: WalkbookFormState = { ok: false, message: "", errors: {} };

const NO_POINTS: Array<{ lat: number; lng: number }> = [];
const n0 = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => `${n0(n)} ${n === 1 ? one : many}`;

/** True in the browser once hydrated: the map and a saved draft are only read there. */
const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/** Where a drawn area waits while the organizer looks away (closing the map, a reload): this browser tab only. */
const draftKey = (jobId: string, importId: string) => `turfcut:cut-area:${jobId}:${importId}`;
function readDraft(key: string): TurfPolygon | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    const t = raw ? (JSON.parse(raw) as TurfPolygon) : null;
    const ring = t?.type === "Polygon" ? t.coordinates?.[0] : null;
    const isPoint = (c: unknown) => Array.isArray(c) && c.length === 2 && c.every((v) => typeof v === "number" && Number.isFinite(v));
    return Array.isArray(ring) && ring.length >= 4 && ring.every(isPoint) ? t : null;
  } catch {
    return null;
  }
}
function writeDraft(key: string, turf: TurfPolygon | null) {
  try {
    if (turf) window.sessionStorage.setItem(key, JSON.stringify(turf));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Storage off (a private window): the draft lives as long as the page.
  }
}

/** One preview as asked for: the inputs it answers, so a change to any of them makes it stale. */
type Asked = { sig: string; preview: CutPreview };

/**
 * Cut an imported file's addresses into numbered walkbooks on this job, in walking order: draw an area on the map
 * (or take the whole file), preview exactly what would be made, then create it. Two deliberate presses after drawing,
 * and the cut takes exactly the doors, numbers and sizes the preview showed, or refuses and shows the new preview.
 *
 * `areaFile`: the file the map is showing (it lives in the address, `?area=`, so the page reads that one file's
 * points and no other's). "Draw an area" is on exactly when it is the file chosen here.
 */
export function WalkbookCut({ jobId, imports, areaFile = null, partySide = null }: {
  jobId: string;
  areaFile?: string | null;
  /** The party the job's campaign disclosed, if a cut can keep doors by it (Democratic or Republican); null: everyone. */
  partySide?: PartySide | null;
  imports: Array<{ id: string; label: string; unassigned: number; hasPoints?: boolean; points?: Array<{ lat: number; lng: number }>; pointsMore?: boolean }> }) {
  // After a cut: made, the drawn area is cleared for the next one; refused as changed, the new preview is fetched straight away.
  const afterCut = useRef<(r: WalkbookFormState) => void>(() => {});
  const [state, action, cutting] = useActionState(async (prev: WalkbookFormState, fd: FormData) => {
    const r = await cutWalkbooksAction(prev, fd);
    afterCut.current(r);
    return r;
  }, initial);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const mounted = useMounted();
  const [loadingMap, startMap] = useTransition();
  const [previewing, startPreview] = useTransition();
  const open = imports.filter((i) => i.unassigned > 0);
  const [importId, setImportId] = useState(areaFile && open.some((i) => i.id === areaFile) ? areaFile : (open[0]?.id ?? ""));
  const [per, setPer] = useState(String(DEFAULT_STOPS_PER_BOOK));
  // Sized by doors in each walkbook, or by how many walkbooks to make. Each keeps its own number.
  const [by, setBy] = useState<"doors" | "books">("doors");
  const [count, setCount] = useState("4");
  const [handOut, setHandOut] = useState(false);
  // On by default for a Democratic or Republican campaign: doors with no one registered with its party are left out.
  const [partyFilter, setPartyFilter] = useState<PartyFilter>(partySide ? "party" : "off");
  const [turf, setTurf] = useState<TurfPolygon | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [problem, setProblem] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [openMap, setOpenMap] = useState(0);
  // A new map (and a cleared draft) after a cut is made, so the next area starts empty.
  const [mapRound, setMapRound] = useState(0);
  // The map couldn't load (no signal): no area can be drawn, so the whole file is the way on.
  // Which map that was (a new file or a new round makes a new map, which may load).
  const [mapDown, setMapDown] = useState<string | null>(null);
  // After a cut empties the chosen file, fall back to the next one with addresses left.
  const chosen = open.find((i) => i.id === importId) ?? open[0];
  // Off: the whole file. On: only the doors inside an area drawn on the map. One value decides the panel, the map and
  // the field that is sent, so what the organizer sees is what the cut does.
  const inArea = !!chosen && chosen.id === areaFile && !!chosen.hasPoints;
  const chosenId = chosen?.id ?? "";
  // A form that has just been sent puts each field back to its "default". For a select that is the option marked
  // as the default one, which React never marks: without this the picker would show the first file again while the
  // map and the cut stay on the chosen one.
  const picker = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    for (const o of picker.current?.options ?? []) o.defaultSelected = o.value === chosenId;
  }, [chosenId, open.length]);
  const setArea = (id: string | null) => {
    // A different map is made, which may load where the last one didn't.
    setMapDown(null);
    const q = new URLSearchParams(search.toString());
    if (id) q.set("area", id);
    else q.delete("area");
    const qs = q.toString();
    startMap(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  const value = by === "doors" ? per : count;
  const setValue = by === "doors" ? setPer : setCount;
  const most = by === "doors" ? MAX_STOPS_PER_BOOK : MAX_BOOKS_PER_CUT;
  const num = Number(value);
  const valid = /^\d+$/.test(value.trim()) && num >= 1 && num <= most;
  // By fives for doors, landing on the fives (3 + 5 is 5, not 8); by ones for walkbooks.
  const step = (d: number) => {
    const from = valid ? num : 0;
    const size = Math.abs(d);
    const next = size > 1 ? (d > 0 ? Math.floor(from / size) + 1 : Math.ceil(from / size) - 1) * size : from + d;
    setValue(String(Math.min(most, Math.max(1, next))));
  };

  // What a preview answers. Any change makes the preview on screen stale: it can't be created until previewed again.
  const turfText = inArea && turf ? JSON.stringify(turf) : "";
  const sig = `${chosenId}|${inArea ? turfText : "file"}|${by}|${by === "doors" ? per : count}|${partyFilter}`;
  const current = asked && asked.sig === sig ? asked.preview : null;
  const ready = !!chosen && valid && (!inArea || !!turf) && !loadingMap;
  // Only the newest preview asked for is shown: an older answer arriving late is dropped.
  const asking = useRef(0);
  // A refused cut is said in the panel until the next preview is asked for; the newest state is read through a ref.
  const stateNow = useRef(state);
  useEffect(() => {
    stateNow.current = state;
  });
  const [quiet, setQuiet] = useState<WalkbookFormState | null>(null);
  const runPreview = () => {
    if (!ready || !chosen) return;
    const want = sig;
    const n = ++asking.current;
    setProblem("");
    setQuiet(stateNow.current);
    startPreview(async () => {
      const r = await previewCutAction({ jobId, importId: chosen.id, cutBy: by, stopsPerBook: per, bookCount: count, turfArea: inArea ? turfText : null, partyFilter });
      if (n !== asking.current) return;
      if (r.ok) setAsked({ sig: want, preview: r.preview });
      else setProblem(r.message);
    });
  };
  // Sizing changed after a preview of this same file and area: preview again by itself, once the number settles.
  const sizingSig = `${by}|${by === "doors" ? per : count}|${partyFilter}`;
  const lastSizing = useRef(sizingSig);
  const autoPreview = useRef(() => {});
  useEffect(() => {
    const scope = (s: string) => s.split("|").slice(0, 2).join("|");
    autoPreview.current = () => {
      if (asked && scope(asked.sig) === scope(sig)) runPreview();
    };
  });
  useEffect(() => {
    if (lastSizing.current === sizingSig) return;
    lastSizing.current = sizingSig;
    const t = setTimeout(() => autoPreview.current(), 450);
    return () => clearTimeout(t);
  }, [sizingSig]);
  useEffect(() => {
    afterCut.current = (r) => {
      // Refused because the doors changed: the old preview goes (its Create with it) and the new one is fetched.
      if (r.changed) {
        setAsked(null);
        runPreview();
      }
      if (r.ok && chosen) {
        writeDraft(draftKey(jobId, chosen.id), null);
        setAsked(null);
        setTurf(null);
        setMapRound((n) => n + 1);
      }
    };
  });

  // Always on the page, whatever is shown with it: a screen reader announces a region that changes, often not one
  // that appears already holding its message. A cut that used up the last addresses still says what it did. After a
  // cut, focus comes here: the button that was pressed (and the full-screen map, if it was open) is gone.
  const resultRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!state.message) return;
    if (state.ok) return void resultRef.current?.focus();
    // Refused: the pressed button was disabled while the cut ran, which leaves focus nowhere. It goes to the message,
    // in the full-screen map the panel's own line (the page behind the dialog can't be reached).
    const at = document.activeElement;
    if (at && at !== document.body) return;
    (document.querySelector<HTMLElement>("dialog[open] [data-cut-line]") ?? resultRef.current)?.focus();
  }, [state]);
  const result = (
    <p ref={resultRef} tabIndex={-1} role="status" className={state.message ? (state.ok ? "text-success-msg" : state.changed ? "text-hint" : "text-danger-msg") : "sr-only"}>
      {state.message}
    </p>
  );
  if (!open.length)
    return (
      <div className="space-y-2">
        <p className="text-muted-sm">Every imported address is already on one of this job&apos;s walkbooks. Import another file to cut more.</p>
        {/* Second in both returns, so the same region stays mounted when the last cut empties the file. */}
        {result}
      </div>
    );

  const books = current?.sizes.length ?? 0;
  const mapKey = `${chosenId}:${mapRound}`;
  const summary = previewing
    ? "Counting doors…"
    : current
      ? current.doors
        ? `${plural(current.doors, "door", "doors")} · ${plural(books, "walkbook", "walkbooks")}`
        : "No doors to cut here"
      : inArea && !turf
        ? "Draw around the doors you want"
        : asked
          ? "Changed: preview again"
          : "Ready to preview";

  const panel = (
    <CutPanel
      inArea={inArea}
      hasTurf={!!turf}
      by={by}
      setBy={setBy}
      value={value}
      setValue={setValue}
      valid={valid}
      most={most}
      step={step}
      errors={state.errors}
      handOut={handOut}
      setHandOut={setHandOut}
      partySide={partySide}
      partyFilter={partyFilter}
      setPartyFilter={setPartyFilter}
      ready={ready}
      previewing={previewing}
      current={current}
      stale={!!asked && !current}
      problem={problem}
      onPreview={runPreview}
      onOpenMap={inArea && !expanded && mapDown !== mapKey ? () => setOpenMap((n) => n + 1) : null}
      mapDown={inArea && mapDown === mapKey}
      state={state}
      cutting={cutting}
      // In the full-screen map the page's own message is behind the dialog: a refusal is said in the panel too.
      refusal={expanded && !state.ok && state !== quiet ? state.message : ""}
      refusalIsNews={!!state.changed}
    />
  );

  return (
    <div className="space-y-2">
      <form
        action={action}
        className="card space-y-4"
        // Only "Create" sends this form, and only for a preview still on screen and once: Enter in a field, or
        // closing the map, never cuts anything.
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
        onSubmit={(e) => {
          if (cutting || previewing || loadingMap || !current || !current.doors || current.problem) e.preventDefault();
        }}
      >
        <input type="hidden" name="jobId" value={jobId} />
        {/* The file travels in a hidden field that follows the state: a form that has just been sent resets its
            select to the first option, and the cut must go to the file whose dots are on the map. */}
        <input type="hidden" name="importId" value={chosen?.id ?? ""} />
        {/* Hidden fields that follow the state: a form that has just been sent resets its own controls. */}
        <input type="hidden" name="cutBy" value={by} />
        <input type="hidden" name="stopsPerBook" value={per} />
        <input type="hidden" name="bookCount" value={count} />
        <input type="hidden" name="handOut" value={handOut ? "on" : ""} />
        <input type="hidden" name="partyFilter" value={partyFilter} />
        <input type="hidden" name="previewKey" value={current?.key ?? ""} />
        {/* A button and a hidden field, not a checkbox: a form that has just been sent resets its checkboxes, and a
            lost tick here would turn "only this area" into "the whole file". The field follows the state, always. */}
        <input type="hidden" name="inArea" value={inArea ? "on" : ""} />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          {open.length > 1 ? (
            <label className="min-w-0 space-y-1.5">
              <span className="label">File</span>
              <select
                ref={picker}
                className="field"
                required
                value={chosen?.id ?? ""}
                onChange={(e) => {
                  setImportId(e.target.value);
                  setMapDown(null);
                  // With an area on, the map follows the file: its dots are that file's doors, or it goes to the whole file where there are none.
                  if (inArea) setArea(imports.find((i) => i.id === e.target.value)?.hasPoints ? e.target.value : null);
                }}
              >
                {open.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label} · {n0(i.unassigned)} not yet on a walkbook
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="min-w-0 text-sm text-muted">
              <span className="font-semibold text-fg">{chosen?.label}</span> · {n0(chosen?.unassigned ?? 0)} not yet on a walkbook
            </p>
          )}
          {chosen?.hasPoints && (
            <div role="group" aria-label="Cut from" className="segmented">
              <button type="button" aria-pressed={inArea} aria-busy={loadingMap && !inArea} disabled={loadingMap} onClick={() => !inArea && setArea(chosen.id)}>
                <Pentagon aria-hidden className="size-4" /> An area
              </button>
              <button type="button" aria-pressed={!inArea} aria-busy={loadingMap && inArea} disabled={loadingMap} onClick={() => inArea && setArea(null)}>
                <FileText aria-hidden className="size-4" /> Whole file
              </button>
            </div>
          )}
        </div>
        {inArea && chosen ? (
          <div className="cut-studio">
            <div className="cut-studio-map">
              {mounted ? (
                <AreaMap
                  key={mapKey}
                  storeKey={draftKey(jobId, chosen.id)}
                  points={chosen.points ?? NO_POINTS}
                  preview={current}
                  onTurf={setTurf}
                  openSignal={openMap}
                  onExpanded={setExpanded}
                  onUnavailable={() => setMapDown(mapKey)}
                  workspace={{ title: "Cut walkbooks", panel, summary }}
                />
              ) : (
                <div className="turf-map h-[58svh] min-h-80 rounded-[var(--radius-card)] border border-border lg:h-[34rem]" aria-hidden />
              )}
              {chosen.pointsMore && <p className="text-hint">The first {n0(chosen.points?.length ?? 0)} doors are drawn; the preview counts every door.</p>}
            </div>
            {/* The same panel lives in the full-screen map while it is open; one copy at a time. */}
            <div className="cut-studio-panel">{expanded ? <p className="text-hint">Working in the full-screen map.</p> : panel}</div>
          </div>
        ) : (
          panel
        )}
      </form>
      {/* Second in both returns, so the same region stays mounted when the last cut empties the file. */}
      {result}
    </div>
  );
}

/** The map an area is drawn on: the file's uncut doors in grey and, once previewed, each door in its book's colour. */
function AreaMap({ storeKey, points, preview, onTurf, openSignal, onExpanded, onUnavailable, workspace }: {
  storeKey: string;
  points: Array<{ lat: number; lng: number }>;
  preview: CutPreview | null;
  onTurf: (t: TurfPolygon | null) => void;
  openSignal: number;
  onExpanded: (open: boolean) => void;
  onUnavailable: () => void;
  workspace: { title: string; panel: React.ReactNode; summary: React.ReactNode };
}) {
  // The draft is read once, when this map is made (in the browser only), and saved with every change.
  const [draft] = useState(() => readDraft(storeKey));
  const base = useMemo<MapPin[]>(() => points.map((p, i) => ({ id: `p${i}`, lat: p.lat, lng: p.lng, color: UNCUT_DOOR, label: "A door not yet on a walkbook" })), [points]);
  const pins = useMemo<MapPin[]>(
    () => (preview?.points.length ? [...base, ...preview.points.map((p, i) => ({ id: `b${i}`, lat: p.lat, lng: p.lng, color: bookColor(p.book), label: `Walkbook ${p.book}` }))] : base),
    [base, preview]
  );
  return (
    <TurfMap
      editable
      allowStaging={false}
      turf={draft}
      className="h-[58svh] min-h-80 lg:h-[34rem]"
      label="Draw the area to cut walkbooks from"
      noun="area"
      pins={pins}
      onTurfChange={(t) => {
        writeDraft(storeKey, t);
        onTurf(t);
      }}
      openSignal={openSignal}
      onExpandedChange={onExpanded}
      onUnavailable={onUnavailable}
      unavailableText="The map didn't load."
      workspace={workspace}
    />
  );
}

/** Sizing, the exact preview, and the one action that matters at each step. Shown beside the map, or in it when full screen. */
function CutPanel(p: {
  inArea: boolean;
  hasTurf: boolean;
  by: "doors" | "books";
  setBy: (b: "doors" | "books") => void;
  value: string;
  setValue: (v: string) => void;
  valid: boolean;
  most: number;
  step: (d: number) => void;
  errors: Record<string, string>;
  handOut: boolean;
  setHandOut: (b: boolean) => void;
  partySide: PartySide | null;
  partyFilter: PartyFilter;
  setPartyFilter: (f: PartyFilter) => void;
  ready: boolean;
  previewing: boolean;
  current: CutPreview | null;
  stale: boolean;
  problem: string;
  onPreview: () => void;
  onOpenMap: (() => void) | null;
  mapDown: boolean;
  state: WalkbookFormState;
  cutting: boolean;
  refusal: string;
  refusalIsNews: boolean;
}) {
  const { current } = p;
  // Kept on screen while a new preview counts ("Preview again" stays where it was pressed); the form won't send then.
  const canCreate = !!current && current.doors > 0 && !current.problem;
  // Preview pressed here is swapped for the next step's action (Create) when the answer comes: focus goes to it.
  // Only after a press here, so an automatic re-preview never moves anyone's focus.
  const actions = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (p.previewing || !pressed.current) return;
    pressed.current = false;
    const at = document.activeElement;
    if (!at || at === document.body) actions.current?.querySelector("button")?.focus();
  }, [p.previewing]);
  const preview = () => {
    if (!p.ready || p.previewing || p.cutting) return;
    pressed.current = true;
    p.onPreview();
  };
  const { news, line } = cutStatusLine({ ...p, current: !!current });
  return (
    <div className="cut-panel space-y-4">
      {p.mapDown && !p.hasTurf && <p className="field-error">No area can be drawn without the map. Take the whole file, or reload the page.</p>}
      {p.inArea && !p.hasTurf && !p.mapDown && (
        <div className="cut-step">
          <Pentagon aria-hidden className="size-5 shrink-0 text-[var(--link)]" />
          <div className="min-w-0 space-y-2">
            <p className="font-semibold">Draw around the doors you want</p>
            <p className="text-hint">Tap the corners, or pick Rectangle and drag. Doors outside stay for later.</p>
            {p.onOpenMap && (
              <button type="button" className="btn-secondary min-h-11" onClick={p.onOpenMap}>
                <Maximize aria-hidden className="size-4" /> Open the map to draw
              </button>
            )}
          </div>
        </div>
      )}
      {current && !p.stale && <PreviewResult preview={current} inArea={p.inArea} />}
      <CutPreviewStatus
        line={line}
        error={!!p.problem || (!p.previewing && !!p.refusal && !p.refusalIsNews)}
        current={current}
        inArea={p.inArea}
        news={news}
      />

      {p.partySide && (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="label">Doors to knock</p>
          <div role="group" aria-label="Doors to knock" className="segmented">
            <button type="button" aria-pressed={p.partyFilter === "party"} onClick={() => p.setPartyFilter("party")}>{partyLabel(p.partySide)}</button>
            <button type="button" aria-pressed={p.partyFilter === "with_unaffiliated"} onClick={() => p.setPartyFilter("with_unaffiliated")}>+ No party</button>
            <button type="button" aria-pressed={p.partyFilter === "off"} onClick={() => p.setPartyFilter("off")}>Everyone</button>
          </div>
          <p className="text-hint">
            {p.partyFilter === "off"
              ? "Every door in the file."
              : `Only doors where someone is registered ${partyLabel(p.partySide)}${p.partyFilter === "with_unaffiliated" ? " or with no party" : ""}, from the file's party column. The rest stay in the file. Workers never see party.`}
          </p>
        </div>
      )}
      <div className="space-y-2 border-t border-border pt-3">
        <p className="cut-size-label label">Walkbook size</p>
        <div role="group" aria-label="Size walkbooks by" className="segmented">
          <button type="button" aria-pressed={p.by === "doors"} onClick={() => p.setBy("doors")}>Doors each</button>
          <button type="button" aria-pressed={p.by === "books"} onClick={() => p.setBy("books")}>Walkbooks</button>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary size-12 shrink-0 justify-center !p-0" onClick={() => p.step(p.by === "doors" ? -5 : -1)} aria-label={p.by === "doors" ? "5 fewer doors" : "One fewer walkbook"}>
            <Minus aria-hidden className="size-5" />
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={p.most}
            step={1}
            required
            className="field text-center text-xl font-bold tabular-nums"
            aria-label={p.by === "doors" ? "Doors in each walkbook" : "Number of walkbooks"}
            aria-invalid={!p.valid || undefined}
            value={p.value}
            onChange={(e) => p.setValue(e.target.value)}
          />
          <button type="button" className="btn-secondary size-12 shrink-0 justify-center !p-0" onClick={() => p.step(p.by === "doors" ? 5 : 1)} aria-label={p.by === "doors" ? "5 more doors" : "One more walkbook"}>
            <Plus aria-hidden className="size-5" />
          </button>
        </div>
        {(p.errors.stopsPerBook || p.errors.bookCount) && <p className="field-error">{p.errors.stopsPerBook || p.errors.bookCount}</p>}
      </div>
      {/* Last, so on a phone it is the sheet's footer: pinned in reach, with nothing below it to be cut off. */}
      {canCreate ? (
        <>
          <button type="button" role="switch" aria-checked={p.handOut} className="switch-btn" onClick={() => p.setHandOut(!p.handOut)}>
            Hand them out to hired workers
          </button>
          <div ref={actions} className="cut-actions flex flex-wrap items-center gap-2">
            <PendingButton pendingLabel="Creating…" doneLabel="Created" result={p.state.message ? p.state : null} unavailable={p.previewing}>
              Create {plural(current!.sizes.length, "walkbook", "walkbooks")}
            </PendingButton>
            <button type="button" className="btn-ghost min-h-11" onClick={preview} aria-disabled={p.previewing || p.cutting || undefined}>
              <RotateCcw aria-hidden className="size-4" /> Preview again
            </button>
          </div>
        </>
      ) : (
        <div ref={actions} className="cut-actions">
          <button type="button" className="btn-primary min-h-12 w-full justify-center sm:w-auto" onClick={preview} aria-disabled={!p.ready || p.previewing || undefined} aria-busy={p.previewing || undefined}>
            {p.previewing ? "Counting…" : current && !current.doors ? "Preview again" : "Preview"}
          </button>
        </div>
      )}

    </div>
  );
}

const unplacedText = (inArea: boolean) => inArea ? "excluded: no map point" : "included without a map point";

/**
 * What the preview's status line says. A cut refused because the doors changed comes with its new preview: that news
 * is said together with the new totals (not the refusal alone, again). Once that new preview has gone stale too, the
 * refusal is old news: the line says to preview again, never the refusal once more (read out as a second refusal).
 */
export function cutStatusLine(s: { problem: string; previewing: boolean; refusal: string; refusalIsNews: boolean; stale: boolean; current: boolean }): { news: string; line: string } {
  const news = s.refusalIsNews && s.current && !s.previewing && !s.problem ? s.refusal : "";
  const again = "Something changed. Preview again.";
  const line = s.problem || (s.previewing ? "Counting the doors…" : news ? "" : s.refusalIsNews && s.stale ? again : s.refusal || (s.stale ? again : ""));
  return { news, line };
}

/** Stay mounted while counting. Announce the result even if focus moved straight to Create or stayed in sizing. */
export function CutPreviewStatus({ line, error, current, inArea, news = "" }: {
  line: string;
  error: boolean;
  current: CutPreview | null;
  inArea: boolean;
  /** Shown and said ahead of the totals: why this preview replaced the one the cut was sent with. */
  news?: string;
}) {
  let summary = "";
  if (!line && current) {
    const scope = inArea ? "Drawn area" : "Whole file";
    const totals = current.doors
      ? `${plural(current.doors, "door", "doors")} in ${plural(current.sizes.length, "walkbook", "walkbooks")}.`
      : "No doors to cut.";
    const unplaced = current.noPoint ? ` ${plural(current.noPoint, "door", "doors")} ${unplacedText(inArea)}.` : "";
    summary = `${scope}: ${current.problem || totals + unplaced}`;
  }
  const shown = line || news;
  return (
    <p data-cut-line tabIndex={-1} aria-live="polite" aria-atomic="true" className={!shown ? "sr-only" : error ? "field-error" : "text-hint"}>
      {/* With news, the totals are on screen above already: here they are only said. */}
      {line || (news ? <>{news} <span className="sr-only">{summary}</span></> : summary)}
    </p>
  );
}

/** The preview: the one number that matters, why the rest is left out, and the books as they would be made. */
function PreviewResult({ preview, inArea }: { preview: CutPreview; inArea: boolean }) {
  const rows = [
    { show: preview.booked > 0, icon: BookMarked, text: "already on a walkbook", n: preview.booked },
    { show: inArea && preview.outside > 0, icon: SquareDashed, text: `outside the area`, n: preview.outside },
    { show: preview.noPoint > 0, icon: MapPinOff, text: unplacedText(inArea), n: preview.noPoint },
    { show: !!preview.party && preview.notParty > 0, icon: CircleSlash, text: "registered with another party", n: preview.notParty },
    { show: !!preview.party && preview.noParty > 0, icon: HelpCircle, text: "no party listed", n: preview.noParty },
  ].filter((r) => r.show);
  const last = preview.firstNumber + preview.sizes.length - 1;
  return (
    <div className="space-y-3">
      <div className="flex items-baseline gap-2">
        {preview.doors > 0 ? <CircleCheck aria-hidden className="size-5 shrink-0 self-center text-success" /> : <SquareDashed aria-hidden className="size-5 shrink-0 self-center text-muted" />}
        <p className="text-2xl font-bold tabular-nums">{n0(preview.doors)}</p>
        <p className="font-semibold">{preview.doors === 1 ? "door" : "doors"} to cut{inArea ? " in this area" : ""}</p>
      </div>
      {rows.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
          {rows.map((r) => (
            <li key={r.text} className="flex items-center gap-2 text-sm text-muted">
              <r.icon aria-hidden className="size-4 shrink-0" />
              <span>
                <span className="font-semibold tabular-nums text-fg">{n0(r.n)}</span> {r.text}
              </span>
            </li>
          ))}
        </ul>
      )}
      {preview.problem && <p className="field-error">{preview.problem}</p>}
      {preview.doors === 0 && !preview.problem && <p className="text-hint">{preview.party && preview.notParty + preview.noParty > 0
        ? `No door here has anyone registered ${partyLabel(preview.party)}. The doors stay in the file: take everyone, or another file.`
        : inArea ? "Draw a different area, or take the whole file." : "Nothing left in this file to cut."}</p>}
      {preview.sizes.length > 0 && !preview.problem && (
        <div className="space-y-1.5">
          <p className="cut-books-heading text-sm font-semibold">
            {preview.sizes.length === 1 ? `Walkbook ${preview.firstNumber}` : `Walkbooks ${preview.firstNumber}–${last}`}
          </p>
          <ul aria-label="The walkbooks it would make, with their doors" className="flex flex-wrap gap-1.5">
            {preview.sizes.slice(0, 24).map((size, i) => (
              <li key={i} className="cut-book" style={{ "--book": bookColor(preview.firstNumber + i) } as React.CSSProperties}>
                <span className="cut-book-n">{preview.firstNumber + i}</span>
                <span className="tabular-nums">{size}</span>
                <span className="sr-only">{size === 1 ? "door" : "doors"}</span>
              </li>
            ))}
            {preview.sizes.length > 24 && <li className="grid place-items-center px-1 text-xs font-semibold text-muted">+{n0(preview.sizes.length - 24)}</li>}
          </ul>
          <p className="cut-order-hint text-hint">In walking order. Split, join or move doors after.</p>
        </div>
      )}
    </div>
  );
}
