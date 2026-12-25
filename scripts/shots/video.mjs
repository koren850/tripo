// Drawing for the tour, a film of the app (tour.mjs): each scene is a screen of the app with a line of words beside it. A
// finger glides to what is pressed, and one screen fades into the next. Nothing in here knows the app.
// Only what moves is drawn frame by frame; a scene that stands still is one frame that stays. ffmpeg makes the film.
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { GROUND, INK, escape } from "./frames.mjs";

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const MARGIN = 36; // above and below a phone
const WORDS_AT = 90; // where the words begin
const FONT = 'font-family="Helvetica, Arial, sans-serif"';
const GLIDE = 14; // frames that the finger needs to its target
const FADE = 9; // frames from one screen to the next

/** @typedef {{png: Buffer, width: number, height: number, name?: string}} Screen its size is in CSS pixels */
/** @typedef {{screens: Screen[], title: string, words?: string}} Scene */

/** Whether the film can be made here. Asked before anything is started. */
export const hasFfmpeg = () => spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

/** Break words into lines of at most `most` characters. */
function lines(text, most) {
  const out = [""];
  for (const word of text.split(" ")) {
    const last = out[out.length - 1];
    if (last && last.length + 1 + word.length > most) out.push(word);
    else out[out.length - 1] = last ? `${last} ${word}` : word;
  }
  return out;
}
const svg = (inside) => Buffer.from(`<svg width="${WIDTH}" height="${HEIGHT}">${inside}</svg>`);
const write = (list, { x, y, size, step, bold = false, anchor = "start" }) =>
  list
    .map(
      (line, i) =>
        `<text x="${x}" y="${y + i * step}" ${FONT} font-size="${size}" font-weight="${bold ? "bold" : "normal"}" fill="${INK}" text-anchor="${anchor}">${escape(line)}</text>`,
    )
    .join("");
const canvas = () => sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: GROUND } });
const raw = (image) => image.removeAlpha().raw().toBuffer();
/** A picture from raw(), to draw on. */
const picture = (pixels) => sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } });

/** Where the screens of a scene stand: at the right, side by side; a wide one (a laptop) takes the room below the words. */
function layout(screens) {
  const isWide = screens[0].width > screens[0].height;
  const named = screens.some((s) => s.name);
  const top = isWide ? 118 : MARGIN + (named ? 26 : 0);
  const scale = (HEIGHT - top - MARGIN) / Math.max(...screens.map((s) => s.height));
  const sizes = screens.map((s) => ({ width: Math.round(s.width * scale), height: Math.round(s.height * scale) }));
  const all = sizes.reduce((sum, s) => sum + s.width, 0) + 28 * (screens.length - 1);
  let left = isWide ? Math.round((WIDTH - all) / 2) : WIDTH - all - (screens.length > 1 ? 56 : 170);
  return {
    isWide,
    scale,
    boxes: sizes.map((size) => {
      const box = { ...size, left, top };
      left += size.width + 28;
      return box;
    }),
  };
}

/** A scene as raw pixels: the ground, the words, the screens. */
async function drawScene({ screens, title, words = "" }) {
  const { isWide, boxes } = layout(screens);
  const placed = await Promise.all(
    screens.map(async (screen, i) => {
      const { width, height, left, top } = boxes[i];
      const corners = `<svg width="${width}" height="${height}"><rect width="100%" height="100%" rx="${isWide ? 10 : 24}"/></svg>`;
      const input = await sharp(screen.png)
        .resize(width, height)
        .composite([{ input: Buffer.from(corners), blend: "dest-in" }])
        .png({ compressionLevel: 1 })
        .toBuffer();
      return { input, left, top };
    }),
  );
  const room = boxes[0].left - WORDS_AT - 30; // between the left edge and the first screen
  const big = isWide ? [title] : lines(title, Math.floor(room / 25));
  const small = isWide ? [words] : lines(words, Math.floor(room / 13));
  const start = isWide ? 58 : HEIGHT / 2 - (big.length * 54 + small.length * 36) / 2 + 40;
  const texts = isWide
    ? write(big, { x: WIDTH / 2, y: start, size: 36, step: 0, bold: true, anchor: "middle" }) +
      write(small, { x: WIDTH / 2, y: start + 36, size: 23, step: 0, anchor: "middle" })
    : write(big, { x: WORDS_AT, y: start, size: 44, step: 54, bold: true }) +
      write(small, { x: WORDS_AT, y: start + big.length * 54 + 6, size: 25, step: 36 });
  const names = screens.map((s, i) =>
    s.name
      ? write([s.name], {
          x: boxes[i].left + boxes[i].width / 2,
          y: boxes[i].top - 12,
          size: 19,
          step: 0,
          bold: true,
          anchor: "middle",
        })
      : "",
  );
  return raw(canvas().composite([...placed, { input: svg(texts + names.join("")), left: 0, top: 0 }]));
}

/** The finger on a picture. pressed: it touches, so it is smaller and stronger. */
const withFinger = (pixels, { x, y }, pressed) =>
  raw(
    picture(pixels).composite([
      {
        input: svg(
          `<circle cx="${x}" cy="${y}" r="${pressed ? 17 : 21}" fill="#e8593b" fill-opacity="${pressed ? 0.8 : 0.5}" stroke="#fff" stroke-width="3"/>`,
        ),
        left: 0,
        top: 0,
      },
    ]),
  );
/** The sign that this picture starts a film, under the words. */
const withPlay = (pixels) => {
  const [x, y] = [WORDS_AT + 40, HEIGHT - 170];
  const sign = `<circle cx="${x}" cy="${y}" r="40" fill="${INK}"/><path d="M${x - 11} ${y - 18}v36l30-18z" fill="#fff"/>`;
  return picture(pixels)
    .composite([{ input: svg(sign), left: 0, top: 0 }])
    .png()
    .toBuffer();
};
/** Between two pictures: part 0 is the first, 1 the second. */
function mix(a, b, part) {
  const out = Buffer.allocUnsafe(a.length);
  const share = Math.round(part * 256);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] * (256 - share) + b[i] * share) >> 8;
  return out;
}
/** Slow at both ends. */
const ease = (part) => part * part * (3 - 2 * part);

/** A film that is being made: scenes are added one after another, then save() writes the file. */
export class Film {
  #folder = mkdtempSync(join(tmpdir(), "tripopotamus-film-"));
  #list = []; // the frames for ffmpeg: a file, and how long it stays
  #last = null; // the pixels that are on the screen now
  #finger = { x: WIDTH * 0.62, y: HEIGHT + 30 }; // it comes from below
  #still = null;

  async #frame(pixels, seconds = 1 / FPS) {
    const file = join(this.#folder, `${String(this.#list.length).padStart(5, "0")}.png`);
    await picture(pixels).png({ compressionLevel: 1 }).toFile(file);
    this.#list.push({ file, seconds });
  }
  async #fadeTo(pixels) {
    if (this.#last) for (let i = 1; i < FADE; i++) await this.#frame(mix(this.#last, pixels, ease(i / FADE)));
    this.#last = pixels;
  }
  /** Show a scene for some seconds. isStill: this one is the picture that stands for the film.
   *  @param {Scene} scene */
  async show(scene, { seconds = 2.6, isStill = false } = {}) {
    const pixels = await drawScene(scene);
    await this.#fadeTo(pixels);
    await this.#frame(pixels, seconds);
    if (isStill) this.#still = await withPlay(pixels);
  }
  /** Show a scene, and then the finger that presses `at`, in CSS pixels of a screen. What it leads to is the next scene.
   *  @param {Scene} scene @param {{x: number, y: number, screen?: number}} at */
  async press(scene, at, { seconds = 1.7 } = {}) {
    await this.show(scene, { seconds });
    const { scale, boxes } = layout(scene.screens);
    const box = boxes[at.screen || 0];
    const from = this.#finger;
    const to = { x: box.left + at.x * scale, y: box.top + at.y * scale };
    const still = this.#last;
    for (let i = 1; i <= GLIDE; i++) {
      const part = ease(i / GLIDE);
      const spot = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
      await this.#frame(await withFinger(still, spot, false));
    }
    this.#last = await withFinger(still, to, true);
    await this.#frame(this.#last, 0.35);
    this.#finger = to;
  }
  /** Words in the middle, with a picture above them: how the film begins and ends. */
  async card(image, title, words, { seconds = 3 } = {}) {
    const corners = '<svg width="300" height="300"><rect width="100%" height="100%" rx="48"/></svg>';
    const input = await sharp(image)
      .resize(300, 300, { fit: "contain", background: "#0000" })
      .composite([{ input: Buffer.from(corners), blend: "dest-in" }])
      .png()
      .toBuffer();
    const middle = { x: WIDTH / 2, anchor: "middle", step: 0 };
    const texts =
      write([title], { ...middle, y: 500, size: 56, bold: true }) + write([words], { ...middle, y: 556, size: 28 });
    const pixels = await raw(
      canvas().composite([
        { input, left: (WIDTH - 300) / 2, top: 120 },
        { input: svg(texts), left: 0, top: 0 },
      ]),
    );
    await this.#fadeTo(pixels);
    await this.#frame(pixels, seconds);
  }
  /** Write <name>.mp4 and the picture <name>-still.webp. H.264 without sound: every browser plays it, and so does GitHub. */
  async save(dir, name) {
    const list = join(this.#folder, "list.txt");
    const entry = ({ file, seconds }) => `file '${file.replaceAll("\\", "/")}'\nduration ${seconds.toFixed(5)}\n`;
    // (ffmpeg passes over the time of the last entry, so its file is named once more)
    writeFileSync(list, this.#list.map(entry).join("") + `file '${this.#list.at(-1).file.replaceAll("\\", "/")}'\n`);
    const input = ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list];
    const picked = ["-vf", `fps=${FPS},format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-tune", "animation"];
    // faststart: it begins before all of it is there. No metadata: nothing about this computer goes into the file.
    const file = ["-crf", "25", "-movflags", "+faststart", "-map_metadata", "-1", join(dir, `${name}.mp4`)];
    await promisify(execFile)("ffmpeg", [...input, ...picked, ...file]);
    if (this.#still)
      await sharp(this.#still)
        .webp({ quality: 84, effort: 6 })
        .toFile(join(dir, `${name}-still.webp`));
  }
  /** Remove the frames. */
  end() {
    rmSync(this.#folder, { recursive: true, force: true });
  }
}
