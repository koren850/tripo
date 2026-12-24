// The map (Leaflet): place pins drawn on a canvas, stays as houses, the "where am I" dot, and the limits and start view
// from the trip settings. The drawn map under them (streets, names) is base.ts: it is big, so it loads after the list is
// on screen, and everything here works without it. Which places get a full pin where many lie close together: declutter.ts.
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { fxCount, useApp } from "../data/store";
import { useVisible } from "../lib/visible";
import {
  CATS,
  HOME,
  catOf,
  catSvg,
  col,
  hasPos,
  hasStart,
  isStay,
  personColor,
  stayLabel,
  type Place,
} from "../lib/places";
import { field, lang, locale, t, useLangKey } from "../i18n";
import { edges, isWide, sheetVisible, still } from "../lib/layout";
import { nameOf, namesOf, useMyId, useRoster } from "../lib/roster";
import { hhmm } from "../lib/meets";
import { letGo, resumeLocating, useLoc } from "../lib/locate";
import { TRIP, tripCity, type TripCfg } from "../lib/trip";
import { OFFLINE } from "../../../lib/geo.js";
import { arrange, hit, importance, type Mark, type Taken } from "./declutter";
import { firstLook } from "./firstlook";
import type { Look, addBaseMap } from "./base";
import MapFoot, { useSavedMap } from "./OfflineMap";

/* All pins except the selected one are drawn on ONE canvas: pinch-zoom moves a single element instead of ~180 DOM markers.
   Each pin look is an SVG rasterised once to an offscreen canvas ("sprite"). */
type Pin = { id: string; p: Place; ll: L.LatLng };
/** What always shows and keeps its place free of pins: stays, the open place, "meet here" pins. dy: from the spot to the
 *  middle of the round thing drawn there. label: the width of the name beside it, whose top is labelY from the spot. */
type Fixed = { ll: L.LatLng; r: number; dy: number; label?: number; labelY?: number };
const SMALL = 22;
const BIG = 30;
/** How wide a short name in 12 px is, at most what map.css allows it: near enough to keep pins off it. */
const labelWidth = (s: string) => Math.min(160, 16 + 7 * s.length);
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
  const s = sm ? 22 : 30;
  const bw = sm ? 1.5 : 2;
  const is = sm ? 11 : 15;
  const D = Math.ceil(s * 1.5) + 12;
  const c = D / 2;
  const r = Math.min(3, Math.ceil(devicePixelRatio || 1));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${D * r}" height="${D * r}" viewBox="0 0 ${D} ${D}"><defs><filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000" flood-opacity=".35"/></filter></defs>` +
    `<g transform="translate(${c - s / 2} ${c - s / 2}) rotate(-45 ${s / 2} ${s / 2})">${must ? `<path d="${pinPath(-2, s + 4, 6)}" fill="${gold}" filter="url(#f)"/>` : `<path d="${pinPath(0, s, 4)}" fill="#fff" filter="url(#f)"/>`}<path d="${pinPath(bw, s - 2 * bw, Math.max(4 - bw, 1))}" fill="${color}"/></g>` +
    `<svg x="${c - is / 2}" y="${c - is / 2}" width="${is}" height="${is}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CATS[catOf(cat)].i}</svg></svg>`;
  const img = new Image();
  const created: Sprite = { img, D, s, ok: false };
  img.onload = () => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = D * r;
    cv.getContext("2d")!.drawImage(img, 0, 0);
    created.img = cv;
    created.ok = true;
    onReady();
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  sprites.set(k, created);
  return created;
}

const DONE_GREY = "#6b7280";
function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, ring: string) {
  const disc = (radius: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 7);
    ctx.fill();
  };
  disc(r + 0.7, "rgba(0,0,0,.4)");
  disc(r, ring);
  disc(r - 1.4, color);
}
let pal: { gold: string; cols: Record<string, string> } | null = null;
function palette() {
  if (pal) return pal;
  const cs = getComputedStyle(document.documentElement);
  const cols: Record<string, string> = {};
  for (const c of Object.keys(CATS)) {
    const v = col(c);
    cols[c] = v.startsWith("var(") ? cs.getPropertyValue(v.slice(4, -1)).trim() || "#0d0d0d" : v;
  }
  return (pal = { gold: cs.getPropertyValue("--gold").trim(), cols });
}

/** How far out you can zoom: a city trip stays at city level; with no trip area yet, the whole world. */
const isWorld = (t: TripCfg) => t.bounds[1][0] - t.bounds[0][0] > 20;
/** Where the map starts before the places are there (firstlook.ts then says where to look): the middle of the trip's area,
 *  the whole world without one. */
const startZoom = (t: TripCfg) => (isWorld(t) ? 2 : Math.max(minZoomFor(t), Math.min(15, fitZoom(t) + 2)));
/** The zoom at which the whole trip area fits on the free part of this screen (a road trip spans far more than a city). */
const fitZoom = (t: TripCfg) => {
  const [[s, w], [n, e]] = t.bounds;
  const my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const { left, top, right, bottom } = edges();
  const W = Math.max(80, innerWidth - left - right);
  const H = Math.max(80, innerHeight - top - bottom);
  const zx = Math.log2((W * 360) / (256 * (e - w)));
  const zy = Math.log2((H * 2 * Math.PI) / (256 * (my(n) - my(s))));
  return Math.max(2, Math.floor(Math.min(zx, zy)));
};
/** Far enough out to see the whole trip area, also with no connection, when a saved map has nothing to draw that far out
 *  (SAVED_FROM): the pins are what one wants to see then. */
const minZoomFor = (t: TripCfg) => (isWorld(t) ? 2 : Math.min(13, fitZoom(t)));
/** From this zoom on a saved map is drawn (map zoom z draws tiles of z - 1). */
const SAVED_FROM = OFFLINE.minZoom + 1;
/** A tap on a house or a pin of its own: opens it, except while a point is being chosen, which is then that spot. */
const press = (m: L.Marker, open: () => void) => {
  const { picking } = useApp.getState();
  if (picking) picking(m.getLatLng());
  else open();
};
/** A marker that opens something: by a tap (`next`, if that does more than open it), and by Enter or the space bar once the
 *  Tab key is on it. (Leaflet itself makes it a stop for the Tab key, but no button.) */
function opens(m: L.Marker, open: () => void, next = open) {
  m.on("click", () => press(m, next));
  m.getElement()?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (!e.repeat) press(m, open);
  });
}
/** Things nearer than this to each other, in pixels, count as lying on one spot: a tap can't tell them apart. */
const ONE_SPOT = 14;
/** The next one after `id` of these, round and round. */
const after = (ids: string[], id: string) => [...ids].sort().find((x) => x > id) ?? [...ids].sort()[0];
let next: (() => void) | null = null;
/** Move the map: at once for people who asked their phone for less motion. */
function go(map: L.Map, to: L.LatLngExpression, z: number) {
  if (!(map as any)._animatingZoom) {
    map.setView(to, z, still() ? { animate: false } : undefined);
    return;
  }
  // While the map zooms, Leaflet forgets any other move: after it, then, and only the last one that was asked for.
  const mine = (next = () => go(map, to, z));
  map.once("zoomend", () => {
    if (next === mine) {
      next = null;
      mine();
    }
  });
}

/** Leaflet keeps the trip's area against the edges of the whole map, half of which is under the drawer: places in the south
 *  of a small area could then never be seen. Here the wall is around the free part of the screen. */
function wallAroundFreePart(map: L.Map) {
  const m = map as any;
  const whole = m._getBoundsOffset;
  m._getBoundsOffset = (view: L.Bounds, area: L.LatLngBounds, zoom?: number) => {
    const { left, top, right, bottom } = edges();
    return whole.call(m, L.bounds(view.min!.add([left, top]), view.max!.subtract([right, bottom])), area, zoom);
  };
  // while a finger drags, Leaflet uses limits it worked out at the start
  map.on("dragstart", () => {
    const drag = m.dragging;
    const { left, top, right, bottom } = edges();
    const size = map.getSize();
    if (!drag._offsetLimit) return;
    const area = map.options.maxBounds as L.LatLngBounds;
    const nw = map.latLngToContainerPoint(area.getNorthWest());
    const se = map.latLngToContainerPoint(area.getSouthEast());
    drag._offsetLimit = L.bounds([left - nw.x, top - nw.y], [size.x - right - se.x, size.y - bottom - se.y]);
  });
}

const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : darkQuery.matches;
};
const canDraw = () => {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
};
/** Once the page has nothing more urgent to do. */
const whenIdle = (go: () => void) => {
  "requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 300);
};

/** The map with its pins: Leaflet for touches and pins, the drawn map (base.ts) below it. */
export default function MapView() {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pins = useRef<Pin[]>([]); // the most important first
  const fixed = useRef<Fixed[]>([]);
  const meetFixed = useRef<Fixed[]>([]);
  const layerRef = useRef<any>(null);
  const selMarker = useRef<L.Marker | null>(null);
  const stays = useRef(new Map<string, L.Marker>());
  const sharing = useRef((_id: string): string[] => []); // the other stays on the same spot
  const [noMap, setNoMap] = useState(false);
  const [tooFar, setTooFar] = useState(false);
  const { rows } = useVisible();
  const places = useApp((s) => s.places);
  const marks = useApp((s) => s.marks);
  const sel = useApp((s) => s.sel);
  const view = useApp((s) => s.view);
  const picking = useApp((s) => !!s.picking);
  const fitTick = useApp((s) => s.fitTick);
  const q = useApp((s) => s.q);
  const loaded = useApp((s) => s.loaded);
  const me = useMyId();
  const people = useRoster();
  const homeId = useApp((s) => s.homeId);
  const langKey = useLangKey();
  const cats = useApp((s) => s.trip);

  /* create the map once */
  useEffect(() => {
    const tr = useApp.getState().trip;
    const map = L.map(el.current!, {
      zoomControl: false,
      attributionControl: false,
      minZoom: minZoomFor(tr),
      maxZoom: 19,
      // A pinch stops exactly where the fingers leave it: snapping to a whole zoom level afterwards zooms around the
      // screen centre, so the spot you pinched slid away ("jumps"). Buttons, double-tap and the wheel still step by 1.
      zoomSnap: 0,
      zoomDelta: 1,
      wheelPxPerZoomLevel: 120,
      // The edge of the trip's area is a firm wall: a softer one let the map be dragged past it, then sprang back.
      maxBounds: tr.bounds,
      maxBoundsViscosity: 1,
      inertia: !still(),
    });
    wallAroundFreePart(map);
    map.setView([HOME.lat, HOME.lng], startZoom(tr));
    mapRef.current = map;
    // The drawn map, once the list had its turn. Without it (no WebGL, or its file didn't load) pins and list still work.
    let base: ReturnType<typeof addBaseMap> | null = null;
    let gone = false;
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
        if (tries < 3)
          addEventListener(
            "online",
            () => {
              if (!gone) loadBase(tries + 1);
            },
            { once: true },
          );
      }
    };
    // Not before the places are there: on a phone's first visit both come over the same slow connection, and the map is the
    // larger one by far. (error: no places can be had now, so there is nothing to wait for.)
    const ready = (s = useApp.getState()) => s.loaded || !!s.error;
    const begin = () =>
      whenIdle(() => {
        if (!gone) loadBase();
      });
    const unsubReady = ready()
      ? null
      : useApp.subscribe((s) => {
          if (ready(s)) {
            unsubReady!();
            begin();
          }
        });
    if (!unsubReady) begin();
    // The owner switched the map style, or this person the language: drawn anew at once.
    const unsubLook = useApp.subscribe((s, o) => {
      if (s.trip !== o.trip || s.lang !== o.lang) base?.setLook(look());
    });
    // Further out than the saved map goes, with no connection: say why there are only pins.
    const checkFar = () => setTooFar(!navigator.onLine && !!useSavedMap.getState().saved && map.getZoom() < SAVED_FROM);
    addEventListener("online", checkFar);
    addEventListener("offline", checkFar);
    map.on("zoomend", checkFar);
    const unsubSaved = useSavedMap.subscribe((s, o) => {
      if (!s.saved !== !o.saved) checkFar();
    });

    map.createPane("pins").style.zIndex = "590";
    // Pins and dots, worked out again only when the zoom or the places change: moving the map just draws them elsewhere.
    // All of it in the pixels of the whole world at this zoom.
    let made: { z: number; pins: Pin[]; fixed: Fixed[]; meets: Fixed[]; marks: Mark[] } | null = null;
    const drawn = () => {
      const z = map.getZoom();
      if (
        made?.z === z &&
        made.pins === pins.current &&
        made.fixed === fixed.current &&
        made.meets === meetFixed.current
      )
        return made.marks;
      const spots = pins.current.map((it) => {
        const { x, y } = map.project(it.ll, z);
        return { x, y, size: z < 15 || it.p.done ? SMALL : BIG };
      });
      const taken = [...fixed.current, ...meetFixed.current].flatMap((f): Taken[] => {
        const { x, y } = map.project(f.ll, z);
        const top = y + (f.labelY || 0);
        return [
          { x, y: y + f.dy, r: f.r },
          ...(f.label ? [{ x0: x - f.label / 2, x1: x + f.label / 2, y0: top, y1: top + 19 }] : []),
        ];
      });
      made = { z, pins: pins.current, fixed: fixed.current, meets: meetFixed.current, marks: arrange(spots, taken) };
      return made.marks;
    };
    const PinLayer = (L.Canvas as any).extend({
      options: { pane: "pins", padding: 0.15 },
      onAdd(this: any) {
        (L.Canvas.prototype as any).onAdd.call(this);
        this._container.style.pointerEvents = "none";
      },
      _update(this: any) {
        if (this._map._animatingZoom && this._bounds) return;
        (L.Renderer.prototype as any)._update.call(this);
        const b = this._bounds;
        const z = b.getSize();
        const r = Math.min(2, devicePixelRatio || 1);
        const c = this._container;
        L.DomUtil.setPosition(c, b.min);
        // Reallocating the canvas is expensive (≈20 MB at 3x): only when its size really changes. 2x is sharp enough for pins.
        const w = Math.round(r * z.x);
        const h = Math.round(r * z.y);
        if (c.width !== w || c.height !== h) {
          c.width = w;
          c.height = h;
          c.style.width = z.x + "px";
          c.style.height = z.y + "px";
        }
        this._r = r;
        this.paint();
      },
      paint(this: any) {
        const b = this._bounds;
        const ctx = this._ctx;
        if (!b || !ctx || !this._map) return;
        const r = this._r || 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this._container.width, this._container.height);
        ctx.setTransform(r, 0, 0, r, -b.min.x * r, -b.min.y * r);
        const { gold, cols } = palette();
        const sm = map.getZoom() < 15;
        const o = map.getPixelOrigin();
        const all = drawn();
        // Dots first, pins over them, and in both the more important on top.
        for (const dots of [true, false])
          for (let i = all.length - 1; i >= 0; i--) {
            const m = all[i];
            const { p } = pins.current[i];
            const x = m.x - o.x;
            const y = m.y - o.y;
            if (m.dot !== dots || x < b.min.x - 30 || x > b.max.x + 30 || y < b.min.y - 30 || y > b.max.y + 30)
              continue;
            // Done: still there, but small and grey, so what's left to do stands out.
            const c = catOf(p.cat);
            const done = !!p.done;
            const must = !!p.must && !done;
            const color = done ? DONE_GREY : cols[c];
            ctx.globalAlpha = done ? 0.8 : 1;
            if (dots) {
              drawDot(ctx, x, y, m.r, color, must ? gold : "#fff");
              continue;
            }
            const sp = sprite(c, sm || done, must, color, gold, () => this.paintSoon());
            if (sp.ok) ctx.drawImage(sp.img, Math.round(x - sp.D / 2), Math.round(y - sp.D / 2), sp.D, sp.D);
          }
        ctx.globalAlpha = 1;
      },
      // After a jump of more than a screen L.Canvas "redraws its paths" here; it has none, so it only wiped the pins.
      _updatePaths(this: any) {
        this._postponeUpdatePaths = false;
        this.paint();
      },
      // Many sprites finish loading at start-up: one repaint per frame, not one per sprite.
      paintSoon(this: any) {
        if (this._raf) return;
        this._raf = requestAnimationFrame(() => {
          this._raf = 0;
          this.paint();
        });
      },
    });
    const layer = new PinLayer().addTo(map);
    layerRef.current = layer;
    // Pin colours come from CSS variables: read them once, and again when the phone switches light/dark.
    const onTheme = () => {
      pal = null;
      layer.paint();
      base?.setLook(look());
    };
    darkQuery.addEventListener("change", onTheme);
    const forced = new MutationObserver(onTheme); // <html data-theme="dark">
    forced.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    /** The place drawn where a finger or the mouse is. */
    const hitPin = (cp: L.Point): Pin | undefined => {
      const at = map.containerPointToLayerPoint(cp).add(map.getPixelOrigin());
      return pins.current[hit(drawn(), at.x, at.y)];
    };
    (window as any).__map = map; // for the tests, and for choosing a point on the map
    /** For the tests: the middle of every pin and dot on the screen. */
    (window as any).__pinPts = () => {
      const R = map.getContainer().getBoundingClientRect();
      const o = map.getPixelOrigin();
      return drawn().map((m, i) => {
        const q = map.layerPointToContainerPoint(L.point(m.x - o.x, m.y - o.y));
        return { id: pins.current[i].id, x: R.left + q.x, y: R.top + q.y, dot: m.dot };
      });
    };
    // With a mouse: the name of the place under it.
    const tip = L.tooltip({ direction: "top", className: "pintip", opacity: 1, offset: [0, -4] });
    let over: string | null = null;
    let tipRaf = 0;
    const showTip = (it?: Pin) => {
      if ((it?.id ?? null) === over) return;
      over = it?.id ?? null;
      map.getContainer().classList.toggle("overpin", !!it);
      if (!it) {
        tip.remove();
        return;
      }
      const m = drawn()[pins.current.indexOf(it)];
      const name = document.createElement("span");
      const o = map.getPixelOrigin();
      name.textContent = field(it.p, "name"); // text, never HTML
      tip
        .setContent(name)
        .setLatLng(map.layerPointToLatLng(L.point(m.x - o.x, m.y - m.r - o.y)))
        .addTo(map);
    };
    const onMouse = (e: MouseEvent) => {
      cancelAnimationFrame(tipRaf);
      const free =
        e.type === "mousemove" &&
        !e.buttons &&
        !useApp.getState().picking &&
        !(e.target as Element).closest(".leaflet-marker-icon");
      tipRaf = requestAnimationFrame(() => {
        if (!gone) showTip(free ? hitPin(map.mouseEventToContainerPoint(e)) : undefined);
      });
    };
    if (matchMedia("(hover: hover) and (pointer: fine)").matches)
      for (const e of ["mousemove", "mouseleave"] as const) el.current!.addEventListener(e, onMouse);
    map.on("zoomstart movestart", () => showTip());
    map.on("click", (e: L.LeafletMouseEvent) => {
      const st = useApp.getState();
      if (st.picking) {
        st.picking(e.latlng);
        return;
      }
      const h = hitPin(e.containerPoint);
      if (h) return st.openDetail(h.id);
      if (st.snap > 0 && !isWide()) st.setSnap(0);
    });
    // The screen changed size (rotation, keyboard, the browser's bars): keep what's on screen where it is (the default
    // keeps the centre, which moved the map by half the change), once per frame.
    let resizeRaf = 0;
    const onResize = () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        map.invalidateSize({ pan: false });
        map.setMinZoom(minZoomFor(TRIP));
      });
    };
    addEventListener("resize", onResize);
    return () => {
      gone = true;
      unsubReady?.();
      unsubLook();
      unsubSaved();
      base?.stop();
      forced.disconnect();
      darkQuery.removeEventListener("change", onTheme);
      removeEventListener("online", checkFar);
      removeEventListener("offline", checkFar);
      removeEventListener("resize", onResize);
      map.remove();
    };
  }, []);

  /* pins */
  useEffect(() => {
    const map = mapRef.current!;
    // (the same order on every phone, whatever the list is sorted by)
    pins.current = rows
      .filter(([id, p]) => hasPos(p) && id !== sel)
      .map(([id, p]) => ({ id, p, w: importance(p, marks.get(id)?.length) }))
      .sort((a, b) => b.w - a.w || (a.id < b.id ? -1 : 1))
      .map(({ id, p }) => ({ id, p, ll: L.latLng(p.lat as number, p.lng as number) }));
    const keep: Fixed[] = [];

    // selected place: a DOM marker on top
    selMarker.current?.remove();
    selMarker.current = null;
    const p = sel ? places.get(sel) : null;
    if (hasPos(p) && !isStay(p)) {
      const cls = ["pin", p.must ? "must" : "", p.done ? "done" : "", "sel"].join(" ");
      const icon = L.divIcon({
        className: "",
        html: `<div class="${cls}" style="--c:${col(p.cat)}">${catSvg(p.cat)}</div><b class="pinmore" hidden></b>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30],
      });
      // (Not a stop for the Tab key: its page is open. Over the stays, which may be at the same address.)
      const m = (selMarker.current = L.marker([p.lat, p.lng], {
        icon,
        zIndexOffset: 1050,
        title: field(p, "name"),
        keyboard: false,
      }).addTo(map));
      keep.push({ ll: m.getLatLng(), r: 19, dy: -15 });
      // Several places in one building: zooming in can't part them, so the pin says how many more and a tap opens the next.
      const others = () => {
        const at = map.project(m.getLatLng());
        return pins.current.filter((it) => map.project(it.ll).distanceTo(at) < ONE_SPOT).map((it) => it.id);
      };
      const count = () => {
        const n = others().length;
        const b = m.getElement()?.querySelector<HTMLElement>(".pinmore");
        if (b) {
          b.hidden = !n;
          b.textContent = `+${n}`;
        }
      };
      count();
      map.on("zoomend", count);
      m.on("remove", () => map.off("zoomend", count));
      m.on("click", () =>
        press(m, () => {
          const next = after(others(), sel!);
          if (next) useApp.getState().openDetail(next);
        }),
      );
    }

    // Stays: the viewer's own stay is the big house; other people's stays are smaller, labelled with who sleeps there.
    const seen = new Set<string>();
    for (const [id, sp] of places) {
      if (!isStay(sp) || !hasPos(sp)) continue;
      seen.add(id);
      const mine = id === homeId;
      const label = stayLabel(sp, me);
      const who = namesOf(sp.guests).join(" & ") || field(sp, "short") || t("Stay");
      const key = `${mine}|${label}|${who}`;
      let m = stays.current.get(id);
      if (m && (m as any)._k !== key) {
        m.remove();
        m = undefined;
      }
      if (!m) {
        const more = '<b class="pinmore" hidden></b>';
        const icon = mine
          ? L.divIcon({
              className: "",
              html: `<div class="home mine">${catSvg("stay")}</div>${more}`,
              iconSize: [42, 42],
              iconAnchor: [21, 21],
            })
          : L.divIcon({
              className: "",
              html: `<div class="home fam">${catSvg("stay")}<span class="stayl"></span></div>${more}`,
              iconSize: [36, 36],
              iconAnchor: [18, 18],
            });
        m = L.marker([sp.lat, sp.lng], { icon, keyboard: true, title: label }).addTo(map);
        (m as any)._k = key;
        const { openDetail } = useApp.getState();
        opens(
          m,
          () => openDetail(id),
          () => {
            const more = useApp.getState().sel === id ? sharing.current(id) : [];
            openDetail(more.length ? after(more, id) : id);
          },
        );
        stays.current.set(id, m);
        const el = m.getElement();
        const lab = el?.querySelector(".stayl");
        if (lab) lab.textContent = who;
        el?.setAttribute("aria-label", label); // a screen reader would read only the names under the house
      } else m.setLatLng([sp.lat, sp.lng]);
      m.getElement()?.firstElementChild?.classList.toggle("on", id === sel);
      keep.push(
        mine
          ? { ll: m.getLatLng(), r: 24, dy: 0 }
          : { ll: m.getLatLng(), r: 19, dy: 0, label: labelWidth(who), labelY: 22 },
      );
    }
    for (const [id, m] of stays.current)
      if (!seen.has(id)) {
        m.remove();
        stays.current.delete(id);
      }
    // Stays at one address (two families, two flats): the open one lies on top, else the viewer's own; it says how many
    // more there are, and a tap on the open one opens the next.
    const rank = (id: string) => (id === sel ? 0 : id === homeId ? 1 : 2);
    const order = [...stays.current.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
    sharing.current = (id) => {
      const at = map.project(stays.current.get(id)!.getLatLng());
      return order.filter((x) => x !== id && map.project(stays.current.get(x)!.getLatLng()).distanceTo(at) < ONE_SPOT);
    };
    const stack = () => {
      const under = new Set<string>();
      for (const id of order) {
        const m = stays.current.get(id)!;
        const el = m.getElement();
        const more = el?.querySelector<HTMLElement>(".pinmore");
        const lower = under.has(id) ? [] : sharing.current(id).filter((x) => !under.has(x));
        for (const x of lower) under.add(x);
        el?.firstElementChild?.classList.toggle("under", under.has(id));
        if (more) {
          more.hidden = !lower.length;
          more.textContent = `+${lower.length}`;
        }
        m.setZIndexOffset(under.has(id) ? 900 : id === sel ? 1040 : id === homeId ? 1000 : 950);
      }
    };
    stack();
    map.on("zoomend", stack);
    fixed.current = keep;
    layerRef.current?.paint();
    return () => {
      map.off("zoomend", stack);
    };
  }, [rows, sel, places, marks, me, people, homeId, langKey, cats]); // (cats: new category icons or colours repaint the pins)

  /* centre the selected place above the drawer */
  useEffect(() => {
    if (view !== "detail" || !sel) return;
    const p = useApp.getState().places.get(sel);
    if (!hasPos(p)) return;
    const map = mapRef.current!;
    letGo();
    requestAnimationFrame(() => {
      const off = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
      const z = Math.max(map.getZoom(), 16);
      go(map, map.unproject(map.project([p.lat as number, p.lng as number], z).add(off), z), z);
    });
  }, [sel, view]);

  /* the first look at the places, and again when no filter or search is left; fit the visible ones after a filter change or
     a search pause */
  const look = () => {
    const map = mapRef.current!;
    const { left, top, right, bottom } = edges();
    const size = map.getSize();
    const stay = homeId ? places.get(homeId) : null;
    const to = firstLook(rows.map(([, p]) => p).filter(hasPos), hasPos(stay) ? stay : null, {
      w: Math.max(80, size.x - left - right),
      h: Math.max(80, size.y - top - bottom),
      min: minZoomFor(TRIP),
      max: 15,
    }); // 15: with the streets around it
    if (to)
      go(
        map,
        map.unproject(map.project([to.lat, to.lng], to.zoom).add([(right - left) / 2, (bottom - top) / 2]), to.zoom),
        to.zoom,
      );
  };
  const fit = () => {
    const { cat, sub, fx, q } = useApp.getState();
    if (cat === "all" && !sub && !q && !fxCount(fx)) return look();
    const map = mapRef.current!;
    const pts = rows.filter(([, p]) => hasPos(p)).map(([, p]) => [p.lat, p.lng] as [number, number]);
    if (!pts.length) return;
    if (hasStart()) pts.push([HOME.lat, HOME.lng]);
    // In half zoom levels: the map is drawn, not pictures, so it is as sharp in between.
    const { left, top, right, bottom } = edges();
    const bb = L.latLngBounds(pts);
    const tl = L.point(left, top);
    const br = L.point(right, bottom);
    const z = Math.max(map.getMinZoom(), Math.min(16, Math.floor(2 * map.getBoundsZoom(bb, false, tl.add(br))) / 2));
    if (!Number.isFinite(z)) return;
    const mid = map
      .project(bb.getSouthWest(), z)
      .add(map.project(bb.getNorthEast(), z))
      .divideBy(2)
      .add(br.subtract(tl).divideBy(2));
    go(map, map.unproject(mid, z), z);
  };
  const firstFit = useRef(false);
  const moved = useRef(false); // moved: by the person; from then on only what they do moves the map
  useEffect(() => {
    const map = mapRef.current!;
    const box = map.getContainer();
    const byHand = () => {
      letGo();
      moved.current ||= !isWorld(TRIP);
    }; // (the whole world is no place to stay at)
    map.on("dragstart", byHand);
    for (const e of ["wheel", "touchmove", "dblclick", "keydown"]) box.addEventListener(e, byHand, { passive: true });
    return () => {
      for (const e of ["wheel", "touchmove", "dblclick", "keydown"]) box.removeEventListener(e, byHand);
    };
  }, []);
  useEffect(() => {
    if (fitTick) fit();
  }, [fitTick]);
  useEffect(() => {
    if (!loaded || firstFit.current || !(rows.some(([, p]) => hasPos(p)) || (homeId && hasPos(places.get(homeId)))))
      return;
    firstFit.current = true;
    if (!moved.current && !useApp.getState().picking) fit(); // (nor away from under a pin that is being dropped)
  }, [loaded, rows, homeId, places]);
  // (not when a place was opened, or a point is being chosen, in the meantime)
  useEffect(() => {
    if (!q) return;
    const t = setTimeout(() => {
      const s = useApp.getState();
      if (s.view === "list" && !s.picking) fit();
    }, 450);
    return () => clearTimeout(t);
  }, [q]);

  /* recentre on the viewer's stay */
  useEffect(() => {
    const h = () => {
      if (!hasStart()) {
        useApp.setState((s) => ({ fitTick: s.fitTick + 1 }));
        return;
      } // no stay, no area: to the places
      const map = mapRef.current!;
      const z = 16;
      const off = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
      go(map, map.unproject(map.project([HOME.lat, HOME.lng], z).add(off), z), z);
    };
    addEventListener("pt:home", h);
    const c = () => {
      const m = mapRef.current!.getCenter();
      (window as any).__mapCenter = { lat: m.lat, lng: m.lng };
    };
    mapRef.current!.on("moveend", c);
    c();
    return () => removeEventListener("pt:home", h);
  }, []);

  /* "meet here" pins: name + time, in the person's colour; tap opens it. Expired ones go (checked every minute). */
  const meets = useApp((s) => s.meets);
  const meetMarkers = useRef(new Map<string, L.Marker>());
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setMinute((n) => n + 1), 60_000);
    return () => clearInterval(i);
  }, []);
  useEffect(() => {
    const map = mapRef.current!;
    const now = Date.now();
    const keep = new Set<string>();
    for (const mt of meets) {
      if (mt.until <= now) continue;
      keep.add(mt.id);
      const who = nameOf(mt.id) || "";
      const key = [mt.lat, mt.lng, mt.at, who, langKey, TRIP.tz].join();
      let mk = meetMarkers.current.get(mt.id);
      if (mk && (mk as any)._k !== key) {
        mk.remove();
        mk = undefined;
      }
      if (!mk) {
        const time = hhmm(mt.at);
        const icon = L.divIcon({
          className: "",
          html: `<div class="meetpin" style="--pc:${personColor(mt.id)}"><i>📍</i><span></span></div>`,
          iconSize: [36, 44],
          iconAnchor: [18, 40],
        });
        mk = L.marker([mt.lat, mt.lng], { icon, zIndexOffset: 1200, keyboard: true, title: `${who} · ${time}` }).addTo(
          map,
        );
        const lab = mk.getElement()?.querySelector(".meetpin span");
        if (lab) lab.textContent = `${who} · ${time}`; // text, never HTML
        mk.getElement()?.setAttribute("aria-label", t("Meet here") + `: ${who} · ${time}`);
        (mk as any)._k = key;
        opens(mk, () => useApp.getState().openMeet(mt.id, 1));
        meetMarkers.current.set(mt.id, mk);
      }
    }
    for (const [id, mk] of meetMarkers.current)
      if (!keep.has(id)) {
        mk.remove();
        meetMarkers.current.delete(id);
      }
    if (meetFixed.current.length || meetMarkers.current.size) {
      meetFixed.current = [...meetMarkers.current.values()].map((mk) => ({
        ll: mk.getLatLng(),
        r: 17,
        dy: -22,
        label: labelWidth(String(mk.options.title)),
        labelY: -60,
      }));
      layerRef.current?.paint();
    }
  }, [meets, minute, people, langKey, cats]); // (cats: the settings, which hold the time zone)
  useEffect(() => {
    const fly = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d) {
        useApp.setState({ snap: 1 });
        const map = mapRef.current!;
        const z = Math.max(map.getZoom(), 16);
        if (still()) go(map, d, z);
        else map.flyTo(d, z);
      }
    };
    addEventListener("pt:fly", fly);
    return () => removeEventListener("pt:fly", fly);
  }, []);

  /* a different trip area (settings loaded or changed): new limits, and look at it */
  const trip = useApp((s) => s.trip);
  const tripKey = JSON.stringify([trip.bounds, trip.center]);
  const firstTrip = useRef(tripKey);
  useEffect(() => {
    pal = null;
    layerRef.current?.paint();
  }, [trip]); // its categories may have other colours, or be new
  useEffect(() => {
    const map = mapRef.current!;
    map.setMinZoom(minZoomFor(trip));
    map.setMaxBounds(trip.bounds);
    if (tripKey !== firstTrip.current) {
      firstTrip.current = tripKey;
      if (![...useApp.getState().places.values()].some(hasPos) && !moved.current)
        map.setView([trip.center.lat, trip.center.lng], startZoom(trip));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripKey]);

  /* my location: blue dot with an accuracy ring; centred (above the drawer) when asked */
  const pos = useLoc((s) => s.pos);
  const follow = useLoc((s) => s.follow);
  const meDot = useRef<{ dot: L.Marker; ring: L.Circle } | null>(null);
  useEffect(() => {
    // Whoever moves the map (a finger, or a place that is opened) ends the following. Our own moves don't say "movestart".
    mapRef.current!.on("movestart", () => useLoc.setState({ centred: false }));
    resumeLocating();
  }, []);
  useEffect(() => {
    const map = mapRef.current!;
    if (!pos) {
      if (meDot.current) {
        meDot.current.dot.remove();
        meDot.current.ring.remove();
        meDot.current = null;
      }
      return;
    }
    const ll = L.latLng(pos.lat, pos.lng);
    if (!meDot.current) {
      const icon = L.divIcon({
        className: "",
        html: '<div class="medot" id="meDot"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      meDot.current = {
        ring: L.circle(ll, { radius: pos.acc, interactive: false, className: "mering", weight: 1 }).addTo(map),
        dot: L.marker(ll, { icon, zIndexOffset: 1100, interactive: false, keyboard: false }).addTo(map),
      };
    } else {
      meDot.current.dot.setLatLng(ll);
      meDot.current.ring.setLatLng(ll).setRadius(pos.acc);
    }
    meDot.current.dot.getElement()?.firstElementChild?.classList.toggle("old", !!pos.old);
  }, [pos]);
  const centreOnMe = useRef(() => {
    const { pos: p, centred } = useLoc.getState();
    const map = mapRef.current!;
    if (!p || !centred) return;
    // While the map zooms, Leaflet forgets any other move: after it, then.
    if ((map as any)._animatingZoom) {
      map.once("zoomend", centreOnMe);
      return;
    }
    // Only roughly known: so far out that the circle it may be in is on the screen.
    const close = Math.min(16, Math.log2((156_543 * Math.cos((p.lat * Math.PI) / 180) * 140) / Math.max(1, p.acc)));
    const z = Math.max(map.getZoom(), close);
    const off = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
    map.setView(map.unproject(map.project([p.lat, p.lng], z).add(off), z), z, {
      ...(still() && { animate: false }),
      zoom: { noMoveStart: true },
      pan: { noMoveStart: true },
    } as L.ZoomPanOptions);
  }).current;
  useEffect(() => {
    if (follow) centreOnMe();
  }, [follow]);

  const byKey = t(
    "The arrow keys move the map, plus and minus zoom. Enter puts the pin in the middle, Escape cancels.",
  );
  return (
    <>
      <div
        id="map"
        ref={el}
        role="region"
        aria-label={trip.city ? t("Map of {city}", { city: tripCity() }) : t("Map")}
        aria-describedby="mapHow"
      />
      <p id="mapHow" hidden>
        {picking
          ? byKey
          : t(
              "The arrow keys move the map, plus and minus zoom. Stays and meeting points are buttons on the map; every other place is in the list.",
            )}
      </p>
      {picking && (
        <>
          <div id="aim" className="aim" aria-hidden="true" />
          <div className="pick-hint bykey" aria-hidden="true">
            {byKey}
          </div>
        </>
      )}
      {tooFar && !noMap && (
        <p className="nomap" role="status">
          {t("Zoom in to see the saved map.")}
        </p>
      )}
      {noMap && (
        <p className="nomap" role="status">
          {t("The map can’t be shown here. The list and the pins still work.")}
        </p>
      )}
      <MapFoot />
    </>
  );
}
