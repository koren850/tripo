// How open each point of a model is: looked at from many sides, from how many of them can it be seen? Points deep between
// two parts are seen from few, and the app draws them darker, like the soft shade in a photo. Points seen from nowhere lie
// inside another part, and need not be drawn at all.

/** `n` directions, evenly around a ball. */
const around = (n) =>
  Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n;
    const turn = i * Math.PI * (3 - Math.sqrt(5));
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(turn) * r, y, Math.sin(turn) * r];
  });
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));

/** points: [x, y, z] each; directions: which way the surface faces there; triangles: three points each; casts: for each
 *  triangle, whether it takes light from others.
 *  Gives open (0 to 1 for each point) and seen (for each triangle, whether any of it shows from anywhere). */
export function lookAround({ points, directions, triangles, casts }, { sides = 400, size = 512 } = {}) {
  const reach = Math.max(...points.map((p) => Math.hypot(...p))) * 1.01;
  const near = 0.012; // a point this little behind the surface still counts as on it
  const got = new Float64Array(points.length);
  const possible = new Float64Array(points.length);
  const seen = new Uint8Array(triangles.length);
  const depth = new Float32Array(size * size); // how near the nearest triangle is, in each pixel
  const solid = new Float32Array(size * size); // the same, of those that cast a shade
  const who = new Int32Array(size * size);
  for (const eye of around(sides)) {
    const right = unit(cross(Math.abs(eye[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], eye));
    const up = cross(eye, right);
    const pixel = (v) => ((v / reach + 1) / 2) * (size - 1);
    const flat = points.map((p) => [pixel(dot(p, right)), pixel(dot(p, up)), dot(p, eye)]);
    depth.fill(-Infinity);
    solid.fill(-Infinity);
    who.fill(-1);
    triangles.forEach((corners, t) =>
      fill(
        corners.map((i) => flat[i]),
        t,
      ),
    );
    for (const t of who) if (t >= 0) seen[t] = 1;
    points.forEach((_, i) => {
      const facing = dot(directions[i], eye);
      if (facing <= 0) return;
      possible[i] += facing;
      const [x, y, z] = flat[i];
      if (z + near > solid[Math.round(y) * size + Math.round(x)]) got[i] += facing;
    });
  }
  return { open: Array.from(got, (value, i) => (possible[i] ? value / possible[i] : 0)), seen };

  /** Draws one triangle into depth, solid and who, where nothing nearer is. */
  function fill([a, b, c], t) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (!area) return;
    const [left, right] = [Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0])];
    const [low, high] = [Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1])];
    for (let y = Math.ceil(low); y <= high; y++)
      for (let x = Math.ceil(left); x <= right; x++) {
        const v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
        const w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const z = a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2]);
        const at = y * size + x;
        if (casts[t] && z > solid[at]) solid[at] = z;
        if (z > depth[at]) {
          depth[at] = z;
          who[at] = t;
        }
      }
  }
}
