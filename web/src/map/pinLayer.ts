// The canvas with the pins and dots. All pins except the open place's are drawn on ONE canvas: pinch-zoom then moves a
// single element instead of ~180. Which places get a full pin where many lie close together is worked out in declutter.ts,
// how a pin looks in sprites.ts.
import L from "leaflet";
import { fadeIn } from "../lib/motion";
import { catOf } from "../lib/places";
import { arrange, hit, nearer, type Mark, type Spot, type Taken } from "./declutter";
import { FAR_BELOW } from "./markers";
import type { Fixed, MapParts, Pin } from "./parts";
import { BIG, DONE_GREY, SMALL, drawDot, palette, sprite, type PinLook } from "./sprites";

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

/** Makes the canvas fit the map. Reallocating it is expensive (about 10 MB on a phone at 2x): only when its size really changes. */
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
/** What a place looks like here. */
function lookOf({ place }: Pin, { small, colors }: Style): PinLook {
  const cat = catOf(place.cat);
  // Done: still there, but small and grey, so what's left to do stands out.
  const done = !!place.done;
  const color = done ? DONE_GREY : colors.byCategory[cat];
  return { cat, small: small || done, must: !!place.must && !done, color, gold: colors.gold };
}
/** Draws one pin or dot, whose middle is at x, y. */
function drawMark(ctx: CanvasRenderingContext2D, pin: Pin, mark: Mark, x: number, y: number, style: Style) {
  const look = lookOf(pin, style);
  const { must, color, gold } = look;
  const done = !!pin.place.done;
  ctx.globalAlpha = done ? 0.8 : 1;
  if (mark.dot) {
    drawDot(ctx, x, y, mark.r, color, must ? gold : "#fff");
    return;
  }
  const { image, size, ready } = sprite(look, style.repaint);
  if (ready) ctx.drawImage(image, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
}

/** At the start all pins and dots come together, once every picture is there: a dot that is alone for a moment looks like a
 *  place without a pin. But never later than this: one that can't be made must not hide the others. */
const PICTURES_MS = 1000;

/** Puts the canvas on the map. */
export function addPinLayer(map: L.Map, parts: MapParts): PinLayer {
  const work = marksFor(map, parts);
  const marks = () => work().marks;
  /** While the zoom changes, pins and dots stay as they were and keep their size, and only their places move: stretching
   *  the canvas, as Leaflet does, blows them up. at: where a place is on the canvas now. */
  let moving: { made: Made; at: (i: number) => L.Point } | null = null;
  let shown = false;
  let waitsSince = 0;
  /** Whether they may show. The first time each picture that is needed is asked for. */
  const mayShow = ({ pins, marks }: Made, style: Style, canvas: HTMLElement) => {
    if (shown || !pins.length) return true;
    if (!waitsSince) setTimeout(style.repaint, PICTURES_MS);
    waitsSince ||= performance.now();
    const wanted = pins.filter((_, i) => !marks[i].dot).map((pin) => sprite(lookOf(pin, style), style.repaint));
    if (wanted.some(({ ready }) => !ready) && performance.now() - waitsSince < PICTURES_MS) return false;
    shown = true;
    fadeIn(canvas);
    return true;
  };

  // Leaflet's own canvas layer, for its place on the map and its moving with it. It has none of Leaflet's shapes on it.
  const Layer = (L.Canvas as any).extend({
    options: { pane: "pins", padding: 0.15 },
    onAdd(this: any) {
      (L.Canvas.prototype as any).onAdd.call(this);
      this._container.style.pointerEvents = "none";
    },
    // Two fingers, or a glide (glide.ts): where the map is at this moment.
    _onZoom(this: any) {
      const made = moving?.made ?? this._before;
      if (!made) return;
      const origin = map.getPixelOrigin();
      const grown = map.getZoomScale(map.getZoom(), made.zoom);
      moving = { made, at: (i) => L.point(made.spots[i].x * grown, made.spots[i].y * grown).subtract(origin) };
      this.paint();
    },
    _update(this: any) {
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
      if (!mayShow(made, style, canvas)) return;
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
