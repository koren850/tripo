// The drawn "photos" of the demo trip (scripts/demo/trip.mjs): small landscapes and still lifes, so that no real picture
// is needed. scene(kind, i) → SVG; the same kind and number always give the same picture.
const W = 1200;
const H = 800;
/** sky (top, bottom), far, near, accent, light */
const SKIES = [
  ["#8fd0dc", "#f7e7c6", "#6ea8a2", "#2f6f6d", "#f2a541", "#fff3d1"], // morning
  ["#f6b26b", "#ffe3b0", "#c9705a", "#7d3b4a", "#ffd500", "#fff0c2"], // evening
  ["#24386b", "#7a5f9c", "#33406e", "#1c2447", "#ffcf5c", "#ffe9a8"], // night
  ["#bfe3ea", "#eef7f7", "#8fbf9b", "#3f7d5a", "#e8593b", "#ffffff"], // clear
  ["#f3c6c0", "#fdf0e2", "#d08c84", "#8f4b55", "#0c6b74", "#fff6e6"], // rose
];
const rect = (x, y, w, h, fill, r = 0, more = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const circle = (x, y, r, fill, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const path = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");

const WALLS = ["#f4d9a6", "#e9a28b", "#a9cfd0", "#f6efe0", "#e7c55f", "#c98b7a", "#9dbf9e"];
/** A row of houses with tiled roofs. */
const houses = (i, y, h, light) =>
  many(9, (n) => {
    const x = n * 140 - 30;
    const tall = h + ((n * 53 + i * 37) % 90);
    const top = y - tall;
    const wall = WALLS[(n + i) % WALLS.length];
    return (
      rect(x, top, 142, tall + 300, wall) +
      path(`M${x - 8} ${top} l78 -52 l80 52 z`, "#b5533c") +
      many(4, (w) =>
        rect(x + 24 + (w % 2) * 58, top + 30 + (w >> 1) * 74, 34, 48, (w + n + i) % 3 ? "#35535c" : light, 4),
      )
    );
  });
const waves = (y, colour) =>
  many(5, (n) =>
    path(
      `M0 ${y + n * 60} q75 -22 150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 V${H} H0 z`,
      colour,
      `opacity="${0.35 + n * 0.13}"`,
    ),
  );
const hills = (i, far, near) =>
  path(`M0 520 Q${200 + i * 30} 330 460 470 T900 420 T${W} 480 V${H} H0 z`, far) +
  path(`M0 640 Q300 ${500 + (i % 4) * 20} 640 620 T${W} 590 V${H} H0 z`, near);
const table = (cloth, line) =>
  rect(0, 520, W, 280, cloth) + many(8, (n) => rect(n * 160, 520, 70, 280, line, 0, 'opacity=".35"'));
const tree = (x, y, s, leaf) =>
  rect(x - 7 * s, y - 20 * s, 14 * s, 70 * s, "#6b4a35") +
  circle(x, y - 60 * s, 58 * s, leaf) +
  circle(x - 40 * s, y - 30 * s, 40 * s, leaf) +
  circle(x + 40 * s, y - 30 * s, 42 * s, leaf);

/** @type {Record<string, (i: number, c: string[]) => string>} */
const DRAW = {
  streets: (i, [, , , near, , light]) =>
    houses(i, 640, 210, light) + path(`M420 ${H} L560 610 H680 L860 ${H} z`, near, 'opacity=".55"'),
  view: (i, [, , far, near, , light]) =>
    hills(i, far, far) +
    houses(i, 730, 120, light) +
    rect(0, 730, W, 70, near) +
    many(13, (n) => rect(n * 100, 680, 12, 60, near)) +
    rect(0, 676, W, 14, near),
  tram: (i, [, , , , accent, light]) =>
    houses(i, 560, 220, light) +
    rect(0, 660, W, 140, "#6d7478") +
    rect(0, 740, W, 8, "#cfd6d8") +
    rect(0, 700, W, 8, "#cfd6d8") +
    rect(330, 360, 540, 330, "#ffd500", 34) +
    rect(330, 530, 540, 110, "#fdf6e0") +
    many(4, (n) => rect(362 + n * 124, 400, 100, 110, "#2f5560", 12)) +
    rect(300, 340, 600, 34, "#e8593b", 17) +
    circle(440, 700, 40, "#263238") +
    circle(760, 700, 40, "#263238") +
    circle(600, 590, 26, accent) +
    rect(596, 230, 8, 112, "#263238"),
  cafe: (_i, [, , , , accent]) =>
    table("#fdf6ec", accent) +
    `<ellipse cx="600" cy="650" rx="250" ry="52" fill="#d8e6e6"/>` +
    path("M440 420 h320 q0 220 -160 220 t-160 -220", "#0c6b74") +
    `<ellipse cx="600" cy="420" rx="160" ry="34" fill="#5a3322"/>` +
    path("M758 450 q96 0 80 80 q-16 62 -112 54", "none", 'stroke="#0c6b74" stroke-width="26"') +
    many(3, (n) =>
      path(
        `M${530 + n * 70} 350 q-30 -46 0 -90 t0 -90`,
        "none",
        'stroke="#ffffff" stroke-width="12" opacity=".7" stroke-linecap="round"',
      ),
    ),
  tart: (_i, [, , , , accent]) =>
    table("#eaf4f4", accent) +
    many(5, (n) => {
      const x = 220 + n * 190;
      const y = 610 + (n % 2) * 70;
      return (
        path(`M${x - 84} ${y - 40} h168 l-26 74 h-116 z`, "#d99a4e") +
        `<ellipse cx="${x}" cy="${y - 40}" rx="84" ry="30" fill="#f7d064"/><ellipse cx="${x + 12}" cy="${y - 42}" rx="40" ry="13" fill="#8a4b20" opacity=".7"/>`
      );
    }),
  fish: (_i, [, , , , accent]) =>
    table("#f3e4cf", accent) +
    `<ellipse cx="600" cy="620" rx="400" ry="120" fill="#ffffff"/><ellipse cx="600" cy="614" rx="340" ry="92" fill="#e2f2f2"/>` +
    path("M350 612 q170 -120 390 0 l90 -62 q-20 62 0 124 l-90 -62 q-220 120 -390 0", "#6f9aa8") +
    circle(420, 600, 10, "#0d0d0d") +
    many(4, (n) => path(`M${500 + n * 56} 566 q26 46 0 92`, "none", 'stroke="#486f7d" stroke-width="7"')) +
    circle(860, 640, 38, "#ffd500") +
    circle(860, 640, 26, "#fff0a0"),
  bowl: (_i, [, , , , accent]) =>
    table("#e8efe6", accent) +
    `<ellipse cx="600" cy="520" rx="270" ry="66" fill="#fff"/>` +
    path("M330 520 h540 q-30 210 -270 210 t-270 -210", "#c2461f") +
    `<ellipse cx="600" cy="520" rx="236" ry="48" fill="#f2c078"/>` +
    many(7, (n) => circle(430 + n * 57, 512 + (n % 2) * 16, 24, ["#7ca33f", "#e8593b", "#fff6da"][n % 3])),
  wine: (_i, [, , , near, accent]) =>
    rect(0, 600, W, 200, "#5b3a2c") +
    many(2, (n) => {
      const x = 460 + n * 260;
      return (
        path(`M${x - 84} 250 h168 q10 200 -84 200 t-84 -200`, "#ffffff", 'opacity=".45"') +
        path(`M${x - 84} 320 h168 q-4 130 -84 130 t-84 -130`, n ? "#f2c94c" : "#8e1f3d") +
        rect(x - 6, 446, 12, 150, "#ffffff", 0, 'opacity=".6"') +
        `<ellipse cx="${x}" cy="604" rx="72" ry="14" fill="#fff" opacity=".6"/>`
      );
    }) +
    many(9, (n) => circle(80 + n * 130, 120 + (n % 3) * 26, 16, accent)) +
    path("M0 100 Q300 190 600 130 T1200 120", "none", `stroke="${near}" stroke-width="6"`),
  sea: (i, [, , far, , accent, light]) =>
    circle(860 - (i % 3) * 190, 300, 86, light) +
    waves(440, far) +
    path(`M300 520 l60 60 h170 l70 -60 z`, accent) +
    rect(436, 290, 9, 230, "#5b3a2c") +
    path("M452 300 l130 190 h-130 z", "#ffffff"),
  beach: (_i, [, , far, , accent, light]) =>
    circle(920, 220, 80, light) +
    waves(380, far) +
    path(`M0 600 Q400 540 ${W} 640 V${H} H0 z`, "#f0d9a4") +
    many(3, (n) => {
      const x = 230 + n * 330;
      const y = 520 + n * 36;
      return (
        rect(x - 5, y, 10, 170, "#7b5e3b") +
        path(`M${x - 120} ${y + 16} q120 -150 240 0 z`, [accent, "#0c6b74", "#ffd500"][n])
      );
    }),
  garden: (i, [, , far, near]) =>
    hills(i, far, near) +
    many(6, (n) =>
      tree(110 + n * 200, 590 + (n % 2) * 70, 1 + (n % 3) * 0.2, ["#4f8f5b", "#6fa85a", "#3f7d5a"][n % 3]),
    ) +
    many(14, (n) => circle(60 + n * 85, 740 - (n % 3) * 22, 12, ["#e8593b", "#ffd500", "#f3c6c0"][n % 3])),
  mountain: (i, [, , far, near]) =>
    path(
      `M0 600 L${170 + i * 12} 380 L330 520 L${600 + (i % 3) * 40} 190 L860 500 L1010 350 L${W} 540 V${H} H0 z`,
      far,
    ) +
    path(`M${600 + (i % 3) * 40} 190 l-84 104 l50 -14 l36 34 l34 -36 l50 26 z`, "#ffffff") +
    path(`M0 680 Q320 560 640 650 T${W} 620 V${H} H0 z`, near) +
    path(`M560 ${H} Q620 730 540 700 T640 646`, "none", 'stroke="#fdf0e2" stroke-width="16" stroke-linecap="round"') +
    many(5, (n) => tree(90 + n * 74 + (n > 2 ? 600 : 0), 700 + (n % 2) * 30, 0.7, "#3f7d5a")),
  lake: (i, [, , far, near, accent]) =>
    path(`M0 470 L260 ${240 + (i % 3) * 30} L480 450 L760 200 L${W} 470 z`, far) +
    path("M760 200 l-66 76 l44 -10 l28 26 l30 -28 l34 14 z", "#ffffff") +
    rect(0, 460, W, 340, "#4aa3b5") +
    waves(500, "#6cc0cc") +
    path(`M0 720 Q300 640 620 730 T${W} 700 V${H} H0 z`, near) +
    tree(140, 700, 1, "#3f7d5a") +
    tree(1050, 690, 1.2, "#4f8f5b") +
    path("M560 560 l22 26 h110 l26 -26 z", accent),
  cabin: (i, [, , far, near, accent, light]) =>
    hills(i, far, near) +
    path(`M640 420 L900 170 L${W} 440 V560 H640 z`, far, 'opacity=".8"') +
    rect(330, 430, 480, 230, "#8a5a36") +
    many(6, (n) => rect(330, 430 + n * 38, 480, 5, "#6b4a35")) +
    path("M280 440 L570 250 L860 440 z", "#5b3a2c") +
    rect(700, 270, 44, 110, "#6d7478") +
    many(2, (n) => rect(380 + n * 280, 490, 90, 80, light, 6)) +
    rect(530, 510, 86, 150, "#4f3a26", 6) +
    rect(300, 330, 6, 110, "#ffffff") +
    path("M306 330 h70 l-18 22 l18 22 h-70 z", accent) +
    tree(200, 640, 1.2, "#3f7d5a") +
    tree(960, 650, 1.4, "#4f8f5b"),
  museum: (_i, [, , , near]) =>
    rect(170, 330, 860, 330, "#f6efe0") +
    path("M130 330 L600 170 L1070 330 z", "#e4d4b4") +
    many(6, (n) => rect(220 + n * 142, 350, 52, 290, "#d9c6a0", 8)) +
    rect(130, 640, 940, 36, "#e4d4b4") +
    rect(90, 676, 1020, 36, "#d2bd92") +
    rect(0, 712, W, 90, near),
  market: (_i, [, , , near]) =>
    rect(0, 660, W, 140, near) +
    many(4, (n) => {
      const x = 40 + n * 290;
      return (
        rect(x + 10, 420, 10, 260, "#5b3a2c") +
        rect(x + 240, 420, 10, 260, "#5b3a2c") +
        rect(x + 6, 560, 248, 110, "#c98b52", 8) +
        many(6, (k) =>
          rect(x + k * 43, 350, 43, 80, k % 2 ? "#fff6e6" : ["#e8593b", "#0c6b74", "#efa500", "#477500"][n]),
        ) +
        many(6, (k) => circle(x + 40 + k * 36, 554, 22, ["#e8593b", "#f2a541", "#7ca33f", "#8e1f3d"][(k + n) % 4]))
      );
    }),
  tiles: (i, [, , , , accent]) =>
    rect(0, 0, W, H, "#eef7f7") +
    many(24, (n) => {
      const x = (n % 6) * 200;
      const y = ((n - (n % 6)) / 6) * 200;
      const c = (n + i) % 2 ? "#2f6f9f" : "#0c6b74";
      return (
        rect(x + 6, y + 6, 188, 188, "#ffffff", 6) +
        path(`M${x + 100} ${y + 24} L${x + 176} ${y + 100} L${x + 100} ${y + 176} L${x + 24} ${y + 100} z`, c) +
        circle(x + 100, y + 100, 34, "#fff") +
        circle(x + 100, y + 100, 17, accent) +
        many(4, (k) => circle(x + (k % 2) * 200, y + (k >> 1) * 200, 26, c))
      );
    }),
  books: (i) =>
    rect(0, 0, W, H, "#7b5e3b") +
    many(
      4,
      (r) =>
        rect(0, 170 + r * 200, W, 22, "#4f3a26") +
        many(22, (n) => {
          const h = 100 + ((n * 31 + r * 17 + i) % 60);
          return rect(
            16 + n * 54,
            170 + r * 200 - h,
            40,
            h,
            ["#0c6b74", "#e8593b", "#ffd500", "#f6efe0", "#477500", "#8e1f3d"][(n * 5 + r) % 6],
            4,
          );
        }),
    ),
  music: (_i, [, , , , accent]) =>
    rect(0, 640, W, 160, "#4a2c3a") +
    path("M200 0 L430 0 L560 640 H40 z", accent, 'opacity=".25"') +
    path("M780 0 L1000 0 L1160 640 H640 z", accent, 'opacity=".25"') +
    circle(560, 560, 118, "#b5682e") +
    circle(600, 420, 88, "#b5682e") +
    circle(580, 500, 36, "#3a1f14") +
    path("M618 380 L820 130 l34 28 L656 410 z", "#5b3a2c") +
    many(3, (n) => path(`M${572 + n * 12} 560 L${808 + n * 12} 166`, "none", 'stroke="#fff3d1" stroke-width="3"')),
  room: (i, [, , , , accent, light]) =>
    rect(0, 0, W, H, "#e2f2f2") +
    rect(0, 620, W, 180, "#c99a66") +
    rect(700, 120, 330, 330, "#ffffff", 14) +
    rect(720, 140, 290, 290, "#8fd0dc") +
    path("M720 360 q140 -90 290 0 v70 h-290 z", "#6ea8a2") +
    circle(930, 210, 34, light) +
    rect(130, 470, 620, 190, "#ffffff", 30) +
    rect(130, 540, 620, 130, i % 2 ? "#0c6b74" : "#e8593b", 26) +
    rect(170, 430, 200, 100, "#ffffff", 30) +
    rect(110, 380, 30, 310, "#7b5e3b", 10) +
    rect(880, 560, 120, 110, accent, 12) +
    tree(940, 500, 0.8, "#4f8f5b"),
};
/** The kinds of pictures there are. */
export const KINDS = Object.keys(DRAW);

/** One drawn picture as SVG. kind: from KINDS; i: a number that varies it. */
export function scene(kind, i) {
  const c = SKIES[kind === "wine" || kind === "music" ? 2 : [0, 1, 3, 4][i % 4]];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient></defs>` +
    rect(0, 0, W, H, "url(#s)") +
    (["tiles", "books", "room", "sea", "beach"].includes(kind)
      ? ""
      : circle(200 + ((i * 263) % 800), 190, 62, c[5], 'opacity=".85"')) +
    DRAW[kind](i, c) +
    "</svg>"
  );
}
