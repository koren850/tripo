// The picture of a trip on the page of its invitation: the same landscapes as on the app's home screen
// (web/src/ui/home/Scene.tsx, whose marks are React's), as text for a page made without the app. A unit test compares
// the two.
import { CATEGORIES } from "../lib/shared.ts";

const COLORS = [...new Set(Object.values(CATEGORIES).flatMap((c) => c.color || []))];
/** The trip's colour, or always the same one for the same trip: what the home screen shows. */
export const colorOf = (tripId: string, color: unknown) =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
    ? color
    : COLORS[[...tripId].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

const tree = (x: number, y: number, s = 1) =>
  `<path class="s4" d="M${x} ${y - 26 * s}l${9 * s} ${14 * s}h${-4 * s}l${7 * s} ${12 * s}h${-24 * s}l${7 * s} ${-12 * s}h${-4 * s}z"/>`;
const gondola = (x: number, y: number) =>
  `<path class="sl thin" d="M${x} ${y}v9"/><rect class="s5" x="${x - 9}" y="${y + 9}" width="18" height="14" rx="4"/><path class="s0" d="M${x - 5} ${y + 12}h10v5h-10z"/>`;
/** One for each style of trip (lib/presets.ts). */
export const SCENES: Record<string, string> = {
  city: `<circle class="s0" cx="236" cy="46" r="20"/><path class="s2" d="M0 104h18V74h26v18h16V58h30v34h14V70l14-16 14 16v34h20V64h32v28h18V78h28v18h16V62h30v32h18V80h26v24h40v56H0z"/><path class="s3" d="M22 128V92h34v14h14V76h8V60h4V46h3v14h4v16h8v34h22V88h40v24h16V98l18-14 18 14v18h18V90h34v20h20V100h36v60H22z"/><path class="s0" d="M30 100h5v6h-5zM42 100h5v6h-5zM126 96h5v6h-5zM140 96h5v6h-5zM126 108h5v6h-5zM222 98h5v6h-5zM234 98h5v6h-5zM222 110h5v6h-5z"/><path class="s4" d="M0 126h320v34H0z"/><path class="s4" d="M48 126a34 24 0 0 1 68 0M124 126a34 24 0 0 1 68 0M200 126a34 24 0 0 1 68 0"/><path class="s1" d="M56 132a26 17 0 0 1 52 0zM132 132a26 17 0 0 1 52 0zM208 132a26 17 0 0 1 52 0z"/><path class="s1" d="M0 132h320v28H0z"/><path class="sl soft" d="M18 142h38M88 148h52M176 141h30M232 149h46"/>`,
  nature: `<circle class="s0" cx="78" cy="42" r="17"/><path class="s2" d="M-10 118L58 54l34 30 44-52 58 64 34-30 100 60v40H-10z"/><path class="s0" d="M136 32l19 21-9-2-7 8-8-7-10 3z"/><path class="s3" d="M-10 142L70 92l46 26 72-44 60 42 40-20 50 26v40H-10z"/><path class="s4" d="M0 140c60-24 120-14 170-6s100 2 150-14v44H0z"/><path class="sl dash" d="M34 158c22-14 58-4 74-16s6-26 32-30 34-8 46-28"/> ${tree(246, 138)} ${tree(270, 142, 1.25)} ${tree(294, 136, 0.9)} ${tree(20, 134, 0.9)}`,
  road: `<circle class="s0" cx="164" cy="60" r="24"/><path class="s2" d="M0 92c40-26 76-28 112-8 30-20 80-26 120-4 34-14 62-10 88 4v76H0z"/><path class="s3" d="M0 112c60-22 110-16 160-8s104-10 160-2v58H0z"/><path class="s4" d="M0 136c70-20 250-24 320 0v24H0z"/><path class="s5" d="M96 160c10-22 74-24 78-38s-32-12-28-24h8c-2 10 40 8 40 24s-34 18-30 38z"/><path class="sl dash" d="M132 158c8-18 52-20 52-36"/><path class="s5" d="M262 134V108M250 100h30l8 6-8 6h-30z"/><path class="sl post" d="M266 112v24"/> ${tree(42, 130, 0.9)} ${tree(62, 136, 0.7)}`,
  beach: `<circle class="s0" cx="232" cy="46" r="24"/><path class="s2" d="M0 86h320v74H0z"/><path class="s3" d="M0 102c30-6 50 6 80 0s50 6 80 0 50 6 80 0 50 6 80 0v58H0z"/><path class="s5" d="M206 88h40l-8 11h-26z"/><path class="s0" d="M225 84V48l20 36zM222 84V58l-14 26z"/><path class="s1" d="M0 122c50-14 120 0 176 12s104 8 144 2v24H0z"/><path class="sl soft" d="M150 124c50 12 110 14 170 6"/><path class="sl post" d="M84 142L70 78"/><path class="s4" d="M24 100a47 47 0 0 1 90-20c-14-2-20 2-28 8-12-4-20-2-30 4-12-2-20 2-32 8z"/><path class="s0" d="M69 58c-8 10-14 22-13 34 10-6 18-8 30-4-1-12-6-24-17-30z"/><path class="s5" d="M112 146h44l10-10h7l-12 16h-49z"/>`,
  ski: `<path class="s2" d="M-10 130L66 44l40 40 58-64 70 82 30-26 66 54v40H-10z"/><path class="s0" d="M164 20l27 32-13-4-10 11-12-10-14 3zM66 44l17 17-9-1-7 7-8-6-7 1z"/><path class="s1" d="M-10 136c60-34 120-20 170-32s110-16 170 10v50H-10z"/><path class="s0" d="M-10 150c80-26 150-10 210-18s90-6 130 4v28H-10z"/><path class="sl soft" d="M70 160c30-18 100-6 118-26M88 160c30-14 100-4 118-26"/><path class="sl thin" d="M0 58L320 22"/> ${gondola(52, 52)} ${gondola(214, 34)} ${gondola(296, 25)} ${tree(248, 142)} ${tree(272, 148, 1.3)} ${tree(24, 142, 0.9)} ${tree(42, 148, 1.1)}`,
};
/** A trip whose style nobody chose: a folded map. */
const MAP = `<path class="s2" d="M40 40l80-18v112l-80 18zM200 40l80-18v112l-80 18z"/><path class="s3" d="M120 22l80 18v112l-80-18z"/><path class="s0" d="M40 100c30-18 50 6 80-6 34-14 46-36 80-32 24 14 50-10 80-2v14c-30-8-56 16-80 2-34-4-46 32-80 32-30 12-50-12-80 6z"/><path class="sl post dash" d="M62 74c26-22 52 4 78 22s52 26 92-18"/><path class="s5" d="M232 74c-13-13-17-20-17-28a17 17 0 0 1 34 0c0 8-4 15-17 28z"/><circle class="s0" cx="232" cy="46" r="6"/>`;

/** Decoration: the words below it say everything. @param color from colorOf() */
export const scene = (kind: unknown, color: string) =>
  `<svg class="scene" viewBox="0 0 320 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style="--pic:${color}"><path class="s1" d="M0 0h320v160H0z"/>${typeof kind === "string" && Object.hasOwn(SCENES, kind) ? SCENES[kind] : MAP}</svg>`;

/** Its shades (web/src/styles/home.css: .scene). A browser that can't mix colours lets the paper shine through. */
export const SCENE_STYLE = `
.scene { display: block; width: 100%; height: 100%; --snow: var(--panel); --deep: var(--pic); background: var(--panel); }
.scene .s0 { fill: var(--snow); }
.scene .s5 { fill: var(--deep); }
.scene :is(.s1, .s2, .s3, .s4) { fill: var(--pic); }
.scene .s1 { fill-opacity: 0.18; }
.scene .s2 { fill-opacity: 0.36; }
.scene .s3 { fill-opacity: 0.58; }
.scene .s4 { fill-opacity: 0.8; }
.scene .sl { fill: none; stroke: var(--snow); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.scene .dash { stroke-dasharray: 1 8; stroke-width: 4; }
.scene .soft { opacity: 0.75; stroke-width: 2.5; }
.scene :is(.thin, .post) { stroke: var(--deep); stroke-width: 2; }
.scene .post { stroke-width: 5; }
@media (prefers-color-scheme: dark) { .scene { --snow: var(--ink); } }
@supports (color: color-mix(in srgb, red, blue)) {
  .scene { --snow: color-mix(in srgb, var(--pic) 3%, var(--panel)); --deep: color-mix(in srgb, var(--pic) 82%, var(--ink)); }
  .scene :is(.s1, .s2, .s3, .s4) { fill-opacity: 1; }
  .scene .s1 { fill: color-mix(in srgb, var(--pic) 18%, var(--panel)); }
  .scene .s2 { fill: color-mix(in srgb, var(--pic) 36%, var(--panel)); }
  .scene .s3 { fill: color-mix(in srgb, var(--pic) 58%, var(--panel)); }
  .scene .s4 { fill: color-mix(in srgb, var(--pic) 80%, var(--panel)); }
  @media (prefers-color-scheme: dark) { .scene { --snow: color-mix(in srgb, var(--pic) 30%, var(--ink)); } }
}
`;
