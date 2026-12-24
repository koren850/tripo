// Writes the toy's shape for the app: the other side of web/src/ui/home/toy/mesh.ts, which says how the file looks.
import { FINE } from "../../web/src/ui/home/toy/mesh.ts";

/** A direction as two whole numbers (`direction` in mesh.ts turns them back). */
export function flatten([x, y, z]) {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let [a, b] = [x / sum, y / sum];
  if (z < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
  return [Math.round(a * FINE), Math.round(b * FINE)];
}

/** The bytes, before compressing. positions: whole numbers, three for each point; directions: [x, y, z] for each point;
 *  open: 0 to 255 for each point; indices: every point is used, for the first time in the order of the points;
 *  parts: how many triangles of each colour. */
export function writeMesh({ positions, directions, open, indices, parts }) {
  const bytes = [...Buffer.from("TOY1")];
  const count = (value) => {
    for (; value > 127; value >>>= 7) bytes.push((value & 127) | 128);
    bytes.push(value);
  };
  const row = (values) => {
    let last = 0;
    for (const value of values) {
      const step = value - last;
      count(step < 0 ? -step * 2 - 1 : step * 2);
      last = value;
    }
  };
  count(directions.length);
  count(parts.length);
  parts.forEach(count);
  for (let axis = 0; axis < 3; axis++) row(directions.map((_, i) => positions[i * 3 + axis]));
  const flat = directions.map(flatten);
  row(flat.map(([a]) => a));
  row(flat.map(([, b]) => b));
  row(open);
  let next = 0;
  for (const point of indices) {
    if (point > next) throw new Error("the points are not in the order of their first use");
    count(next - point);
    if (point === next) next++;
  }
  if (next !== directions.length) throw new Error("some points are never used");
  return Uint8Array.from(bytes);
}
