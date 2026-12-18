"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, LngLatBoundsLike, Map as GlMap, Popup } from "maplibre-gl";
import { glide, motionReduced } from "@/lib/motion";
import { useFieldLive } from "@/components/staff/FieldLive";
import { AssignThisTurfButton, useTurfPick } from "@/components/staff/TurfPick";
import { fillOpacity, zoneFill, type ZoneSummary } from "@/lib/field-live";
import { addHouses, type HouseMap, fitPadding, foldCredit, layerSlots, loadMapGl, onMapReady, MAP_TRANSFORM, MAP_FLAT, MAP_STYLE, MAP_TILT, US_CENTER } from "@/lib/map-gl";

const token = (name: string, fallback: string) => (typeof document === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);

const tip = (z: { onGround: number; total: number }) => `${z.onGround} of ${z.total} on the ground`;
const corners = (zones: ZoneSummary[]) => zones.flatMap((z) => z.turf.coordinates[0]);
const box = (cs: [number, number][]): LngLatBoundsLike => [
  [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1]))],
  [Math.max(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[1]))],
];
const MAX_ZOOM = 16;

/**
 * P1.7 coverage map: every turf drawn for a shift in the window, filling as
 * its workers check in and emptying as they check out. Zones only, never
 * pins: who is where is not this map's business (decision 3). Zones come
 * from the live summary, so the fills move with the figures above.
 */
export function CoverageMap({ initial, className = "h-72", names = {} }: { initial: ZoneSummary[]; className?: string; /** Each turf's name as its card says it, by zone id: what the line under the map calls a zone chosen here. */ names?: Record<string, string> }) {
  const zones = useFieldLive()?.zones ?? initial;
  // People who may assign turf can tap a zone to choose it: it is named under the map, with the button that starts the
  // Assign panel from it. The tap itself changes nothing else, so a double-tap to zoom or a stray touch costs nothing.
  // `pickable` (the reader may assign turf) decides the shape drawn here and never changes under an open page, so the
  // map is not rebuilt. `choosable` (some shift can take turf right now) can change, and only switches the tap on and off.
  const turfPick = useTurfPick();
  const pickable = turfPick !== null;
  const choosable = turfPick?.offering ?? false;
  const canChoose = useRef(choosable);
  useEffect(() => {
    canChoose.current = choosable;
  });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen = zones.find((z) => z.id === chosenId) ?? null;
  // A zone chosen earlier is not shown as chosen while nothing can take turf: there is nothing to do with it.
  const shownChoice = choosable ? chosenId : null;
  const framed = useRef(false);
  // Whether the reader has moved or zoomed the map themselves.
  const moved = useRef(false);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<GlMap | null>(null);
  const popup = useRef<Popup | null>(null);
  // The zones already on the map, by id: a new one may need the view widened.
  const drawn = useRef(new Set<string>());
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tilted, setTilted] = useState(true);

  // Create the map once, framed on every zone.
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    loadMapGl().then((gl) => {
      if (cancelled || !el.current || map.current) return;
      const first = corners(initial);
      let m: GlMap;
      try {
        m = new gl.Map({
          container: el.current,
          style: MAP_STYLE,
          // MapLibre's own motion (its zoom buttons, double-tap zoom, the glide after a drag) follows the phone's
          // setting by itself, but not "Less motion" in Display settings. Always a boolean: the setting is page-wide
          // in MapLibre, so a lone `true` would outlive the person switching back. Read as the map is made: a change
          // of setting while a map is open reaches the next map.
          reduceMotion: motionReduced(),
          transformStyle: MAP_TRANSFORM,
          ...MAP_TILT,
          center: US_CENTER,
          zoom: 3,
          ...(first.length ? { bounds: box(first), fitBoundsOptions: { padding: fitPadding(el.current, true, 24), maxZoom: MAX_ZOOM, ...MAP_TILT } } : {}),
          maxPitch: 70,
          // The page scrolls under a wheel; the +/− buttons and a pinch zoom.
          scrollZoom: false,
          attributionControl: { compact: true },
        });
      } catch {
        // No WebGL on this device or browser: the figures are in words on the page.
        setFailed(true);
        return;
      }
      m.addControl(new gl.NavigationControl({ visualizePitch: true }), "top-left");
      popup.current = new gl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "16rem", offset: 10 });
      // Only a move the reader made themselves (it carries their own event) counts as theirs.
      m.on("movestart", (e) => {
        if ((e as { originalEvent?: unknown }).originalEvent) moved.current = true;
      });
      const zoneAt = (point: { x: number; y: number }) => (m.getLayer("cz-fill") ? m.queryRenderedFeatures([point.x, point.y], { layers: ["cz-fill"] })[0] : undefined);
      // A tap on a zone says how many are on the ground there and, for people who may assign turf, chooses it.
      // A tap outside every zone lets go of the chosen one.
      m.on("click", (e) => {
        const hit = zoneAt(e.point);
        if (!hit) {
          popup.current?.remove();
          return setChosenId(null);
        }
        // setText, never setHTML.
        popup.current?.setLngLat(e.lngLat).setText(String(hit.properties.tip)).addTo(m);
        if (canChoose.current) setChosenId(String(hit.properties.id));
      });
      // With a mouse: the count follows the pointer over a zone, and the zone looks tappable when it is (globals.css).
      m.on("mousemove", (e) => {
        const hit = zoneAt(e.point);
        el.current?.toggleAttribute("data-over-zone", !!hit);
        if (hit) popup.current?.setLngLat(e.lngLat).setText(String(hit.properties.tip)).addTo(m);
        else popup.current?.remove();
      });
      m.on("mouseout", () => {
        el.current?.removeAttribute("data-over-zone");
        popup.current?.remove();
      });
      m.on("pitchend", () => setTilted(m.getPitch() > 0));
      onMapReady(m, () => {
        if (cancelled) return;
        foldCredit(el.current);
        const stroke = token("--link", "#5a3a8a");
        const fill = token("--map-fill", "#5a3b82");
        const styleLayers = m.getStyle().layers;
        const { underBlocks, overBuildings } = layerSlots(styleLayers);

        m.addSource("cz", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({ id: "cz-fill", type: "fill", source: "cz", paint: { "fill-color": fill, "fill-opacity": ["get", "opacity"] } }, underBlocks);
        m.addLayer({ id: "cz-line", type: "line", source: "cz", paint: { "line-color": stroke, "line-width": ["case", ["get", "chosen"], 4, 2] } }, overBuildings);
        // Every house as a block, under our outlines and dots (it goes in under the first outline layer, once fetched).
        void addHouses(m as unknown as HouseMap, styleLayers, "cz-line", () => !cancelled && map.current === m);
        setReady(true);
      });
      map.current = m;
      // A map made while its container is hidden gets its size, and its first frame, when the container shows.
      let sized = el.current.clientWidth > 0 && el.current.clientHeight > 0;
      observer = new ResizeObserver(() => {
        if (!el.current || el.current.clientWidth === 0 || el.current.clientHeight === 0) return;
        m.resize();
        if (!sized) {
          sized = true;
          if (first.length) m.fitBounds(box(first), { padding: fitPadding(el.current, true, 24), maxZoom: MAX_ZOOM, ...MAP_TILT, duration: 0 });
        }
      });
      observer.observe(el.current);
    }, () => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      popup.current?.remove();
      map.current?.remove();
      map.current = null;
      drawn.current = new Set();
    };
    // The first zones frame the map; later ones are drawn by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw the zones as they are now: new ones appear, known ones take their new fill, gone ones go.
  useEffect(() => {
    const m = map.current;
    const source = ready ? (m?.getSource("cz") as GeoJSONSource | undefined) : undefined;
    if (!m || !source) return;
    source.setData({
      type: "FeatureCollection",
      features: zones.map((z) => ({
        type: "Feature" as const,
        // Capped so the streets under a busy zone stay readable.
        properties: { id: z.id, tip: tip(z), opacity: Math.min(0.5, fillOpacity(zoneFill(z))), chosen: z.id === shownChoice },
        geometry: z.turf,
      })),
    });
    // By where the corner lands on the screen: a tilted map's own bounds are a box round what shows, and take in
    // ground that doesn't.
    const size = m.getCanvas().getBoundingClientRect();
    const onScreen = (c: [number, number]) => {
      const at = m.project(c);
      return at.x >= 0 && at.y >= 0 && at.x <= size.width && at.y <= size.height;
    };
    const added = zones.filter((z) => !drawn.current.has(z.id));
    drawn.current = new Set(zones.map((z) => z.id));
    // The map is framed on the zones it opened with. A turf assigned since then may lie outside that view, with its
    // card showing and nothing on the map: bring every zone into view then. Never once the reader has moved or zoomed
    // the map themselves (the view is theirs to keep), and never when the new zone is already in view.
    if (framed.current && !moved.current && corners(added).some((c) => !onScreen(c))) {
      const all = corners(zones);
      if (all.length) m.fitBounds(box(all), { padding: fitPadding(el.current, m.getPitch() > 0, 24), maxZoom: MAX_ZOOM, pitch: m.getPitch(), bearing: m.getBearing(), duration: glide("short") });
    }
    framed.current = true;
  }, [zones, ready, shownChoice]);

  // Tilted or flat, by the button on the map. Not a move that makes the view the reader's own: the frame still follows new zones.
  const tiltTo = (on: boolean) => {
    setTilted(on);
    map.current?.easeTo({ ...(on ? MAP_TILT : MAP_FLAT), duration: glide("short") });
  };

  const onGround = zones.reduce((n, z) => n + z.onGround, 0);
  const total = zones.reduce((n, z) => n + z.total, 0);
  const label = `Coverage map: ${zones.length} ${zones.length === 1 ? "turf" : "turfs"}, ${onGround} of ${total} shifts on the ground`;
  if (failed) {
    return <p className={`turf-map coverage-map flex w-full items-center justify-center rounded-[var(--radius-card)] border border-border p-4 text-center text-muted-sm ${className}`}>The map needs signal. {label.replace("Coverage map: ", "")}.</p>;
  }
  // A region, not an image: the map's zoom buttons and attribution link inside it must stay reachable.
  const region = (
    <div className="relative">
      <div ref={el} data-pickable={choosable ? "" : undefined} className={`turf-map coverage-map w-full overflow-hidden rounded-[var(--radius-card)] border border-border ${className}`} role="region" aria-label={label} />
      {ready && (
        <button type="button" className="turf-map-tilt" onClick={() => tiltTo(!tilted)}>
          {tilted ? "Flat" : "3D"}
          <span className="sr-only">{tilted ? ": look straight down" : ": tilt the map so buildings stand up"}</span>
        </button>
      )}
    </div>
  );
  if (!pickable) return region;
  // A zone the live count knows before the page's cards do has no name yet.
  const chosenName = chosen ? (names[chosen.id] ?? "") : "";
  return (
    <div className="min-w-0 space-y-2">
      {region}
      {/* Always there and always the same height (two rows on a phone, one from sm), with a long name cut short: choosing a
          zone moves nothing on the page. The phone's height holds Sunlight's taller button (44px) under a line of text.
          The cards' buttons do the same from a keyboard. */}
      <div className="flex min-h-17 flex-col items-start justify-center gap-1 text-sm text-subtle sm:min-h-11 sm:flex-row sm:items-center sm:justify-start sm:gap-3" data-chosen-turf={chosen?.id}>
        {chosen && choosable ? (
          <>
            <p className="flex max-w-full min-w-0 gap-1">
              <span className="truncate font-semibold text-fg">{chosenName || "This turf"}</span>
              {/* The quantity is named, as on the cards (#113 review, P3). */}
              <span className="shrink-0">
                · {chosen.onGround} of {chosen.total} {chosen.total === 1 ? "shift" : "shifts"} checked in now
              </span>
            </p>
            <AssignThisTurfButton id={chosen.id} name={chosenName} turf={chosen.turf} />
          </>
        ) : (
          <p>{choosable ? "Tap a turf on the map to assign it to more shifts." : "No shift in this view can take turf right now: it goes on shifts that are coming up or running."}</p>
        )}
      </div>
    </div>
  );
}
