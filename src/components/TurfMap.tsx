"use client";

import { OPEN_PIN_EVENT } from "@/lib/map-events";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Crosshair, Hand, Maximize, LocateFixed, MapPinOff, Pentagon, Redo2, Scan, Square, Trash2, Undo2 } from "lucide-react";
import type { GeoJSONSource, LngLatBoundsLike, Map as GlMap, Popup } from "maplibre-gl";
import { areaCell, type TurfPolygon } from "@/lib/field-day";
import { addHouses, type HouseMap, fitPadding, foldCredit, layerSlots, loadMapGl, onMapReady, MAP_TRANSFORM, MAP_FLAT as FLAT, MAP_STYLE as STYLE, MAP_TILT as TILT, US_CENTER } from "@/lib/map-gl";
import { glide, motionReduced } from "@/lib/motion";
import { cornerProblem, fromTurf, rectangleCorners, sketchStart, toTurf, turfSketch } from "@/lib/turf-sketch";
import editor from "./TurfEditor.module.css";

type Point = { lat: number; lng: number };
export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label: string;
  /** Tapping the pin tells the page (an OPEN_PIN_EVENT on the window, with the pin's id): a walkbook's stop opens its panel. */
  opens?: boolean;
  /** The one to go to next: drawn larger, with a dark ring. */
  next?: boolean;
  /** A short mark drawn on the dot (a stop's number in its walkbook), so the dot can be matched to its row in the list. */
  mark?: string;
  /** The mark's colour, where white would be too faint on this dot's colour. */
  markInk?: string;
}

/** Map colours follow the theme tokens (accent fill, link-coloured outline), read when drawing. */
const token = (name: string, fallback: string) => (typeof document === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);
const colors = () => ({ stroke: token("--link", "#5a3a8a"), fill: token("--map-fill", "#5a3b82"), ink: token("--ink", "#181e1a") });
/** Zooms: a single point, a fitted shape at its closest, a job's city, the country. Buildings stand up from 14. */
const Z = { point: 15.5, fit: 16.5, focus: 17, city: 11, country: 3 };

type Shape = { type: "Feature"; properties: Record<string, string | number | boolean>; geometry: { type: "Polygon"; coordinates: number[][][] } | { type: "LineString"; coordinates: number[][] } | { type: "Point"; coordinates: number[] } };
const collection = (features: Shape[]) => ({ type: "FeatureCollection" as const, features });

type DrawMode = "pan" | "turf" | "rectangle" | "staging";

function MapTool({ icon: Icon, children, pressed, disabled, onClick, label }: {
  icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  children: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button type="button" className={editor.tool} aria-pressed={pressed} aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon size={18} aria-hidden />
      {children}
    </button>
  );
}

/**
 * Which of several overlapping things a tap reads: the one drawn on top. The next door first, then numbered dots
 * in pin order (the same order the circle layer stacks them in), then anything else as the map returned it.
 */
const onTop = (p: Record<string, unknown> | null | undefined): number => (p?.next === true ? -1 : typeof p?.mark === "string" && typeof p.order === "number" ? p.order : Number.MAX_SAFE_INTEGER);

/**
 * Turf map. Read-only for workers and supervisors; `editable` lets an
 * organizer draw the turf (tap to add corners) and place the staging point.
 * The map is drawn in the browser (MapLibre) from OpenFreeMap's copy of
 * OpenStreetMap: streets and each building's outline, stood up as a block
 * when the view is tilted ("3D"). Only map squares are asked for, by where
 * the map looks; no address, door or name is sent to the map's host.
 * Nobody's location is tracked: "Use my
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
  focus = null,
  locate = false,
  label,
  noun = "turf",
  onTurfChange,
  workspace,
  openSignal = 0,
  onExpandedChange,
  onUnavailable,
  unavailableText = "The map needs signal. The staging point and turf details are on this page.",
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
  /** Open close on this point (a walkbook's next door) instead of fitting everything, and follow it when it changes.
   *  An "All" button on the map then shows everything. */
  focus?: { lat: number; lng: number } | null;
  /**
   * A button that shows where the reader is, as a dot on this map. The phone asks first; the position is drawn on
   * this screen and its coordinates are never sent anywhere. The map moves to the dot only when the button is
   * tapped (it then asks the map's hosts for those map squares, as any move of the map does).
   */
  locate?: boolean;
  /** The map's accessible name when it shows something other than a turf (a walkbook's stops). */
  label?: string;
  /** What is being drawn, in the controls' words: "turf" unless the map draws something else ("area"). */
  noun?: string;
  /** With `editable`: told the outline each time it changes (null until it has three corners). */
  onTurfChange?: (turf: TurfPolygon | null) => void;
  /**
   * With `editable`: the full-screen map becomes a workspace with this panel beside it (a column on wide screens, a
   * bottom sheet on phones that folds away while drawing). `summary` is the sheet's folded line.
   */
  workspace?: { title: string; panel: ReactNode; summary: ReactNode };
  /** With `editable`: each new value opens the full-screen map (a page's own "Draw" button). */
  openSignal?: number;
  /** Told when the full-screen map opens and closes. */
  onExpandedChange?: (open: boolean) => void;
  /** Told once if the map can't load (no signal), so a page that relies on drawing can offer another way. */
  onUnavailable?: () => void;
  /** What stands in for the map when it can't load. */
  unavailableText?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const inlineDock = useRef<HTMLDivElement>(null);
  const fullDock = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const map = useRef<GlMap | null>(null);
  const popup = useRef<Popup | null>(null);
  // Drawing and placing a point are done looking straight down, where a tap lands where it looks (tilted, a tap on a
  // roof lands on the ground behind it); everything else opens tilted.
  const [tilted, setTilted] = useState(!(editable || onPick));
  const [sketch, edit] = useReducer(turfSketch, turf, sketchStart);
  const { points } = sketch;
  const latestPoints = useRef(points);
  useLayoutEffect(() => { latestPoints.current = points; }, [points]);
  const [stage, setStage] = useState<Point | null>(staging);
  // With a point already given, the first tap draws the turf rather than moving it.
  // A workspace is drawn in full screen: the map on the page only shows the outline (a tap there adds nothing).
  const [mode, setMode] = useState<DrawMode>(workspace ? "pan" : turf || staging || !editable || !allowStaging ? "turf" : "staging");
  const [expanded, setExpanded] = useState(false);
  const [rectangleStart, setRectangleStart] = useState<Point | null>(null);
  const [drawError, setDrawError] = useState("");
  const rectStartRef = useRef<Point | null>(null);
  const modeRef = useRef(mode);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  function selectMode(next: DrawMode) {
    modeRef.current = next;
    lastTap.current = { t: 0, x: 0, y: 0 };
    setMode(next);
    rectStartRef.current = null;
    setRectangleStart(null);
    setDrawError("");
    const m = map.current;
    if (next !== "pan" && m?.getPitch()) m.jumpTo(FLAT);
  }

  function place(p: Point) {
    const tool = modeRef.current;
    if (tool === "turf") {
      const problem = cornerProblem(latestPoints.current, p);
      setDrawError(problem ?? "");
      if (!problem) edit({ type: "corner", point: p });
    }
    else if (tool === "staging") setStage(p);
    else if (tool === "rectangle") {
      const first = rectStartRef.current;
      if (!first) {
        rectStartRef.current = p;
        setRectangleStart(p);
      } else if (rectangleCorners(first, p)) {
        edit({ type: "rectangle", first, last: p });
        selectMode("pan"); // A third click cannot unintentionally start replacing the box.
      } else {
        setDrawError("Pick an opposite corner so the rectangle has width and height.");
      }
    }
  }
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
    if (stagingLat !== null && stagingLng !== null && map.current) map.current.jumpTo({ center: [stagingLng, stagingLat], zoom: Z.point });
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
    if (centerLat !== null && centerLng !== null && map.current && emptyRef.current) map.current.jumpTo({ center: [centerLng, centerLat], zoom: Z.city });
  }, [centerLat, centerLng]);
  const [ready, setReady] = useState(false);
  const focusRef = useRef(focus);
  const showAllRef = useRef(() => {});
  const focusLat = focus?.lat ?? null;
  const focusLng = focus?.lng ?? null;
  // The next door changed (the last one was recorded): the map moves on to it, keeping a closer zoom if the reader
  // chose one. Not on opening: the map is made looking at it.
  const followed = useRef(`${focusLat},${focusLng}`);
  useEffect(() => {
    focusRef.current = focusLat !== null && focusLng !== null ? { lat: focusLat, lng: focusLng } : null;
    const key = `${focusLat},${focusLng}`;
    if (followed.current === key) return;
    followed.current = key;
    const m = map.current;
    if (!m) return;
    if (focusLat !== null && focusLng !== null) m.easeTo({ center: [focusLng, focusLat], zoom: Math.max(m.getZoom(), Z.focus - 1), duration: glide("move") });
    // The last door was recorded: back out to every door.
    else showAllRef.current();
  }, [focusLat, focusLng]);
  // The map's code or tiles can't load (no signal on a page saved offline).
  const [failed, setFailed] = useState(false);
  const onUnavailableRef = useRef(onUnavailable);
  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
  });
  useEffect(() => {
    if (failed) onUnavailableRef.current?.();
  }, [failed]);
  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    // MapLibre owns this element. Moving it between the inline dock and native dialog never remounts the map.
    const host = document.createElement("div");
    host.className = "turf-map";
    host.style.position = "absolute";
    host.style.inset = "0";
    inlineDock.current?.append(host);
    el.current = host;
    loadMapGl().then((gl) => {
      if (cancelled || !el.current || map.current) return;
      const initial = [...fromTurf(turf), ...fromTurf(dayTurf), ...(staging ? [staging] : []), ...pins, ...(area ? [area] : [])].map((p) => [p.lng, p.lat] as [number, number]);
      const box = (): LngLatBoundsLike => [
        [Math.min(...initial.map((c) => c[0])), Math.min(...initial.map((c) => c[1]))],
        [Math.max(...initial.map((c) => c[0])), Math.max(...initial.map((c) => c[1]))],
      ];
      const view = editable || pickRef.current ? FLAT : TILT;
      // Close on the next door, where houses can be told apart, rather than a far view of every door.
      const near = focusRef.current;
      let m: GlMap;
      try {
        m = new gl.Map({
          container: el.current,
          style: STYLE,
          // MapLibre's own motion (its zoom buttons, double-tap zoom, the glide after a drag) follows the phone's
          // setting by itself, but not "Less motion" in Display settings. Always a boolean: the setting is page-wide
          // in MapLibre, so a lone `true` would outlive the person switching back. Read as the map is made: a change
          // of setting while a map is open reaches the next map.
          reduceMotion: motionReduced(),
          transformStyle: MAP_TRANSFORM,
          ...view,
          center: near ? [near.lng, near.lat] : initial.length === 1 ? initial[0] : centerRef.current ? [centerRef.current.lng, centerRef.current.lat] : US_CENTER,
          zoom: near ? Z.focus : initial.length === 1 ? Z.point : centerRef.current ? Z.city : Z.country,
          ...(initial.length > 1 && !near ? { bounds: box(), fitBoundsOptions: { padding: fitPadding(el.current, view === TILT, 32), maxZoom: Z.fit, ...view } } : {}),
          maxPitch: 70,
          // The page scrolls under a wheel; the +/− buttons and a pinch zoom.
          scrollZoom: false,
          // Double-tap zoom off when taps draw or pin: each tap of a double-tap would otherwise add a stray corner
          // or a duplicate pin.
          doubleClickZoom: !(editable || pickRef.current),
          attributionControl: { compact: true },
        });
      } catch {
        // No WebGL on this device or browser: the page still says where to go, in words.
        setFailed(true);
        return;
      }
      m.addControl(new gl.NavigationControl({ visualizePitch: true }), "top-left");
      // closeOnClick off: the popup's own "close on any tap" would run after the tap handler below and take away
      // the label that tap had just opened. The handler closes it on a tap that hits nothing.
      popup.current = new gl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "16rem", offset: 10 });
      // The button follows the map: the compass and a two-finger drag tilt it too.
      m.on("pitchend", () => setTilted(m.getPitch() > 0));
      // A double-tap still delivers two clicks: ignore the second one (and any tap within 300 ms / 15 px of the
      // last), so it never adds a duplicate corner or pin.
      m.on("click", (e) => {
        const now = Date.now();
        const last = lastTap.current;
        const near = Math.abs(e.point.x - last.x) < 15 && Math.abs(e.point.y - last.y) < 15;
        if (last.t && near && (e.originalEvent.detail > 1 || now - last.t < 300)) return;
        lastTap.current = { t: now, x: e.point.x, y: e.point.y };
        const p = { lat: e.lngLat.lat, lng: e.lngLat.lng };
        // Reading the map: a tap on a pin or a marked shape says what it is. A fat finger gets a few pixels of grace.
        // Where a tap places a point, only pins and the staging point are read (a tap inside a turf still places);
        // where taps draw, nothing is: every tap is a corner.
        // No grace where a tap places a point: only a tap on the dot itself reads it, so a point can be nudged a
        // short way from where it is.
        const grace = pickRef.current ? 0 : 8;
        const around: [[number, number], [number, number]] = [[e.point.x - grace, e.point.y - grace], [e.point.x + grace, e.point.y + grace]];
        const readable = pickRef.current ? ["tc-pins", "tc-stage"] : ["tc-pins", "tc-stage", "tc-fill"];
        const hit = !editable && m.getLayer("tc-pins") ? m.queryRenderedFeatures(around, { layers: readable }).filter((f) => f.properties?.label).sort((x, y) => onTop(x.properties) - onTop(y.properties))[0] : undefined;
        if (hit) {
          // An event, not the address bar's hash: ten pins tapped must not be ten presses of Back.
          if (hit.properties.opens) window.dispatchEvent(new CustomEvent(OPEN_PIN_EVENT, { detail: hit.properties.id }));
          // setText, never setHTML: a pin's label can be text someone typed.
          popup.current?.setLngLat(hit.geometry.type === "Point" ? (hit.geometry.coordinates as [number, number]) : e.lngLat).setText(String(hit.properties.label)).addTo(m);
          return;
        }
        popup.current?.remove();
        // A tap on a pin already there (read above) never places another on top of it.
        if (pickRef.current) return pickRef.current(p);
        if (editable) place(p);
      });
      onMapReady(m, () => {
        if (cancelled) return;
        foldCredit(el.current);
        const { stroke: STROKE, fill: FILL, ink: INK } = colors();
        const styleLayers = m.getStyle().layers;
        const { underBlocks, overBuildings } = layerSlots(styleLayers);

        m.addSource("tc-shapes", { type: "geojson", data: collection([]) });
        m.addSource("tc-pins", { type: "geojson", data: collection([]) });
        m.addLayer({ id: "tc-fill", type: "fill", source: "tc-shapes", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": FILL, "fill-opacity": ["get", "opacity"] } }, underBlocks);
        m.addLayer({ id: "tc-line", type: "line", source: "tc-shapes", filter: ["all", ["!=", ["geometry-type"], "Point"], ["!", ["has", "dash"]]], paint: { "line-color": ["case", ["has", "ink"], INK, STROKE], "line-width": 2 } }, overBuildings);
        m.addLayer({ id: "tc-dash", type: "line", source: "tc-shapes", filter: ["all", ["!=", ["geometry-type"], "Point"], ["has", "dash"]], paint: { "line-color": ["case", ["has", "ink"], INK, STROKE], "line-width": 2, "line-dasharray": [3, 3] } }, overBuildings);
        // Dots sit flat to the screen and are drawn after the buildings, so a block in front never hides a door.
        m.addLayer({ id: "tc-corner", type: "circle", source: "tc-shapes", filter: ["has", "corner"], paint: { "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": STROKE, "circle-stroke-width": 2 } });
        m.addLayer({ id: "tc-pins", type: "circle", source: "tc-pins", layout: { "circle-sort-key": ["case", ["==", ["get", "next"], true], 1, ["has", "mark"], ["-", 0, ["get", "order"]], 0] }, paint: { "circle-radius": ["case", ["==", ["get", "next"], true], 12, 8], "circle-color": ["get", "color"], "circle-stroke-color": ["case", ["==", ["get", "next"], true], INK, "#ffffff"], "circle-stroke-width": ["case", ["==", ["get", "next"], true], 3, 2] } });
        // A stop's number on its dot. Only where the map's style brings letter shapes (the bare offline map has none);
        // where dots crowd, numbers that would collide are left out and the next door's is placed first.
        if (m.getStyle().glyphs) {
          m.addLayer({
            id: "tc-pin-marks",
            type: "symbol",
            source: "tc-pins",
            filter: ["has", "mark"],
            // Three digits are set smaller so they stay inside the dot.
            layout: { "text-field": ["get", "mark"], "text-font": ["Noto Sans Bold"], "text-size": ["case", ["==", ["get", "next"], true], 13, [">=", ["length", ["get", "mark"]], 3], 8, 10], "symbol-sort-key": ["case", ["==", ["get", "next"], true], 0, 1], "text-padding": 0 },
            paint: { "text-color": ["coalesce", ["get", "ink"], "#ffffff"] },
          });
        }
        m.addLayer({ id: "tc-stage", type: "circle", source: "tc-shapes", filter: ["has", "stage"], paint: { "circle-radius": 9, "circle-color": FILL, "circle-stroke-color": INK, "circle-stroke-width": 3 } });
        // The reader's own dot (empty until they ask): dark with a soft ring, unlike any door's colour.
        m.addSource("tc-me", { type: "geojson", data: collection([]) });
        // Under the doors, so it never covers the number of the door they are standing at; its ring still shows round it.
        m.addLayer({ id: "tc-me-ring", type: "circle", source: "tc-me", paint: { "circle-radius": 18, "circle-color": INK, "circle-opacity": 0.16 } }, "tc-pins");
        m.addLayer({ id: "tc-me", type: "circle", source: "tc-me", paint: { "circle-radius": 6, "circle-color": INK, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } }, "tc-pins");
        // Every house as a block, under our outlines and dots (it goes in under the first outline layer, once fetched).
        void addHouses(m as unknown as HouseMap, styleLayers, "tc-line", () => !cancelled && map.current === m);
        setReady(true);
      });
      map.current = m;
      // The container may be hidden when the map is made (a later builder step, a self-launch job): when it gets
      // its size, the map fills it and the first view is fitted again.
      let sized = el.current.clientWidth > 0 && el.current.clientHeight > 0;
      observer = new ResizeObserver(() => {
        if (!el.current || el.current.clientWidth === 0 || el.current.clientHeight === 0) return;
        m.resize();
        if (!sized) {
          sized = true;
          const to = focusRef.current;
          if (to) m.jumpTo({ center: [to.lng, to.lat], zoom: Z.focus });
          else if (initial.length > 1) m.fitBounds(box(), { padding: fitPadding(el.current, view === TILT, 32), maxZoom: Z.fit, duration: 0, ...view });
          else if (emptyRef.current && centerRef.current) m.jumpTo({ center: [centerRef.current.lng, centerRef.current.lat], zoom: Z.city });
        }
      });
      observer.observe(el.current);
      // Only a failed download of the map code (no signal) means "map unavailable"; a bug in the setup above
      // still surfaces as an error.
    }, () => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      observer?.disconnect();
      popup.current?.remove();
      map.current?.remove();
      map.current = null;
      host.remove();
      if (el.current === host) el.current = null;
    };
    // The initial view only; later edits redraw below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw turf and staging whenever they change.
  useEffect(() => {
    const source = ready ? (map.current?.getSource("tc-shapes") as GeoJSONSource | undefined) : undefined;
    if (!source) return;
    const ring = (pts: Point[]) => [...pts, pts[0]].map((p) => [p.lng, p.lat]);
    const shapes: Shape[] = [];
    if (points.length >= 3) shapes.push({ type: "Feature", properties: { opacity: 0.35 }, geometry: { type: "Polygon", coordinates: [ring(points)] } });
    else if (points.length === 2) shapes.push({ type: "Feature", properties: { dash: true }, geometry: { type: "LineString", coordinates: points.map((p) => [p.lng, p.lat]) } });
    if (editable) for (const p of (rectangleStart ? [...points, rectangleStart] : points)) shapes.push({ type: "Feature", properties: { corner: true }, geometry: { type: "Point", coordinates: [p.lng, p.lat] } });
    const day = fromTurf(dayTurf);
    if (day.length >= 3) shapes.push({ type: "Feature", properties: { opacity: 0.18, dash: true, label: dayTurfLabel }, geometry: { type: "Polygon", coordinates: [ring(day)] } });
    if (stage) shapes.push({ type: "Feature", properties: { stage: true, label: "Staging" }, geometry: { type: "Point", coordinates: [stage.lng, stage.lat] } });
    // The whole area the worker's latest signature fell in, as wide and tall as the grid makes it there (areaCell).
    const cell = area && areaCell(area);
    if (area && cell) {
      shapes.push({
        type: "Feature",
        properties: { opacity: 0.12, dash: true, ink: true, label: area.label },
        geometry: { type: "Polygon", coordinates: [[[cell.west, cell.south], [cell.east, cell.south], [cell.east, cell.north], [cell.west, cell.north], [cell.west, cell.south]]] },
      });
    }
    source.setData(collection(shapes));
  }, [points, stage, ready, editable, dayTurf, dayTurfLabel, area, rectangleStart]);

  // Pins in their own source: a corner tapped redraws the shape, not hundreds of dots.
  useEffect(() => {
    const source = ready ? (map.current?.getSource("tc-pins") as GeoJSONSource | undefined) : undefined;
    if (!source) return;
    // order: where dots overlap, the one on top is the one whose mark is drawn (marks go to the earlier pin), so a number never sits on another dot's colour.
    source.setData(collection(pins.map((pin, order) => ({ type: "Feature", properties: { order: order + 1, id: pin.id, color: pin.color, label: pin.label, opens: !!pin.opens, next: !!pin.next, ...(pin.mark ? { mark: pin.mark } : {}), ...(pin.markInk ? { ink: pin.markInk } : {}) }, geometry: { type: "Point", coordinates: [pin.lng, pin.lat] } }))));
  }, [ready, pins]);

  // Where the reader is, once they ask: watched by the phone, drawn here, sent nowhere.
  const [me, setMe] = useState<"off" | "on" | "refused">("off");
  const watch = useRef<number | null>(null);
  const here = useRef<[number, number] | null>(null);
  const meData = (at: [number, number] | null) => (map.current?.getSource("tc-me") as GeoJSONSource | undefined)?.setData(collection(at ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: at } }] : []));
  const stopWatching = () => {
    if (watch.current !== null) navigator.geolocation?.clearWatch(watch.current);
    watch.current = null;
  };
  const goToMe = () => map.current?.easeTo({ center: here.current!, zoom: Math.max(map.current.getZoom(), 16), duration: glide("move") });
  function startWatching() {
    if (watch.current !== null || !navigator.geolocation) return;
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        const first = !here.current;
        here.current = [p.coords.longitude, p.coords.latitude];
        meData(here.current);
        setMe("on");
        // Only the first fix moves the map (they just asked); after that the dot moves and the map stays put.
        if (first) goToMe();
      },
      (err) => {
        // Only a refusal ends it. No fix for a moment (indoors, between fixes) is routine: the watch carries on.
        if (err.code !== err.PERMISSION_DENIED) return;
        stopWatching();
        here.current = null;
        meData(null);
        setMe("refused");
      },
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
  }
  function findMe() {
    if (!navigator.geolocation) return setMe("refused");
    if (here.current && watch.current !== null) return goToMe();
    // A tap after a refusal asks again: they may have switched location on for the site since.
    startWatching();
  }
  // The phone's GPS rests while the page is not looked at (a walkbook stays open all shift), and picks up again after.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stopWatching();
      else if (here.current) startWatching();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stopWatching();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tilted or flat, by the button on the map.
  const tiltTo = (on: boolean) => {
    setTilted(on);
    map.current?.easeTo({ ...(on ? TILT : FLAT), duration: glide("short") });
  };

  // "All": every pin in the picture, from wherever the map is looking.
  const showAll = () => {
    const m = map.current;
    if (!m || pins.length === 0) return;
    const lngs = pins.map((p) => p.lng);
    const lats = pins.map((p) => p.lat);
    const on = m.getPitch() > 0;
    m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: fitPadding(el.current, on, 32), maxZoom: Z.fit, pitch: m.getPitch(), bearing: m.getBearing(), duration: glide("move") });
  };

  useEffect(() => {
    showAllRef.current = showAll;
  });

  const turfJson = toTurf(points);
  const turfText = turfJson ? JSON.stringify(turfJson) : "";
  const onTurf = useRef(onTurfChange);
  const onOpen = useRef(onExpandedChange);
  useEffect(() => {
    onTurf.current = onTurfChange;
    onOpen.current = onExpandedChange;
  });
  // Told by its text, so a redraw of the same outline is no change.
  useEffect(() => {
    onTurf.current?.(turfText ? (JSON.parse(turfText) as TurfPolygon) : null);
  }, [turfText]);
  useEffect(() => {
    onOpen.current?.(expanded);
  }, [expanded]);
  // The sheet is out of the way while a tool that draws is picked, and back when panning.
  const [sheetOpen, setSheetOpen] = useState(true);
  const drawing = mode === "turf" || mode === "rectangle";
  const [sheetFor, setSheetFor] = useState(drawing);
  if (sheetFor !== drawing) {
    setSheetFor(drawing);
    setSheetOpen(!drawing);
  }
  const inlineMode = useRef<DrawMode>(workspace ? "pan" : "turf");
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const titleNoun = noun.charAt(0).toUpperCase() + noun.slice(1);
  const help = mode === "pan" ? "Move around without changing the outline." : mode === "staging" ? "Choose where workers check in." : mode === "rectangle"
    ? (rectangleStart ? "Choose the opposite corner." : "Pick a first corner. The box replaces the outline when completed.")
    : "Tap each corner. The outline closes automatically after three.";

  function expandMap() {
    const d = dialog.current, full = fullDock.current, host = el.current;
    if (!d || !full || !host || d.open) return;
    inlineMode.current = mode;
    d.showModal();
    full.append(host);
    selectMode("pan");
    const m = map.current;
    if (m) {
      m.jumpTo(FLAT);
      setTilted(false);
      m.dragRotate.disable();
      m.touchPitch.disable();
      m.touchZoomRotate.disableRotation();
      m.keyboard.disableRotation();
      const compass = host.querySelector<HTMLButtonElement>(".maplibregl-ctrl-compass");
      if (compass) compass.disabled = true;
      m.scrollZoom.enable(); // The full-screen map has no page to scroll under it.
      m.resize();
    }
    setExpanded(true);
    editorHeading.current?.focus({ preventScroll: true });
  }

  function restoreMap() {
    const host = el.current;
    if (host) inlineDock.current?.append(host);
    const m = map.current;
    if (m) {
      m.dragRotate.enable();
      m.touchPitch.enable();
      m.touchZoomRotate.enableRotation();
      m.keyboard.enableRotation();
      const compass = host?.querySelector<HTMLButtonElement>(".maplibregl-ctrl-compass");
      if (compass) compass.disabled = false;
      m.scrollZoom.disable();
      m.resize();
      if (points.length) fitPoints(points);
    }
    selectMode(inlineMode.current);
    setExpanded(false);
    launcher.current?.focus({ preventScroll: true });
  }

  // A page's own "Draw" button opens the full-screen map (only a new value does, never the first).
  const lastSignal = useRef(openSignal);
  useEffect(() => {
    // Kept until the map is ready, so a press made while it loads still opens it.
    if (openSignal === lastSignal.current || !ready) return;
    lastSignal.current = openSignal;
    expandMap();
  });

  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [expanded]);

  function fitOutline() {
    const targets = [...points, ...(stage ? [stage] : [])];
    if (!targets.length) return showAll();
    fitPoints(targets);
  }

  function fitPoints(targets: Point[]) {
    const m = map.current;
    if (!m) return;
    if (targets.length === 1) return void m.jumpTo({ center: [targets[0].lng, targets[0].lat], zoom: Z.point });
    const lngs = targets.map((p) => p.lng), lats = targets.map((p) => p.lat);
    m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
      padding: fitPadding(el.current, false, 42), maxZoom: Z.fit, ...FLAT, duration: 0,
    });
  }

  const centerPoint = () => {
    const m = map.current;
    const p = m?.getCenter();
    if (p) place({ lng: p.wrap().lng, lat: p.lat });
  };

  const centerOnMyLocation = () => {
    if (!navigator.geolocation) return setDrawError("This browser cannot share your location.");
    setDrawError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => map.current?.jumpTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 14.5 }),
      () => setDrawError("Could not center on your location. Check location permissions and try again."),
      { timeout: 10_000 },
    );
  };

  return (
    <div className="space-y-2">
      {failed ? (
        <p className={`turf-map flex w-full items-center justify-center rounded-[var(--radius-card)] border border-border p-4 text-center text-muted-sm ${className}`}>
          {unavailableText}
        </p>
      ) : (
        <div className="relative">
          <div ref={inlineDock} className={`turf-map relative w-full overflow-hidden rounded-[var(--radius-card)] border border-border ${className}`} role="region" aria-label={label ?? (editable ? "Map: tap to draw the turf" : "Map of the assigned turf")} />
          {ready && !expanded && (
            <button type="button" className="turf-map-tilt" onClick={() => tiltTo(!tilted)}>
              {tilted ? "Flat" : "3D"}
              <span className="sr-only">{tilted ? ": look straight down" : ": tilt the map so buildings stand up"}</span>
            </button>
          )}
          {ready && locate && (
            <button type="button" className="turf-map-tilt turf-map-me" onClick={findMe} data-refused={me === "refused" || undefined} data-on={me === "on" || undefined}>
              <LocateFixed aria-hidden className="size-5" />
              <span className="sr-only">{me === "refused" ? "Location is off for Turfcut on this phone. Tap to ask again" : "Show where I am"}</span>
            </button>
          )}
          {ready && focus && pins.length > 1 && (
            <button type="button" className="turf-map-tilt turf-map-all" onClick={showAll}>
              All<span className="sr-only">: show every stop on the map</span>
            </button>
          )}
          {ready && editable && (
            <button ref={launcher} type="button" className={`btn-secondary ${editor.launcher} ${locate ? editor.withLocate : ""}`} onClick={expandMap} aria-haspopup="dialog" aria-expanded={expanded} aria-controls={dialogId}>
              <Maximize aria-hidden size={16} /> Full screen
            </button>
          )}
        </div>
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
          {!workspace && (
            <>
          <div className="flex flex-wrap items-center gap-2">
            {allowStaging && (
              <>
                <label className="chip">
                  <input type="radio" name="mapMode" className="sr-only" checked={mode === "turf"} onChange={() => selectMode("turf")} />
                  Draw turf
                </label>
                <label className="chip">
                  <input type="radio" name="mapMode" className="sr-only" checked={mode === "staging"} onChange={() => selectMode("staging")} />
                  Place staging point
                </label>
              </>
            )}
            <button type="button" className="btn-ghost btn-sm" disabled={!points.length} onClick={() => edit({ type: "remove-corner" })}>
              Undo corner
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={!points.length} onClick={() => edit({ type: "clear" })}>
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
              onClick={centerOnMyLocation}
            >
              Use my location
            </button>
          </div>
          <p className="text-hint">
            {mode === "turf" ? `Tap the map to add the ${noun}'s corners (3 or more).` : "Tap the map where workers check in."}{" "}
            {turfJson ? `${noun.charAt(0).toUpperCase()}${noun.slice(1)}: ${points.length} corners.` : `No ${noun} drawn.`}{" "}
            {drawError && <span role="status">{drawError} </span>}
            {allowStaging && (stage ? "Staging point set." : "No staging point — check-in won't compare locations.")}
          </p>
            </>
          )}
          <dialog ref={dialog} id={dialogId} aria-labelledby={`${dialogId}-name`} className={`${editor.editor} ${workspace ? editor.withPanel : ""}`} onClose={restoreMap} onCancel={(ev) => {
            if (!rectStartRef.current) return;
            ev.preventDefault();
            selectMode("rectangle");
          }}>
            <header className={editor.header}>
              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-wide text-subtle">Map workspace</p>
                <h2 ref={editorHeading} tabIndex={-1} id={`${dialogId}-name`} className="text-lg leading-tight font-bold">{workspace?.title ?? `${titleNoun} editor`}</h2>
              </div>
              <button type="button" className="btn-primary shrink-0" onClick={() => dialog.current?.close()}>Done</button>
            </header>
            <div className={`relative isolate min-h-0 ${mode === "pan" ? "" : editor.cursorActive}`}>
              <div ref={fullDock} className="absolute inset-0" role="region" aria-label={`Full-screen map for editing ${noun}`} />
              <button type="button" className={`btn-secondary ${editor.location}`} onClick={centerOnMyLocation} aria-label="Use my location">
                <LocateFixed size={18} aria-hidden />
              </button>
              {mode !== "pan" && <div className={editor.centerMark} aria-hidden><Crosshair size={17} /></div>}
            </div>
            {workspace && expanded && (
              <aside className={editor.panel} data-open={sheetOpen || undefined} aria-label={workspace.title}>
                <button type="button" className={editor.sheetHandle} aria-expanded={sheetOpen} aria-controls={`${dialogId}-panel`} onClick={() => setSheetOpen(!sheetOpen)}>
                  <span className="min-w-0 flex-1 text-left">{workspace.summary}</span>
                  {sheetOpen ? <ChevronDown aria-hidden size={18} /> : <ChevronUp aria-hidden size={18} />}
                </button>
                <div id={`${dialogId}-panel`} className={editor.panelBody}>{workspace.panel}</div>
              </aside>
            )}
            <footer className={editor.footer}>
              <div className={editor.tools}>
                <div className={editor.toolset} role="group" aria-label="Drawing mode">
                  <MapTool icon={Hand} pressed={mode === "pan"} onClick={() => selectMode("pan")}>Pan</MapTool>
                  <MapTool icon={Pentagon} pressed={mode === "turf"} onClick={() => selectMode("turf")}>Polygon</MapTool>
                  <MapTool icon={Square} pressed={mode === "rectangle"} onClick={() => selectMode("rectangle")}>Rectangle</MapTool>
                  {allowStaging && <MapTool icon={LocateFixed} pressed={mode === "staging"} onClick={() => selectMode("staging")} label="Place staging point">Staging</MapTool>}
                </div>
                <div className={`${editor.toolset} ${editor.actions}`} role="group" aria-label="Outline actions">
                  <MapTool icon={Undo2} disabled={mode === "staging" || (!rectangleStart && !sketch.before.length)} onClick={() => rectangleStart ? selectMode("rectangle") : edit({ type: "undo" })}>Undo</MapTool>
                  <MapTool icon={Redo2} disabled={mode === "staging" || !sketch.after.length || !!rectangleStart} onClick={() => edit({ type: "redo" })}>Redo</MapTool>
                  {mode === "staging"
                    ? <MapTool icon={MapPinOff} disabled={!stage} onClick={() => setStage(null)} label="Remove staging point">Remove</MapTool>
                    : <MapTool icon={Trash2} disabled={!points.length && !rectangleStart} onClick={() => { selectMode(mode); edit({ type: "clear" }); }} label="Clear outline">Clear</MapTool>}
                  <MapTool icon={Scan} disabled={!points.length && !stage && !pins.length} onClick={fitOutline} label="Fit outline or stops">Fit</MapTool>
                </div>
              </div>
              {mode !== "pan" && (
                <button type="button" className="btn-secondary btn-sm min-h-11 justify-self-start" onClick={centerPoint}>
                  {mode === "staging" ? "Place at center" : "Add corner at center"}
                </button>
              )}
              <p className="col-span-full text-xs text-muted" role="status">
                {drawError || help} {turfJson ? `${points.length} corners.` : points.length ? `${points.length} of 3 corners needed.` : "No outline yet."}
              </p>
            </footer>
          </dialog>
        </>
      )}
    </div>
  );
}
