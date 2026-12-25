// Drawing for the pictures of the app: one or more screens on a quiet ground, a line of words above them, a dot where a
// finger is, and several such frames as one moving picture. Nothing in here knows the app.
import { join } from "node:path";
import sharp from "sharp";

/** Darker than any page of the app, so that a screen always has an edge. */
export const GROUND = "#c4dfe0";
/** The words. */
export const INK = "#0d0d0d";
const FONT = 'font-family="Helvetica, Arial, sans-serif"';
const GAP = 20; // around and between the screens
const LINE = 27; // of the words above
const NAME = 32; // the line with the name of each screen
const SCALE = 1.5; // pixels for each CSS pixel: sharp on a phone too, and still light

/** Text for inside an SVG. */
export const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Break the words into at most two lines, about equally long. Longer ones would be cut off in the picture, so they stop
 *  the script. */
function twoLines(text, width) {
  const most = Math.floor(width / 9.7);
  if (text.length <= most) return [text];
  const words = text.split(" ");
  const breaks = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  const longest = (lines) => Math.max(...lines.map((l) => l.length));
  const best = breaks.sort((a, b) => longest(a) - longest(b))[0];
  if (!best || longest(best) > most) throw new Error(`too long for two lines: "${text}"`);
  return best;
}

/**
 * One frame, as a PNG.
 * @param {object} what
 * @param {{png: Buffer, width: number, height: number, name?: string}[]} what.screens side by side; the size is in CSS pixels
 * @param {string} [what.words] above them
 * @param {{x: number, y: number, screen?: number} | null} [what.finger] where it touches, in CSS pixels of that screen
 */
export async function frame({ screens, words = "", finger = null }) {
  const named = screens.some((s) => s.name);
  const width = screens.reduce((sum, s) => sum + s.width + GAP, GAP);
  const top = (words ? LINE * 2 + GAP : GAP) + (named ? NAME : 0);
  const height = top + Math.max(...screens.map((s) => s.height)) + GAP;
  const left = (n) => screens.slice(0, n).reduce((sum, s) => sum + s.width + GAP, GAP);
  const px = (n) => Math.round(n * SCALE);

  const rounded = async ({ png, width: w, height: h }) => {
    const corners = `<svg width="${px(w)}" height="${px(h)}"><rect width="100%" height="100%" rx="${px(18)}"/></svg>`;
    return sharp(png)
      .resize(px(w), px(h))
      .composite([{ input: Buffer.from(corners), blend: "dest-in" }])
      .png()
      .toBuffer();
  };
  const text = (x, y, size, content) =>
    `<text x="${x}" y="${y}" text-anchor="middle" ${FONT} font-size="${size}" font-weight="bold" fill="${INK}">${escape(content)}</text>`;
  const lines = words ? twoLines(words, width - 2 * GAP) : [];
  const drawn = [
    ...lines.map((line, i) => text(width / 2, GAP + 16 + (lines.length === 1 ? LINE / 2 : i * LINE), 19, line)),
    ...screens.map((s, n) => (s.name ? text(left(n) + s.width / 2, top - 11, 17, s.name) : "")),
  ];
  if (finger) {
    const [x, y] = [left(finger.screen || 0) + finger.x, top + finger.y];
    drawn.push(
      `<circle cx="${x}" cy="${y}" r="21" fill="#e8593b" fill-opacity=".5" stroke="#fff" stroke-width="3"/>`,
      `<circle cx="${x}" cy="${y}" r="23" fill="none" stroke="#a83217" stroke-width="1.5"/>`,
    );
  }
  const above = `<svg width="${px(width)}" height="${px(height)}" viewBox="0 0 ${width} ${height}">${drawn.join("")}</svg>`;
  return sharp({ create: { width: px(width), height: px(height), channels: 3, background: GROUND } })
    .composite([
      ...(await Promise.all(
        screens.map(async (s, n) => ({ input: await rounded(s), left: px(left(n)), top: px(top) })),
      )),
      { input: Buffer.from(above), left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}

/** One picture as a file. */
export const writeStill = (png, dir, name, { quality = 82 } = {}) =>
  sharp(png)
    .webp({ quality, effort: 6, smartSubsample: true })
    .toFile(join(dir, `${name}.webp`));

/** Frames of one size as a moving picture, and one of them beside it for people who asked for less motion.
 *  (With a lower quality, faint remains of one frame stay in the next.)
 *  @param {{png: Buffer, ms: number, still?: boolean}[]} frames ms: how long it stays. still: this is the one */
export async function writeMoving(frames, dir, name, { quality = 86 } = {}) {
  await sharp(
    frames.map((f) => f.png),
    { join: { animated: true } },
  )
    .webp({ quality, effort: 6, smartSubsample: true, minSize: true, delay: frames.map((f) => f.ms), loop: 0 })
    .toFile(join(dir, `${name}.webp`));
  await writeStill((frames.find((f) => f.still) || frames.at(-1)).png, dir, `${name}-still`);
}
