"use client";

import { OPEN_PIN_EVENT } from "@/lib/map-events";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { LatLngExpression, LayerGroup, Map as LeafletMap } from "leaflet";
import { areaCell, type TurfPolygon } from "@/lib/field-day";

type Point = { lat: number; lng: number };
export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label: string;
  /** Tapping the pin tells the page (an OPEN_PIN_EVENT on the window, with the pin's id): a walkbook's stop opens its panel. */
  opens?: boolean;
}

/** Map colours follow the theme tokens (accent fill, link-coloured outline), read when drawing. */
const token = (name: string, fallback: string) => (typeof document === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);
const colors = () => ({ stroke: token("--link", "#5a3a8a"), fill: token("--map-fill", "#5a3b82"), ink: token("--ink", "#181e1a") });
const US_CENTER: LatLngExpression = [39.5, -98.35];

/**
 * Tooltip content as a DOM node with textContent. Leaflet inserts string
 * tooltips as HTML, so user-written text (pin labels) must never be passed
 * as a string.
 */
const tip = (text: string) => {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
};

/** GeoJSON ring is [lng, lat] and closed; the editor works in open [lat, lng]. */
const fromTurf = (t: TurfPolygon | null): Point[] => (t ? t.coordinates[0].slice(0, -1).map(([lng, lat]) => ({ lat, lng })) : []);
const toTurf = (pts: Point[]): TurfPolygon | null =>
  pts.length < 3 ? null : { type: "Polygon", coordinates: [[...pts, pts[0]].map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))] as [number, number])] };

/**
 * Turf map. Read-only for workers and supervisors; `editable` lets an
 * organizer draw the turf (tap to add corners) and place the staging point.
 * Map tiles come from OpenStreetMap. Nobody's location is tracked: "Use my
 * location" only centres the organizer's own view and is never sent anywhere.
 * `area` is the one exception, and only by the worker's choice: the ~2 km
 * grid cell of their latest signature while they share it (F2), drawn as
 * that whole square, never a point.
 */
export function TurfMap({
  turf = null,
  staging = null,
  editable = false,
  allowStaging = true,
  dayTurf = null,
  pins = [],
  area = null,
  onPick,
  onStagingChange,
  dayTurfLabel = "Your turf today",
  className = "h-72",
  center = null,
  label,
  noun = "turf",
}: {
  turf?: TurfPolygon | null;
  staging?: Point | null;
  editable?: boolean;
  /** With `editable`: offer the staging-point tools (organizers only). */
  allowStaging?: boolean;
  /** The worker's own turf for the day, drawn dashed. */
  dayTurf?: TurfPolygon | null;
  pins?: MapPin[];
  /** A shared area (F2): the centre of a grid cell, drawn as the whole cell, with its label. */
  area?: { lat: number; lng: number; label: string } | null;
  /** Tap-to-pin: called with the tapped point instead of editing. */
  onPick?: (p: Point) => void;
  /** With `editable`: called whenever the staging pin is placed, moved or cleared. */
  onStagingChange?: (p: Point | null) => void;
  /** Tooltip for the day turf ("Your turf today" / "Worker's turf today"). */
  dayTurfLabel?: string;
  className?: string;
  /** Where to look when there is nothing on the map yet (a job's city), instead of the whole country. */
  center?: { lat: number; lng: number } | null;
  /** The map's accessible name when it shows something other than a turf (a walkbook's stops). */
  label?: string;
  /** What is being drawn, in the controls' words: "turf" unless the map draws something else ("area"). */
  noun?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const pinLayer = useRef<LayerGroup | null>(null);
  const lib = useRef<typeof import("leaflet") | null>(null);
  const [points, setPoints] = useState<Point[]>(() => fromTurf(turf));
  const [stage, setStage] = useState<Point | null>(staging);
  // With a point already given, the first tap draws the turf rather than moving it.
  const [mode, setMode] = useState<"turf" | "staging">(turf || staging || !editable || !allowStaging ? "turf" : "staging");
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  }, [onPick]);
  // A new staging prop (the organizer picked another of the job's points) moves the pin and the view.
  const stagingLat = staging?.lat ?? null;
  const stagingLng = staging?.lng ?? null;
  // The pin follows the prop (state adjusted while rendering, as React suggests); the view follows in an effect.
  const [seen, setSeen] = useState(`${stagingLat},${stagingLng}`);
  if (seen !== `${stagingLat},${stagingLng}`) {
    setSeen(`${stagingLat},${stagingLng}`);
    setStage(stagingLat !== null && stagingLng !== null ? { lat: stagingLat, lng: stagingLng } : null);
  }
  useEffect(() => {
    if (stagingLat !== null && stagingLng !== null && map.current) map.current.setView([stagingLat, stagingLng], 16);
  }, [stagingLat, stagingLng]);
  const changeRef = useRef(onStagingChange);
  useEffect(() => {
    changeRef.current = onStagingChange;
  }, [onStagingChange]);
  useEffect(() => {
    changeRef.current?.(stage);
  }, [stage]);
  // Nothing drawn or pinned yet: only then does `center` move the view (it never pulls the view off the work).
  const empty = pins.length === 0 && points.length === 0 && !stage && !turf && !dayTurf && !area;
  const emptyRef = useRef(empty);
  const centerRef = useRef(center);
  useEffect(() => {
    emptyRef.current = empty;
    centerRef.current = center;
  });
  const centerLat = center?.lat ?? null;
  const centerLng = center?.lng ?? null;
  useEffect(() => {
    if (centerLat !== null && centerLng !== null && map.current && emptyRef.current) map.current.setView([centerLat, centerLng], 12);
  }, [centerLat, centerLng]);
  const [ready, setReady] = useState(false);
  // The map's code or tiles can't load (no signal on a page saved offline).
  const [failed, setFailed] = useState(false);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      lib.current = L;
      // Double-tap zoom off when taps draw or pin: each tap of a double-tap
      // would otherwise add a stray corner or a duplicate pin. Pinch and the
      // +/− buttons still zoom.
      const m = L.map(el.current, { scrollWheelZoom: false, attributionControl: true, doubleClickZoom: !(editable || pickRef.current) });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      pinLayer.current = L.layerGroup().addTo(m);
      const bounds = [...fromTurf(turf), ...fromTurf(dayTurf), ...(staging ? [staging] : []), ...pins, ...(area ? [area] : [])].map((p) => [p.lat, p.lng] as [number, number]);
      if (bounds.length > 1) m.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
      else if (bounds.length === 1) m.setView(bounds[0], 16);
      else if (centerRef.current) m.setView([centerRef.current.lat, centerRef.current.lng], 12);
      else m.setView(US_CENTER, 4);
      // A double-tap still delivers two clicks: ignore the second one (and any
      // tap within 300 ms / 15 px of the last), so it never adds a duplicate
      // corner or pin.
      let last = { t: 0, x: 0, y: 0 };
      m.on("click", (e) => {
        const ev = e.originalEvent as MouseEvent;
        const now = Date.now();
        const near = Math.abs(e.containerPoint.x - last.x) < 15 && Math.abs(e.containerPoint.y - last.y) < 15;
        if (ev.detail > 1 || (near && now - last.t < 300)) return;
        last = { t: now, x: e.containerPoint.x, y: e.containerPoint.y };
        const p = { lat: e.latlng.lat, lng: e.latlng.lng };
        if (pickRef.current) return pickRef.current(p);
        if (!editable) return;
        if (modeRef.current === "turf") setPoints((xs) => (xs.length >= 499 ? xs : [...xs, p]));
        else setStage(p);
      });
      map.current = m;
      // The container may be hidden when the map is made (a later builder
      // step, a self-launch job): when it gets its size, the tiles follow
      // and the first view is fitted again.
      let sized = el.current.clientWidth > 0 && el.current.clientHeight > 0;
      observer = new ResizeObserver(() => {
        if (!el.current || el.current.clientWidth === 0 || el.current.clientHeight === 0) return;
        m.invalidateSize();
        if (!sized) {
          sized = true;
          if (bounds.length > 1) m.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
          else if (emptyRef.current && centerRef.current) m.setView([centerRef.current.lat, centerRef.current.lng], 12);
        }
      });
      observer.observe(el.current);
      setReady(true);
      // Only a failed download of the map code (no signal) means "map
      // unavailable"; a bug in the setup above still surfaces as an error.
    }, () => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
    };
    // The initial view only; later edits redraw below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw turf and staging whenever they change.
  useEffect(() => {
    const L = lib.current;
    if (!ready || !L || !layer.current) return;
    layer.current.clearLayers();
    const latlngs = points.map((p) => [p.lat, p.lng] as [number, number]);
    const { stroke: STROKE, fill: FILL, ink: INK } = colors();
    if (latlngs.length >= 3) L.polygon(latlngs, { color: STROKE, weight: 2, fillColor: FILL, fillOpacity: 0.35 }).addTo(layer.current);
    else if (latlngs.length === 2) L.polyline(latlngs, { color: STROKE, weight: 2, dashArray: "4 4" }).addTo(layer.current);
    if (editable) for (const ll of latlngs) L.circleMarker(ll, { radius: 4, color: STROKE, weight: 2, fillColor: "#fff", fillOpacity: 1 }).addTo(layer.current);
    const day = fromTurf(dayTurf).map((p) => [p.lat, p.lng] as [number, number]);
    if (day.length >= 3) L.polygon(day, { color: STROKE, weight: 2, dashArray: "6 6", fillColor: FILL, fillOpacity: 0.18 }).bindTooltip(tip(dayTurfLabel)).addTo(layer.current);
    if (stage) {
      L.circleMarker([stage.lat, stage.lng], { radius: 9, color: INK, weight: 3, fillColor: FILL, fillOpacity: 1 })
        .bindTooltip(tip("Staging"))
        .addTo(layer.current);
    }
    // The whole area the worker's latest signature fell in, as wide and tall as the grid makes it there (areaCell).
    const cell = area && areaCell(area);
    if (area && cell) {
      L.rectangle(
        [
          [cell.south, cell.west],
          [cell.north, cell.east],
        ],
        { color: INK, weight: 2, dashArray: "2 6", fillColor: FILL, fillOpacity: 0.12, interactive: !editable }
      )
        .bindTooltip(tip(area.label))
        .addTo(layer.current);
    }
    // The shapes were just drawn again, which puts them over the pins: lift the pins back so they still take taps.
    pinLayer.current?.eachLayer((l) => (l as unknown as { bringToFront?: () => void }).bringToFront?.());
  }, [points, stage, ready, editable, dayTurf, dayTurfLabel, area]);

  // Pins on their own layer: a corner tapped redraws the shape, not hundreds of dots.
  useEffect(() => {
    const L = lib.current;
    if (!ready || !L || !pinLayer.current) return;
    pinLayer.current.clearLayers();
    for (const pin of pins) {
      // bubblingMouseEvents: tapping a pin shows its label, it doesn't drop another pin.
      const marker = L.circleMarker([pin.lat, pin.lng], { radius: 8, color: "#ffffff", weight: 2, fillColor: pin.color, fillOpacity: 1, bubblingMouseEvents: false, interactive: !editable });
      // While drawing, a pin takes no taps, so a label on it could never show.
      if (!editable) marker.bindTooltip(tip(pin.label));
      marker.addTo(pinLayer.current);
      // An event, not the address bar's hash: ten pins tapped must not be ten presses of Back.
      if (pin.opens && !editable) marker.on("click", () => window.dispatchEvent(new CustomEvent(OPEN_PIN_EVENT, { detail: pin.id })));
    }
  }, [ready, editable, pins]);

  const turfJson = toTurf(points);

  return (
    <div className="space-y-2">
      {failed ? (
        <p className={`turf-map flex w-full items-center justify-center rounded-[var(--radius-card)] border border-border p-4 text-center text-muted-sm ${className}`}>
          The map needs signal. The staging point and turf details are on this page.
        </p>
      ) : (
        <div ref={el} className={`turf-map w-full overflow-hidden rounded-[var(--radius-card)] border border-border ${className}`} role="region" aria-label={label ?? (editable ? "Map: tap to draw the turf" : "Map of the assigned turf")} />
      )}
      {editable && (
        <>
          <input type="hidden" name="turfArea" value={turfJson ? JSON.stringify(turfJson) : ""} />
          {allowStaging && (
            <>
              <input type="hidden" name="stagingLat" value={stage ? stage.lat.toFixed(6) : ""} />
              <input type="hidden" name="stagingLng" value={stage ? stage.lng.toFixed(6) : ""} />
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {allowStaging && (
              <>
                <label className="chip">
                  <input type="radio" name="mapMode" className="sr-only" checked={mode === "turf"} onChange={() => setMode("turf")} />
                  Draw turf
                </label>
                <label className="chip">
                  <input type="radio" name="mapMode" className="sr-only" checked={mode === "staging"} onChange={() => setMode("staging")} />
                  Place staging point
                </label>
              </>
            )}
            <button type="button" className="btn-ghost btn-sm" disabled={!points.length} onClick={() => setPoints((xs) => xs.slice(0, -1))}>
              Undo corner
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={!points.length} onClick={() => setPoints([])}>
              Clear {noun}
            </button>
            {allowStaging && (
              <button type="button" className="btn-ghost btn-sm" disabled={!stage} onClick={() => setStage(null)}>
                Remove staging point
              </button>
            )}
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() =>
                navigator.geolocation?.getCurrentPosition((pos) => map.current?.setView([pos.coords.latitude, pos.coords.longitude], 15))
              }
            >
              Use my location
            </button>
          </div>
          <p className="text-hint">
            {mode === "turf" ? `Tap the map to add the ${noun}'s corners (3 or more).` : "Tap the map where workers check in."}{" "}
            {turfJson ? `${noun.charAt(0).toUpperCase()}${noun.slice(1)}: ${points.length} corners.` : `No ${noun} drawn.`}{" "}
            {allowStaging && (stage ? "Staging point set." : "No staging point — check-in won't compare locations.")}
          </p>
        </>
      )}
    </div>
  );
}
