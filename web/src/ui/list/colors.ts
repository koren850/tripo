// The colour of a pressed category chip. Category colours are the trip's own, so a light one is darkened until white text
// on it reaches WCAG AA (4.5:1).
const lum = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The chip's CSS variables: its fill (--cc) and the text on it (--on-cc, needed for colours given as var(…)). */
export function chipColors(color: string, on = "#fff") {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (hex) {
    let rgb = hex.slice(1).map((x) => parseInt(x, 16));
    while (1.05 / (lum(rgb) + 0.05) < 4.5) rgb = rgb.map((v) => Math.floor(v * 0.95));
    color = `rgb(${rgb.join(",")})`;
    on = "#fff";
  }
  return { ["--cc" as string]: color, ["--on-cc" as string]: on };
}
