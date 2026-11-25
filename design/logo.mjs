// The app's logo, drawn as SVG and rendered to every size phones and browsers ask for (static/). Same for every trip.
//   node design/logo.mjs        (needs sharp: npm i)
// favicon.svg: browser tab · icon-180.png: iPhone/iPad home screen (Safari "Add to Home Screen") · icon-192/512.png:
// Android/Chrome · icon-maskable-512.png: Android's shaped icons (the logo inside the safe circle) · favicon-32.png: old browsers.
import sharp from "sharp";
import { writeFileSync } from "node:fs";

// A folded paper map, a dashed route across it, and a pin at the end: "our places, on one map".
const mark = `
  <g transform="rotate(-8 256 270)">
    <path d="M96 168 L192 136 L320 176 L416 144 L416 368 L320 400 L192 360 L96 392 Z" fill="#000" opacity=".18" transform="translate(0 14)"/>
    <path d="M96 168 L192 136 L192 360 L96 392 Z" fill="#fbf6ea"/>
    <path d="M192 136 L320 176 L320 400 L192 360 Z" fill="#ece3cc"/>
    <path d="M320 176 L416 144 L416 368 L320 400 Z" fill="#fbf6ea"/>
    <path d="M124 344 C 160 300, 214 330, 236 286 S 300 238, 334 262" fill="none" stroke="#0f6e5c" stroke-width="12" stroke-linecap="round" stroke-dasharray="2 24"/>
    <circle cx="124" cy="344" r="11" fill="#0f6e5c"/>
  </g>
  <g transform="translate(348 206)">
    <ellipse cx="0" cy="98" rx="30" ry="9" fill="#000" opacity=".22"/>
    <path d="M0 96 C -10 70 -58 34 -58 -8 A 58 58 0 1 1 58 -8 C 58 34 10 70 0 96 Z" fill="#ff6b3d" stroke="#fff" stroke-width="10" stroke-linejoin="round"/>
    <circle cx="0" cy="-8" r="21" fill="#fff"/>
  </g>`;
const bg = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16a085"/><stop offset="1" stop-color="#0b4f43"/></linearGradient></defs>`;
// scale: the mark's size in the square (maskable: Android crops to a circle of 80%, so smaller). round: a rounded tile
// for the browser tab (home-screen icons are full squares; the phone rounds them).
const svg = ({ scale = 1, round = false } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${bg}
  <rect width="512" height="512" ${round ? 'rx="112"' : ""} fill="url(#g)"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -262)">${mark}</g></svg>`;

const out = new URL("../static/", import.meta.url).pathname;
writeFileSync(out + "favicon.svg", svg({ scale: 1.08, round: true }));
const png = (s, size, file) => sharp(Buffer.from(s), { density: 72 * size / 512 * 4 }).resize(size, size).png({ compressionLevel: 9 }).toFile(out + file);
await png(svg({ scale: 0.92 }), 180, "icon-180.png");
await png(svg({ scale: 0.92 }), 192, "icon-192.png");
await png(svg({ scale: 0.92 }), 512, "icon-512.png");
await png(svg({ scale: 0.74 }), 512, "icon-maskable-512.png");
await png(svg({ scale: 1.08, round: true }), 32, "favicon-32.png");
console.log("static/: favicon.svg, favicon-32.png, icon-180.png, icon-192.png, icon-512.png, icon-maskable-512.png");
