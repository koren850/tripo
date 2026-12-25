// The canvas with the pins and dots. All pins except the open place's are drawn on ONE canvas: pinch-zoom then moves a
// single element instead of ~180. Which places get a full pin where many lie close together is worked out in declutter.ts,
// how a pin looks in sprites.ts.
import L from "leaflet";
import { still } from "../lib/layout";
import { catOf } from "../lib/places";
import { arrange, hit, nearer, type Mark, type Spot, type Taken } from "./declutter";
import { FAR_BELOW } from "./markers";
import type { Fixed, MapParts, Pin } from "./parts";
import { BIG, DONE_GREY, SMALL, drawDot, palette, sprite } from "./sprites";

/** What the rest of the map may ask of the canvas. */
export type PinLayer = {
  /** Draw them again: the places, what is fixed, or the colours changed. */
  paint(): void;
  /** What is drawn for each of parts.pins, in the same order, in the pixels of the whole world at this zoom. */
  marks(): Mark[];
  /** The place drawn at a spot of the screen (from the map's top left corner). */
  pinAt(spot: L.Point): Pin | undefined;
  /** The place at a spot of the screen that lies nearer to it than so many pixels. */
  pinNearer(spot: L.Point, than: number): Pin | undefined;
};

/** A mark this far outside the canvas, in pixels, no longer reaches into it. */
const MARGIN = 30;

/** What one of the fixed things keeps free: the round thing itself, and the name beside it. */
function takenBy(map: L.Map, thing: Fixed, zoom: number): Taken[] {
  const { at, dy, label } = thing;
  const { r, labelY } = (zoom < FAR_BELOW && thing.far) || thing;
  const { x, y } = map.project(at, zoom);
  const round = { x, y: y + dy, r };
  if (!label) return [round];
  const top = y + (labelY || 0);
  return [round, { x0: x - label / 2, x1: x + label / 2, y0: top, y1: top + 19 }];
}

/** What was worked out for one zoom. spots: where the places are; marks: what is drawn for them. */
type Made = { zoom: number; pins: Pin[]; fixed: Fixed[]; meetFixed: Fixed[]; spots: Spot[]; marks: Mark[] };
/** Pins and dots, worked out again only when the zoom or the places change: moving the map just draws them elsewhere. */
function marksFor(map: L.Map, parts: MapParts) {
  let made: Made | null = null;
  return (): Made => {
    const zoom = map.getZoom();
    const { pins, fixed, meetFixed } = parts;
    if (made?.zoom === zoom && made.pins === pins && made.fixed === fixed && made.meetFixed === meetFixed) return made;
    const spots = pins.map(({ at, place }) => {
      const { x, y } = map.project(at, zoom);
      return { x, y, size: zoom < FAR_BELOW || place.done ? SMALL : BIG };
    });
    const taken = [...fixed, ...meetFixed].flatMap((thing) => takenBy(map, thing, zoom));
    made = { zoom, pins, fixed, meetFixed, spots, marks: arrange(spots, taken, parts.sought) };
    return made;
  };
}

/** Makes the canvas fit the map. Reallocating it is expensive (≈20 MB at 3x): only when its size really changes. */
function fitCanvas(canvas: HTMLCanvasElement, size: L.Point, ratio: number) {
  const width = Math.round(ratio * size.x);
  const height = Math.round(ratio * size.y);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = size.x + "px";
  canvas.style.height = size.y + "px";
}

/** How everything is drawn in one go. repaint: asks for another one, when a pin's picture is ready. */
type Style = { small: boolean; colors: ReturnType<typeof palette>; repaint: () => void };
/** Draws one pin or dot, whose middle is at x, y. */
function drawMark(ctx: CanvasRenderingContext2D, { place }: Pin, mark: Mark, x: number, y: number, style: Style) {
  const { gold, byCategory } = style.colors;
  const cat = catOf(place.cat);
  // Done: still there, but small and grey, so what's left to do stands out.
  const done = !!place.done;
  const must = !!place.must && !done;
  const color = done ? DONE_GREY : byCategory[cat];
  ctx.globalAlpha = done ? 0.8 : 1;
  if (mark.dot) {
    drawDot(ctx, x, y, mark.r, color, must ? gold : "#fff");
    return;
  }
  const { image, size, ready } = sprite({ cat, small: style.small || done, must, color, gold }, style.repaint);
  if (ready) ctx.drawImage(image, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
}

/** How Leaflet moves everything else while the map goes to another zoom (.leaflet-zoom-anim in its styles). */
const ZOOM_MS = 250;
/** Its timing, cubic-bezier(0, 0, 0.25, 1): how much of the way is done after this part of the time. */
function wayDone(time: number) {
  if (time >= 1) return 1;
  let from = 0;
  let to = 1;
  for (let i = 0; i < 20; i++) {
    const u = (from + to) / 2;
    if (0.75 * (1 - u) * u * u + u ** 3 < time) from = u;
    else to = u;
  }
  return (3 - 2 * from) * from * from;
}

/** Puts the canvas on the map. */
export function addPinLayer(map: L.Map, parts: MapParts): PinLayer {
  const work = marksFor(map, parts);
  const marks = () => work().marks;
  /** While the zoom changes, pins and dots stay as they were and keep their size, and only their places move: stretching
   *  the canvas, as Leaflet does, blows them up. at: where a place is on the canvas now. */
  let moving: { made: Made; at: (i: number) => L.Point } | null = null;

  // Leaflet's own canvas layer, for its place on the map and its moving with it. It has none of Leaflet's shapes on it.
  const Layer = (L.Canvas as any).extend({
    options: { pane: "pins", padding: 0.15 },
    onAdd(this: any) {
      (L.Canvas.prototype as any).onAdd.call(this);
      this._container.style.pointerEvents = "none";
    },
    onRemove(this: any) {
      cancelAnimationFrame(this._zoomFrame);
      (L.Canvas.prototype as any).onRemove.call(this);
    },
    // Two fingers: where the map is at this moment.
    _onZoom(this: any) {
      if (this._map._animatingZoom) return;
      const made = moving?.made ?? this._before;
      if (!made) return;
      const origin = map.getPixelOrigin();
      const grown = map.getZoomScale(map.getZoom(), made.zoom);
      moving = { made, at: (i) => L.point(made.spots[i].x * grown, made.spots[i].y * grown).subtract(origin) };
      this.paint();
    },
    // A button, a double tap or a filter: the same way in the same time as the map under them.
    _onAnimZoom(this: any, { center, zoom }: { center: L.LatLng; zoom: number }) {
      const made: Made = moving?.made ?? work();
      const from = made.spots.map((spot, i) => moving?.at(i) ?? L.point(spot.x, spot.y).subtract(map.getPixelOrigin()));
      const origin = (map as any)._getNewPixelOrigin(center, zoom);
      const grown = map.getZoomScale(zoom, made.zoom);
      const to = made.spots.map(({ x, y }) => L.point(x * grown, y * grown).subtract(origin));
      const start = performance.now();
      const step = () => {
        const done = still() ? 1 : wayDone((performance.now() - start) / ZOOM_MS);
        moving = { made, at: (i) => from[i].add(to[i].subtract(from[i]).multiplyBy(done)) };
        this.paint();
        this._zoomFrame = requestAnimationFrame(step);
      };
      cancelAnimationFrame(this._zoomFrame);
      step();
    },
    _update(this: any) {
      if (this._map._animatingZoom && this._bounds) return;
      cancelAnimationFrame(this._zoomFrame);
      moving = null;
      (L.Renderer.prototype as any)._update.call(this);
      L.DomUtil.setPosition(this._container, this._bounds.min);
      this._ratio = Math.min(2, devicePixelRatio || 1); // 2x is sharp enough for pins
      fitCanvas(this._container, this._bounds.getSize(), this._ratio);
      this.paint();
    },
    paint(this: any) {
      const { _bounds: bounds, _ctx: ctx, _container: canvas } = this;
      if (!bounds || !ctx || !this._map) return;
      const ratio = this._ratio || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(ratio, 0, 0, ratio, -bounds.min.x * ratio, -bounds.min.y * ratio);
      const made: Made = moving?.made ?? work();
      const style: Style = {
        small: made.zoom < FAR_BELOW,
        colors: palette(),
        repaint: () => this.paintSoon(),
      };
      const origin = map.getPixelOrigin();
      const all = made.marks;
      const draw = (dots: boolean) => {
        for (let i = all.length - 1; i >= 0; i--) {
          const mark = all[i];
          if (mark.dot !== dots) continue;
          const spot = made.spots[i];
          const at = moving?.at(i);
          const x = at ? at.x + mark.x - spot.x : mark.x - origin.x;
          const y = at ? at.y + mark.y - spot.y : mark.y - origin.y;
          const beside = x < bounds.min.x - MARGIN || x > bounds.max.x + MARGIN;
          const aboveOrBelow = y < bounds.min.y - MARGIN || y > bounds.max.y + MARGIN;
          if (!beside && !aboveOrBelow) drawMark(ctx, made.pins[i], mark, x, y, style);
        }
      };
      // Dots first, pins over them, and in both the more important on top.
      draw(true);
      draw(false);
      ctx.globalAlpha = 1;
    },
    // After a jump of more than a screen L.Canvas "redraws its paths" here; it has none, so it only wiped the pins.
    _updatePaths(this: any) {
      this._postponeUpdatePaths = false;
      this.paint();
    },
    // Many sprites finish loading at start-up: one repaint per frame, not one per sprite.
    paintSoon(this: any) {
      if (this._frame) return;
      this._frame = requestAnimationFrame(() => {
        this._frame = 0;
        this.paint();
      });
    },
  });

  map.createPane("pins").style.zIndex = "590";
  const layer = new Layer().addTo(map);
  // What is drawn before the fingers move: at the first step the map already has another zoom.
  map.on("zoomstart", () => {
    if (!moving) layer._before = work();
  });
  /** A spot of the screen in the pixels of the whole world, as the marks are. */
  const onMap = (spot: L.Point) => map.containerPointToLayerPoint(spot).add(map.getPixelOrigin());
  return {
    paint: () => layer.paint(),
    marks,
    pinAt(spot) {
      const { x, y } = onMap(spot);
      return parts.pins[hit(marks(), x, y)];
    },
    pinNearer(spot, than) {
      const { x, y } = onMap(spot);
      return parts.pins[nearer(marks(), x, y, than)];
    },
  };
}
