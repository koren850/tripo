// The map (Leaflet): place pins drawn on a canvas, stays as houses, the "where am I" dot, and the limits and start view
// from the trip settings. The drawn map under them (streets, names) is base.ts: it is big, so it loads after the list is
// on screen, and everything here works without it.
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useApp } from "../data/store";
import { useVisible } from "../lib/visible";
import { CATS, HOME, catOf, catSvg, col, hasPos, isStay, personColor, stayLabel, type Place } from "../lib/places";
import { field, lang, locale, t, useLangKey } from "../i18n";
import { edges, isWide, sheetVisible } from "../lib/layout";
import { nameOf, namesOf, useMyId, useRoster } from "../lib/roster";
import { hhmm } from "../lib/meets";
import { resumeLocating, useLoc } from "../lib/locate";
import { TRIP, tripCity, type TripCfg } from "../lib/trip";
import { OFFLINE } from "../../../lib/geo.js";
import type { Look, addBaseMap } from "./base";
import MapFoot, { useSavedMap } from "./OfflineMap";

/* All pins except the selected one are drawn on ONE canvas: pinch-zoom moves a single element instead of ~180 DOM markers.
   Each pin look is an SVG rasterised once to an offscreen canvas ("sprite"). */
type Pin = { id: string; p: Place; ll: L.LatLng };
const pinPath = (o: number, w: number, rb: number) => {
  const R = w / 2;
  return `M${o + R} ${o}A${R} ${R} 0 0 1 ${o + w} ${o + R}A${R} ${R} 0 0 1 ${o + R} ${o + w}L${o + rb} ${o + w}A${rb} ${rb} 0 0 1 ${o} ${o + w - rb}L${o} ${o + R}A${R} ${R} 0 0 1 ${o + R} ${o}Z`;
};
type Sprite = { img: HTMLImageElement | HTMLCanvasElement; D: number; s: number; ok: boolean };
const sprites = new Map<string, Sprite>();
function sprite(cat: string, sm: boolean, must: boolean, color: string, gold: string, onReady: () => void): Sprite {
  const k = [cat, sm, must, color, gold, CATS[catOf(cat)]?.i].join("|"); // (the icon: a category can get a new one)
  let sp = sprites.get(k);
  if (sp) return sp;
  const s = sm ? 22 : 30, bw = sm ? 1.5 : 2, is = sm ? 11 : 15, D = Math.ceil(s * 1.5) + 12, c = D / 2, r = Math.min(3, Math.ceil(devicePixelRatio || 1));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${D * r}" height="${D * r}" viewBox="0 0 ${D} ${D}"><defs><filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000" flood-opacity=".35"/></filter></defs>` +
    `<g transform="translate(${c - s / 2} ${c - s / 2}) rotate(-45 ${s / 2} ${s / 2})">${must ? `<path d="${pinPath(-2, s + 4, 6)}" fill="${gold}" filter="url(#f)"/>` : `<path d="${pinPath(0, s, 4)}" fill="#fff" filter="url(#f)"/>`}<path d="${pinPath(bw, s - 2 * bw, Math.max(4 - bw, 1))}" fill="${color}"/></g>` +
    `<svg x="${c - is / 2}" y="${c - is / 2}" width="${is}" height="${is}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CATS[catOf(cat)].i}</svg></svg>`;
  const img = new Image();
  const created: Sprite = { img, D, s, ok: false };
  img.onload = () => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = D * r;
    cv.getContext("2d")!.drawImage(img, 0, 0);
    created.img = cv; created.ok = true; onReady();
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  sprites.set(k, created);
  return created;
}

const DONE_GREY = "#6b7280";
let pal: { gold: string; cols: Record<string, string> } | null = null;
function palette() {
  if (pal) return pal;
  const cs = getComputedStyle(document.documentElement), cols: Record<string, string> = {};
  for (const c of Object.keys(CATS)) { const v = col(c); cols[c] = v.startsWith("var(") ? cs.getPropertyValue(v.slice(4, -1)).trim() || "#0d0d0d" : v; }
  return (pal = { gold: cs.getPropertyValue("--gold").trim(), cols });
}

/** How far out you can zoom: a city trip stays at city level; with no trip area yet, the whole world. */
const isWorld = (t: TripCfg) => t.bounds[1][0] - t.bounds[0][0] > 20;
/** Where the map starts before it zooms to the places: street level in the trip's city, the whole world without one. */
const startZoom = (t: TripCfg) => (isWorld(t) ? 2 : Math.max(minZoomFor(t), Math.min(15, fitZoom(t) + 2)));
/** The zoom at which the whole trip area fits on the free part of this screen (a road trip spans far more than a city). */
const fitZoom = (t: TripCfg) => {
  const [[s, w], [n, e]] = t.bounds, my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const { left, top, right, bottom } = edges(), W = Math.max(80, innerWidth - left - right), H = Math.max(80, innerHeight - top - bottom);
  const zx = Math.log2((W * 360) / (256 * (e - w))), zy = Math.log2((H * 2 * Math.PI) / (256 * (my(n) - my(s))));
  return Math.max(2, Math.floor(Math.min(zx, zy)));
};
/** Far enough out to see the whole trip area. With no connection and a saved map: not so far that nothing is saved for it
 *  (map zoom z draws tiles of z - 1). */
const minZoomFor = (t: TripCfg) => {
  const z = isWorld(t) ? 2 : Math.min(13, fitZoom(t));
  return !navigator.onLine && useSavedMap.getState().saved ? Math.max(z, OFFLINE.minZoom + 1) : z;
};

/** Leaflet keeps the trip's area against the edges of the whole map, half of which is under the drawer: places in the south
 *  of a small area could then never be seen. Here the wall is around the free part of the screen. */
function wallAroundFreePart(map: L.Map) {
  const m = map as any, whole = m._getBoundsOffset;
  m._getBoundsOffset = (view: L.Bounds, area: L.LatLngBounds, zoom?: number) => {
    const { left, top, right, bottom } = edges();
    return whole.call(m, L.bounds(view.min!.add([left, top]), view.max!.subtract([right, bottom])), area, zoom);
  };
  // while a finger drags, Leaflet uses limits it worked out at the start
  map.on("dragstart", () => {
    const drag = m.dragging, { left, top, right, bottom } = edges(), size = map.getSize();
    if (!drag._offsetLimit) return;
    const area = map.options.maxBounds as L.LatLngBounds, nw = map.latLngToContainerPoint(area.getNorthWest()), se = map.latLngToContainerPoint(area.getSouthEast());
    drag._offsetLimit = L.bounds([left - nw.x, top - nw.y], [size.x - right - se.x, size.y - bottom - se.y]);
  });
}

const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : darkQuery.matches; };
const canDraw = () => { const gl = document.createElement("canvas").getContext("webgl2"); gl?.getExtension("WEBGL_lose_context")?.loseContext(); return !!gl; };
/** Once the page has nothing more urgent to do. */
const whenIdle = (go: () => void) => { "requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 300); };

/** A tap on a house or a "meet here" pin: while a point is being chosen it is that point, like anywhere on the map. */
const tapped = (at: L.LatLng, open: () => void) => { const { picking } = useApp.getState(); if (picking) picking(at); else open(); };

export default function MapView() {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pins = useRef<Pin[]>([]);
  const layerRef = useRef<any>(null);
  const selMarker = useRef<L.Marker | null>(null);
  const stays = useRef(new Map<string, L.Marker>());
  const [noMap, setNoMap] = useState(false);
  const { rows } = useVisible();
  const places = useApp((s) => s.places), sel = useApp((s) => s.sel), view = useApp((s) => s.view);
  const fitTick = useApp((s) => s.fitTick), q = useApp((s) => s.q), loaded = useApp((s) => s.loaded);
  const me = useMyId(), people = useRoster(), homeId = useApp((s) => s.homeId), langKey = useLangKey(), cats = useApp((s) => s.trip);

  /* create the map once */
  useEffect(() => {
    const tr = useApp.getState().trip;
    const map = L.map(el.current!, {
      zoomControl: false, attributionControl: false, minZoom: minZoomFor(tr), maxZoom: 19,
      // A pinch stops exactly where the fingers leave it: snapping to a whole zoom level afterwards zooms around the
      // screen centre, so the spot you pinched slid away ("jumps"). Buttons, double-tap and the wheel still step by 1.
      zoomSnap: 0, zoomDelta: 1, wheelPxPerZoomLevel: 120,
      // The edge of the trip's area is a firm wall: a softer one let the map be dragged past it, then sprang back.
      maxBounds: tr.bounds, maxBoundsViscosity: 1,
    });
    wallAroundFreePart(map);
    map.setView([HOME.lat, HOME.lng], startZoom(tr));
    mapRef.current = map;
    // The drawn map, once the list had its turn. Without it (no WebGL, or its file didn't load) pins and list still work.
    let base: ReturnType<typeof addBaseMap> | null = null, gone = false;
    const look = (): Look => ({ dark: isDark(), topo: useApp.getState().trip.mapStyle === "topo", lang: lang() });
    const loadBase = async (tries = 0) => {
      try {
        if (!canDraw()) throw new Error("no WebGL 2"); // (before fetching a megabyte for nothing)
        const { addBaseMap } = await import("./base");
        if (gone) return;
        base = addBaseMap(map, look());
        (window as any).__gl = base.gl; // for the tests
        base.gl.once("idle", () => useSavedMap.setState({ drawn: true }));
        setNoMap(false);
      } catch (e) {
        if (gone) return;
        console.warn("map", e);
        setNoMap(true);
        // Not loaded for lack of a connection: when it is back. (A phone that can't draw it fails the same way again.)
        if (tries < 3) addEventListener("online", () => { if (!gone) loadBase(tries + 1); }, { once: true });
      }
    };
    whenIdle(() => { if (!gone) loadBase(); });
    // The owner switched the map style, or this person the language: drawn anew at once.
    const unsubLook = useApp.subscribe((s, o) => { if (s.trip !== o.trip || s.lang !== o.lang) base?.setLook(look()); });
    const limitZoom = () => map.setMinZoom(minZoomFor(TRIP));
    addEventListener("online", limitZoom); addEventListener("offline", limitZoom);
    const unsubSaved = useSavedMap.subscribe((s, o) => { if (!s.saved !== !o.saved) limitZoom(); });

    map.createPane("pins").style.zIndex = "590";
    const smallPins = () => map.getZoom() < 15;
    const PinLayer = (L.Canvas as any).extend({
      options: { pane: "pins", padding: 0.15 },
      onAdd(this: any) { (L.Canvas.prototype as any).onAdd.call(this); this._container.style.pointerEvents = "none"; },
      _update(this: any) {
        if (this._map._animatingZoom && this._bounds) return;
        (L.Renderer.prototype as any)._update.call(this);
        const b = this._bounds, z = b.getSize(), r = Math.min(2, devicePixelRatio || 1), c = this._container;
        L.DomUtil.setPosition(c, b.min);
        // Reallocating the canvas is expensive (≈20 MB at 3x): only when its size really changes. 2x is sharp enough for pins.
        const w = Math.round(r * z.x), h = Math.round(r * z.y);
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.style.width = z.x + "px"; c.style.height = z.y + "px"; }
        this._r = r; this.paint();
      },
      paint(this: any) {
        const b = this._bounds, ctx = this._ctx;
        if (!b || !ctx || !this._map) return;
        const r = this._r || 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this._container.width, this._container.height);
        ctx.setTransform(r, 0, 0, r, -b.min.x * r, -b.min.y * r);
        const { gold, cols } = palette(), sm = smallPins();
        for (const it of pins.current) {
          const pt = map.latLngToLayerPoint(it.ll);
          if (pt.x < b.min.x - 30 || pt.x > b.max.x + 30 || pt.y < b.min.y - 10 || pt.y > b.max.y + 50) continue;
          // Done: still there, but small, grey and underneath, so what's left to do stands out.
          const c = catOf(it.p.cat), done = !!it.p.done;
          const sp = sprite(c, sm || done, !!it.p.must && !done, done ? DONE_GREY : cols[c], gold, () => this.paintSoon());
          if (!sp.ok) continue;
          ctx.globalAlpha = done ? 0.8 : 1;
          ctx.drawImage(sp.img, pt.x - sp.D / 2, pt.y - sp.s / 2 - sp.D / 2, sp.D, sp.D);
        }
        ctx.globalAlpha = 1;
      },
      // After a jump of more than a screen L.Canvas "redraws its paths" here; it has none, so it only wiped the pins.
      _updatePaths(this: any) { this._postponeUpdatePaths = false; this.paint(); },
      // Many sprites finish loading at start-up: one repaint per frame, not one per sprite.
      paintSoon(this: any) { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this.paint(); }); },
    });
    const layer = new PinLayer().addTo(map);
    layerRef.current = layer;
    // Pin colours come from CSS variables: read them once, and again when the phone switches light/dark.
    const onTheme = () => { pal = null; layer.paint(); base?.setLook(look()); };
    darkQuery.addEventListener("change", onTheme);
    const forced = new MutationObserver(onTheme); // <html data-theme="dark">
    forced.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    const hitPin = (cp: L.Point) => {
      const s = smallPins() ? 22 : 30, rad = Math.max(s / 2 + 5, 19);
      for (let i = pins.current.length - 1; i >= 0; i--) {
        const q = map.latLngToContainerPoint(pins.current[i].ll);
        if (Math.hypot(cp.x - q.x, cp.y - (q.y - s / 2)) <= rad) return pins.current[i].id;
      }
      return null;
    };
    (window as any).__map = map; // for the tests (test/pinch.mjs)
    (window as any).__pinPts = () => {
      const R = map.getContainer().getBoundingClientRect(), s = smallPins() ? 22 : 30;
      return pins.current.map((it) => { const q = map.latLngToContainerPoint(it.ll); return { id: it.id, x: R.left + q.x, y: R.top + q.y - s / 2 }; });
    };
    map.on("click", (e: L.LeafletMouseEvent) => {
      const st = useApp.getState();
      if (st.picking) { st.picking(e.latlng); return; }
      const h = hitPin(e.containerPoint);
      if (h) return st.openDetail(h);
      if (st.snap > 0 && !isWide()) st.setSnap(0);
    });
    // The screen changed size (rotation, keyboard, the browser's bars): keep what's on screen where it is (the default
    // keeps the centre, which moved the map by half the change), once per frame.
    let resizeRaf = 0;
    const onResize = () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => map.invalidateSize({ pan: false })); };
    addEventListener("resize", onResize);
    return () => {
      gone = true;
      unsubLook(); unsubSaved(); base?.stop(); forced.disconnect(); darkQuery.removeEventListener("change", onTheme);
      removeEventListener("online", limitZoom); removeEventListener("offline", limitZoom); removeEventListener("resize", onResize);
      map.remove();
    };
  }, []);

  /* pins */
  useEffect(() => {
    const map = mapRef.current!;
    pins.current = rows.filter(([id, p]) => hasPos(p) && id !== sel)
      .sort(([, a], [, b]) => (+!!b.done - +!!a.done) || (+!!a.must - +!!b.must) || ((b.lat as number) - (a.lat as number)))
      .map(([id, p]) => ({ id, p, ll: L.latLng(p.lat as number, p.lng as number) }));
    layerRef.current?.paint();

    // selected place: a DOM marker on top
    selMarker.current?.remove(); selMarker.current = null;
    const p = sel ? places.get(sel) : null;
    if (hasPos(p) && !isStay(p)) {
      const cls = ["pin", p.must ? "must" : "", p.done ? "done" : "", "sel"].join(" ");
      const icon = L.divIcon({ className: "", html: `<div class="${cls}" style="--c:${col(p.cat)}">${catSvg(p.cat)}</div>`, iconSize: [30, 30], iconAnchor: [15, 30] });
      selMarker.current = L.marker([p.lat, p.lng], { icon, zIndexOffset: 900, title: field(p, "name") }).addTo(map);
    }

    // Stays: the viewer's own stay is the big house; other people's stays are smaller, labelled with who sleeps there.
    const seen = new Set<string>();
    for (const [id, sp] of places) {
      if (!isStay(sp) || !hasPos(sp)) continue;
      seen.add(id);
      const mine = id === homeId, label = stayLabel(sp, me);
      const key = `${mine}|${label}`;
      let m = stays.current.get(id);
      if (m && (m as any)._k !== key) { m.remove(); m = undefined; }
      if (!m) {
        const icon = mine
          ? L.divIcon({ className: "", html: `<div class="home mine">${catSvg("stay")}</div>`, iconSize: [42, 42], iconAnchor: [21, 21] })
          : L.divIcon({ className: "", html: `<div class="home fam" style="position:relative">${catSvg("stay")}<span class="stayl"></span></div>`, iconSize: [36, 36], iconAnchor: [18, 18] });
        m = L.marker([sp.lat, sp.lng], { icon, zIndexOffset: mine ? 1000 : 950, keyboard: true, title: label }).addTo(map);
        (m as any)._k = key;
        m.on("click", (e: L.LeafletMouseEvent) => tapped(e.latlng, () => useApp.getState().openDetail(id)));
        stays.current.set(id, m);
        const lab = m.getElement()?.querySelector(".stayl");
        if (lab) lab.textContent = namesOf(sp.guests).join(" & ") || field(sp, "short") || t("Stay");
      } else m.setLatLng([sp.lat, sp.lng]);
    }
    for (const [id, m] of stays.current) if (!seen.has(id)) { m.remove(); stays.current.delete(id); }
  }, [rows, sel, places, me, people, homeId, langKey, cats]); // (cats: new category icons or colours repaint the pins)

  /* centre the selected place above the drawer */
  useEffect(() => {
    if (view !== "detail" || !sel) return;
    const p = useApp.getState().places.get(sel);
    if (!hasPos(p)) return;
    const map = mapRef.current!;
    requestAnimationFrame(() => {
      const off = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
      const z = Math.max(map.getZoom(), 16);
      map.setView(map.unproject(map.project([p.lat as number, p.lng as number], z).add(off), z), z);
    });
  }, [sel, view]);

  /* fit visible places after a filter change, a search pause, or first load */
  const fit = () => {
    const map = mapRef.current!;
    const pts = rows.filter(([, p]) => hasPos(p)).map(([, p]) => [p.lat, p.lng] as [number, number]);
    if (!pts.length) return;
    pts.push([HOME.lat, HOME.lng]);
    // In half zoom levels: the map is drawn, not pictures, so it is as sharp in between.
    const { left, top, right, bottom } = edges(), bb = L.latLngBounds(pts), tl = L.point(left, top), br = L.point(right, bottom);
    const z = Math.max(map.getMinZoom(), Math.min(16, Math.floor(2 * map.getBoundsZoom(bb, false, tl.add(br))) / 2));
    if (!Number.isFinite(z)) return;
    const mid = map.project(bb.getSouthWest(), z).add(map.project(bb.getNorthEast(), z)).divideBy(2).add(br.subtract(tl).divideBy(2));
    map.setView(map.unproject(mid, z), z);
  };
  const firstFit = useRef(false);
  useEffect(() => { if (fitTick) fit(); }, [fitTick]);
  useEffect(() => { if (loaded && !firstFit.current && rows.length) { firstFit.current = true; fit(); } }, [loaded, rows.length]);
  useEffect(() => { if (!q) return; const t = setTimeout(fit, 450); return () => clearTimeout(t); }, [q]);

  /* recentre on the viewer's stay */
  useEffect(() => {
    const h = () => {
      const map = mapRef.current!, z = 16;
      const off = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
      map.setView(map.unproject(map.project([HOME.lat, HOME.lng], z).add(off), z), z);
    };
    addEventListener("pt:home", h);
    const c = () => { const m = mapRef.current!.getCenter(); (window as any).__mapCenter = { lat: m.lat, lng: m.lng }; };
    mapRef.current!.on("moveend", c); c();
    return () => removeEventListener("pt:home", h);
  }, []);

  /* "meet here" pins: name + time, in the person's colour; tap opens it. Expired ones go (checked every minute). */
  const meets = useApp((s) => s.meets);
  const meetMarkers = useRef(new Map<string, L.Marker>());
  const [minute, setMinute] = useState(0);
  useEffect(() => { const i = setInterval(() => setMinute((n) => n + 1), 60_000); return () => clearInterval(i); }, []);
  useEffect(() => {
    const map = mapRef.current!, now = Date.now(), keep = new Set<string>();
    for (const mt of meets) {
      if (mt.until <= now) continue;
      keep.add(mt.id);
      const who = nameOf(mt.id) || "", key = `${mt.lat},${mt.lng},${mt.at},${who}`;
      let mk = meetMarkers.current.get(mt.id);
      if (mk && (mk as any)._k !== key) { mk.remove(); mk = undefined; }
      if (!mk) {
        const time = hhmm(mt.at);
        const icon = L.divIcon({ className: "", html: `<div class="meetpin" style="--pc:${personColor(mt.id)}"><i>📍</i><span></span></div>`, iconSize: [36, 44], iconAnchor: [18, 40] });
        mk = L.marker([mt.lat, mt.lng], { icon, zIndexOffset: 1200, keyboard: true, title: `${who} · ${time}` }).addTo(map);
        const lab = mk.getElement()?.querySelector(".meetpin span"); if (lab) lab.textContent = `${who} · ${time}`; // text, never HTML
        (mk as any)._k = key;
        mk.on("click", (e: L.LeafletMouseEvent) => tapped(e.latlng, () => useApp.setState({ view: "meet", meetSel: mt.id, snap: Math.max(useApp.getState().snap, 1) })));
        meetMarkers.current.set(mt.id, mk);
      }
    }
    for (const [id, mk] of meetMarkers.current) if (!keep.has(id)) { mk.remove(); meetMarkers.current.delete(id); }
  }, [meets, minute, people]);
  useEffect(() => {
    const fly = (e: Event) => { const d = (e as CustomEvent).detail; if (d) { useApp.setState({ snap: 1 }); mapRef.current!.flyTo([d.lat, d.lng], Math.max(mapRef.current!.getZoom(), 16)); } };
    addEventListener("pt:fly", fly); return () => removeEventListener("pt:fly", fly);
  }, []);

  /* a different trip area (settings loaded or changed): new limits, and look at it */
  const trip = useApp((s) => s.trip);
  const tripKey = JSON.stringify([trip.bounds, trip.center]);
  const firstTrip = useRef(tripKey);
  useEffect(() => {
    const map = mapRef.current!;
    pal = null; layerRef.current?.paint(); // the trip's own category colours came with its settings
    map.setMinZoom(minZoomFor(trip)); map.setMaxBounds(trip.bounds);
    if (tripKey !== firstTrip.current) { firstTrip.current = tripKey; if (!useApp.getState().places.size) map.setView([trip.center.lat, trip.center.lng], startZoom(trip)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripKey]);

  /* my location: blue dot with an accuracy ring; centred (above the drawer) when asked */
  const pos = useLoc((s) => s.pos), follow = useLoc((s) => s.follow);
  const meDot = useRef<{ dot: L.Marker; ring: L.Circle } | null>(null);
  useEffect(() => {
    // Whoever moves the map (a finger, or a place that is opened) ends the following. Our own moves don't say "movestart".
    mapRef.current!.on("movestart", () => useLoc.setState({ centred: false }));
    resumeLocating();
  }, []);
  useEffect(() => {
    const map = mapRef.current!;
    if (!pos) { if (meDot.current) { meDot.current.dot.remove(); meDot.current.ring.remove(); meDot.current = null; } return; }
    const ll = L.latLng(pos.lat, pos.lng);
    if (!meDot.current) {
      const icon = L.divIcon({ className: "", html: '<div class="medot" id="meDot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
      meDot.current = {
        ring: L.circle(ll, { radius: pos.acc, interactive: false, className: "mering", weight: 1 }).addTo(map),
        dot: L.marker(ll, { icon, zIndexOffset: 1100, interactive: false, keyboard: false }).addTo(map),
      };
    } else { meDot.current.dot.setLatLng(ll); meDot.current.ring.setLatLng(ll).setRadius(pos.acc); }
  }, [pos]);
  const centreOnMe = useRef(() => {
    const { pos: p, centred } = useLoc.getState(), map = mapRef.current!;
    if (!p || !centred) return;
    // While the map zooms, Leaflet forgets any other move: after it, then.
    if ((map as any)._animatingZoom) { map.once("zoomend", centreOnMe); return; }
    const z = Math.max(map.getZoom(), 16), off = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
    map.setView(map.unproject(map.project([p.lat, p.lng], z).add(off), z), z, { zoom: { noMoveStart: true }, pan: { noMoveStart: true } } as L.ZoomPanOptions);
  }).current;
  useEffect(() => { if (follow) centreOnMe(); }, [follow]);

  return (
    <>
      <div id="map" ref={el} aria-label={trip.city ? t("Map of {city}", { city: tripCity() }) : t("Map")} />
      {noMap && <p className="nomap" role="status">{t("The map can’t be shown here. The list and the pins still work.")}</p>}
      <MapFoot />
    </>
  );
}
