// The pictures of pins and dots, and their colours. Each look of a pin (category, size, colour) is an SVG that is turned
// into a small canvas once, a "sprite": copying that is much faster than drawing the SVG again for every pin.
import { CATS, catOf, categoryColor } from "../lib/places";

/** The size of a pin's head in pixels when zoomed out, and for places that are done. */
export const SMALL = 22;
/** The size of the others. */
export const BIG = 30;
/** Places that are done. */
export const DONE_GREY = "#6b7280";

/** A square with round corners, except that its bottom left one is nearly sharp: turned by 45° it is a pin with its tip down.
 *  offset: of its top left corner. tip: how round the sharp corner is. */
const pinPath = (offset: number, size: number, tip: number) => {
  const r = size / 2;
  const mid = offset + r;
  const end = offset + size;
  return `M${mid} ${offset}A${r} ${r} 0 0 1 ${end} ${mid}A${r} ${r} 0 0 1 ${mid} ${end}L${offset + tip} ${end}A${tip} ${tip} 0 0 1 ${offset} ${end - tip}L${offset} ${mid}A${r} ${r} 0 0 1 ${mid} ${offset}Z`;
};

/** How a pin looks. must: a group pick, with a gold edge instead of a white one. */
export type PinLook = { cat: string; small: boolean; must: boolean; color: string; gold: string };
/** size: of the whole picture, with room for the shadow. ready: it can be drawn. */
export type Sprite = { image: HTMLImageElement | HTMLCanvasElement; size: number; ready: boolean };
const sprites = new Map<string, Sprite>();

/** A pin as SVG text. size: of the picture in CSS pixels, with room for the shadow. pixels: how large it is drawn. */
function pinSvg({ cat, small, must, color, gold }: PinLook, size: number, pixels: number) {
  const pin = small ? SMALL : BIG;
  const edge = small ? 1.5 : 2;
  const icon = small ? 11 : 15;
  const mid = size / 2;
  const back = must
    ? `<path d="${pinPath(-2, pin + 4, 6)}" fill="${gold}" filter="url(#f)"/>`
    : `<path d="${pinPath(0, pin, 4)}" fill="#fff" filter="url(#f)"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${size} ${size}"><defs><filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000" flood-opacity=".35"/></filter></defs>` +
    `<g transform="translate(${mid - pin / 2} ${mid - pin / 2}) rotate(-45 ${pin / 2} ${pin / 2})">${back}<path d="${pinPath(edge, pin - 2 * edge, Math.max(4 - edge, 1))}" fill="${color}"/></g>` +
    `<svg x="${mid - icon / 2}" y="${mid - icon / 2}" width="${icon}" height="${icon}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CATS[catOf(cat)].icon}</svg></svg>`
  );
}

/** The picture of a pin. The first time it is not ready yet: onReady is called when it is. */
export function sprite(look: PinLook, onReady: () => void): Sprite {
  const { cat, small, must, color, gold } = look;
  const key = [cat, small, must, color, gold, CATS[catOf(cat)]?.icon].join("|"); // (the icon: a category can get a new one)
  const had = sprites.get(key);
  if (had) return had;
  const size = Math.ceil((small ? SMALL : BIG) * 1.5) + 12;
  const pixels = size * Math.min(3, Math.ceil(devicePixelRatio || 1));
  const image = new Image();
  const made: Sprite = { image, size, ready: false };
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = pixels;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    made.image = canvas;
    made.ready = true;
    onReady();
  };
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pinSvg(look, size, pixels));
  sprites.set(key, made);
  return made;
}

/** Make them all anew: when the browser's graphics start again, the canvases that were there are empty. */
export const forgetSprites = () => sprites.clear();
/** Whether one that was ready is empty now. (Its middle is always painted.) */
export function spritesLost() {
  const canvas = [...sprites.values()].find((made) => made.ready)?.image;
  if (!(canvas instanceof HTMLCanvasElement)) return false;
  const mid = canvas.width / 2;
  return !canvas.getContext("2d")?.getImageData(mid, mid, 1, 1).data[3];
}

/** A dot, for a place that has no room for a pin: a thin shadow, a ring, and the colour in it. */
export function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, ring: string) {
  const disc = (radius: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 7); // (more than once round: a full circle)
    ctx.fill();
  };
  disc(r + 0.7, "rgba(0,0,0,.4)");
  disc(r, ring);
  disc(r - 1.4, color);
}

type Palette = { gold: string; byCategory: Record<string, string> };
let known: Palette | null = null;
/** The colours of the categories, and the gold of the group's picks. A canvas knows no CSS variables, so they are looked up, once. */
export function palette(): Palette {
  if (known) return known;
  const css = getComputedStyle(document.documentElement);
  const byCategory: Record<string, string> = {};
  for (const cat of Object.keys(CATS)) {
    const color = categoryColor(cat);
    byCategory[cat] = color.startsWith("var(") ? css.getPropertyValue(color.slice(4, -1)).trim() || "#0d0d0d" : color;
  }
  known = { gold: css.getPropertyValue("--gold").trim(), byCategory };
  return known;
}
/** Look the colours up again: the theme or the trip's categories changed. */
export const forgetPalette = () => {
  known = null;
};
