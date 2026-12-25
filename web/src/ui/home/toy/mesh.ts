// The shape of the 3D toy, as it travels: toy.bin, made by scripts/toy/make.mjs. This file reads it, and says how it is
// written (scripts/toy/pack.mjs writes it).
//
// The whole is compressed (deflate), which works best on many small numbers that look alike. So every number is written
// as the difference to the one before it in the same row, small ones in one byte:
//   "TOY1"
//   how many points; how many colours; for each colour, how many triangles
//   x of every point, then every y, every z             whole numbers, STEPS to one unit of the model
//   the direction of the surface at every point         two numbers, see `direction`
//   how open every point is (0 a deep corner, 255 free)  for the soft shade between the parts
//   the three corners of every triangle                  see `corners`

/** Positions are whole numbers, this many to one unit; the toy is about 1.6 units wide. */
export const STEPS = 2000;
/** The two numbers of a direction go from -FINE to FINE. */
export const FINE = 511;
const MAGIC = [0x54, 0x4f, 0x59, 0x31]; // "TOY1"

/** The shape, as the graphics chip takes it. */
export type Mesh = {
  /** Four numbers for each point: x, y and z in STEPS, and how open it is, 0 to 255. */
  points: Int16Array;
  /** Four for each point: the direction the surface faces there, each part from -32767 to 32767, and a 0 (graphics chips
   *  want them in fours). */
  normals: Int16Array;
  /** Three points for each triangle; the triangles of one colour follow each other. */
  indices: Uint16Array;
  /** For each colour (red, yellow, white, black), how many triangles. */
  parts: number[];
};

/** Two numbers back into a direction. They are the direction's place on an unfolded octahedron: the upper half is the
 *  inner diamond of a square, the lower half its four corners. */
export function direction(a: number, b: number): [number, number, number] {
  let x = a / FINE;
  let y = b / FINE;
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) {
    const flat = x;
    x = (1 - Math.abs(y)) * (flat < 0 ? -1 : 1);
    y = (1 - Math.abs(flat)) * (y < 0 ? -1 : 1);
  }
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** Reads toy.bin once it is no longer compressed. Throws when it is something else. */
export function readMesh(bytes: Uint8Array): Mesh {
  if (MAGIC.some((byte, i) => bytes[i] !== byte)) throw new Error("not the toy");
  let at = MAGIC.length;
  /** A whole number from 0 up: seven bits in each byte, the eighth says that more follow. */
  const count = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      if (at >= bytes.length) throw new Error("the toy is cut off");
      const byte = bytes[at++];
      value |= (byte & 127) << shift;
      if (byte < 128) return value;
    }
  };
  /** One that may be below 0: written as 0, -1, 1, -2, 2 … */
  const signed = () => {
    const value = count();
    return value & 1 ? -(value + 1) / 2 : value / 2;
  };
  /** `length` numbers, each written as the difference to the one before. */
  const row = (length: number) => {
    let last = 0;
    return Array.from({ length }, () => (last += signed()));
  };

  const size = count();
  const parts = Array.from({ length: count() }, count);

  const points = new Int16Array(size * 4);
  const normals = new Int16Array(size * 4);
  const axes = [row(size), row(size), row(size)];
  const [first, second] = [row(size), row(size)];
  const open = row(size);
  for (let i = 0; i < size; i++) {
    points.set([axes[0][i], axes[1][i], axes[2][i], open[i]], i * 4);
    normals.set(
      direction(first[i], second[i]).map((part) => Math.round(part * 32767)),
      i * 4,
    );
  }

  // corners: a point is used for the first time in the order of the points. So 0 means "the next new one", and any other
  // number how far back from there: small numbers, because neighbours are used close to each other.
  const indices = new Uint16Array(parts.reduce((sum, n) => sum + n, 0) * 3);
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    const back = count();
    indices[i] = next - back;
    if (!back) next++;
  }
  if (next !== size || at !== bytes.length) throw new Error("the toy is damaged");
  return { points, normals, indices, parts };
}
