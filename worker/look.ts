// What the Worker's own two pages (/setup and /join) share: the head, the logo, colours, type and controls.
import { BRAND } from "../lib/brand.ts";

/** The app's fonts, under a name that stays (scripts/build/page-fonts.ts). Without it the phone's own font is used. */
const FONTS = "/assets/fonts.css";
/**
 * The head. preview: what a chat shows for the link, ready for HTML. It is the same for every trip: a link that is
 * passed on must not tell the whole chat who goes where.
 */
export const head = (
  req: Request,
  { title, preview, style }: { title: string; preview: { title: string; text: string }; style: string },
) =>
  [
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>`,
    `<meta name="robots" content="noindex,nofollow">`,
    `<meta name="theme-color" content="#e2f2f2" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0b1517" media="(prefers-color-scheme: dark)">`,
    `<meta property="og:type" content="website"><meta property="og:site_name" content="${BRAND.name}">`,
    `<meta property="og:title" content="${preview.title}"><meta property="og:description" content="${preview.text}">`,
    `<meta property="og:image" content="${new URL(req.url).origin}/social.png"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="640">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="stylesheet" href="${FONTS}"><style>${style}</style></head>`,
  ].join("");
/** The logo, with the same marks as Logo in web/src/ui/Tripo.tsx. */
export const LOGO = `<svg class="logo" viewBox="0 0 1130 310" role="img" aria-label="${BRAND.name}"><image href="/tripo.svg" x="-6" y="-6" width="328" height="328"/><use href="/word.svg#word"/></svg>`;

/** The few of the app's colours that these pages use: name, light, dark. Behind each: what it is called in
 *  web/src/styles/tokens.css (test/unit/headers.test.mjs compares them). */
const COLOURS = [
  ["bg", "#e2f2f2", "#0b1517"], // --tint, in the dark --bg
  ["panel", "#ffffff", "#15262a"], // --panel
  ["ink", "#0d0d0d", "#eef5f5"], // --ink
  ["muted", "#475659", "#a3b5b8"], // --muted
  ["line", "#6b8184", "#6f888c"], // --control
  ["accent", "#0c6b74", "#5cc8d1"], // --accent
  ["on", "#ffffff", "#0d0d0d"], // --accent-ink
  ["bad", "#96101a", "#ff8f85"], // --danger
];
const LIGHT = COLOURS.map(([name, light]) => `--${name}: ${light};`).join(" ");
const DARK = COLOURS.map(([name, _light, dark]) => `--${name}: ${dark};`).join(" ");
/** The styles of both pages. Sizes in rem follow the size of letters that someone chose in their browser. */
export const STYLE = `
:root { color-scheme: light dark; --display: "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif; ${LIGHT} }
@media (prefers-color-scheme: dark) { :root { ${DARK} } }
/* (the display font has only Latin letters) */
html[data-script="other"] { --display: Inter, ui-sans-serif, system-ui, sans-serif; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 1rem/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-text-size-adjust: 100%; }
main { max-width: 27rem; margin: 0 auto; padding: max(16px, 5vh) 16px 40px; }
.logo { display: block; height: 52px; max-width: 100%; aspect-ratio: 1130 / 310; margin: 0 auto 16px; }
.card { background: var(--panel); border-radius: 20px; padding: 24px 20px; box-shadow: 0 2px 24px rgba(11, 40, 44, 0.1); overflow: hidden; }
h1 { font: 700 1.5rem/1.25 var(--display); margin: 0 0 8px; overflow-wrap: anywhere; text-wrap: balance; }
p { margin: 0 0 16px; color: var(--muted); overflow-wrap: anywhere; }
a { color: var(--accent); }
label { display: block; font-weight: 600; margin-bottom: 4px; }
input, button, .go { box-sizing: border-box; width: 100%; min-height: 48px; font: inherit; border-radius: 14px; }
input { padding: 0 14px; border: 1px solid var(--line); background: none; color: inherit; margin-bottom: 4px; }
button, .go { border: 1px solid transparent; /* seen where the device sets its own colours */ padding: 12px; background: var(--accent); color: var(--on); font-weight: 600; text-align: center; cursor: pointer; }
.go { display: block; text-decoration: none; }
.all { display: block; margin-top: 4px; padding: 12px; text-align: center; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.bad { color: var(--bad); }
`;
