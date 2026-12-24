// Makes web/src/ui/home/toy/toy.bin, the 3D Tripo of the home page, from the full model (64,000 triangles, 1.2 MB). Only
// needed when the model changes. The model isn't in the repository; whoever has it runs:
//   npm install --no-save meshoptimizer@1.3.0
//   node scripts/toy/make.mjs <tripo-toy.glb> [how far the surface may move, in units of the model: 0.0015]
//   npm ci      (which takes meshoptimizer away again)
// MESHOPT may instead point to a folder where meshoptimizer is installed.
//
// 1. Each part is made of fewer triangles, as long as the surface moves by less than a pixel on the screen.
// 2. What lies hidden inside another part is left out (light.mjs), and each point learns how open it is.
// 3. Points are put in the order they are used, rounded, and written small (pack.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";
import { STEPS, readMesh } from "../../web/src/ui/home/toy/mesh.ts";
import { lookAround } from "./light.mjs";
import { writeMesh } from "./pack.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** The order of the colours in the file; web/src/ui/home/toy/draw.ts paints them. */
const COLOURS = ["red", "yellow", "white", "black"];
/** The big parts, which take light from others. The face lies flat on them: its shade would need many more triangles. */
const CASTS = ["head", "muzzle", "ears", "headband", "headband_pad", "ear_cups", "ear_cushions"];

const [file, distance = "0.0015"] = process.argv.slice(2);
if (!file) {
  console.error("node scripts/toy/make.mjs <tripo-toy.glb> [distance]");
  process.exit(1);
}
const tools = createRequire(join(resolve(process.env.MESHOPT || ROOT), "package.json"));
const { MeshoptSimplifier, MeshoptEncoder } = await import(pathToFileURL(tools.resolve("meshoptimizer")).href);
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

/** The parts of a .glb: {casts, colour, positions, normals, indices}. Only what this model uses: no transforms, no textures. */
function readGlb(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const data = bytes.subarray(28 + jsonLength);
  const values = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index];
    const Type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[componentType];
    const start = (gltf.bufferViews[bufferView].byteOffset || 0) + byteOffset;
    const length = count * (type === "VEC3" ? 3 : 1);
    return new Type(Uint8Array.from(data.subarray(start, start + length * Type.BYTES_PER_ELEMENT)).buffer);
  };
  return gltf.meshes.flatMap((mesh) =>
    mesh.primitives.map((p) => ({
      casts: CASTS.includes(mesh.name),
      colour: COLOURS.indexOf(gltf.materials[p.material].name),
      positions: values(p.attributes.POSITION),
      normals: values(p.attributes.NORMAL),
      indices: Uint32Array.from(values(p.indices)),
    })),
  );
}
/** Fewer triangles for one part. The directions count too, so that the shine stays smooth. */
const simplify = ({ indices, positions, normals }) =>
  MeshoptSimplifier.simplifyWithAttributes(
    indices,
    positions,
    3,
    normals,
    3,
    [0.012, 0.012, 0.012],
    null,
    0,
    Number(distance),
    ["ErrorAbsolute"],
  )[0];
const threes = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => [...flat.slice(i * 3, i * 3 + 3)]);

const parts = readGlb(readFileSync(file)).sort((a, b) => a.colour - b.colour);
const before = parts.reduce((sum, p) => sum + p.indices.length / 3, 0);

// All parts together, each triangle with its colour.
const all = { points: [], directions: [], triangles: [], colours: [], casts: [] };
for (const part of parts) {
  const from = all.points.length;
  all.points.push(...threes(part.positions));
  all.directions.push(...threes(part.normals));
  for (const corners of threes(simplify(part))) {
    all.triangles.push(corners.map((i) => i + from));
    all.colours.push(part.colour);
    all.casts.push(part.casts);
  }
}
const { open, seen } = lookAround(all);
const kept = all.triangles.map((corners, t) => ({ corners, colour: all.colours[t] }));
const shown = kept.filter((_, t) => seen[t]);

// A hidden corner of a triangle that shows has no light of its own. It takes that of its neighbours, or its darkness would
// reach far out over the triangle.
const light = open.slice();
for (let waiting = true; waiting;) {
  const from = new Map();
  for (const { corners } of shown)
    for (const i of corners)
      if (!light[i]) from.set(i, [...(from.get(i) || []), ...corners.map((c) => light[c]).filter(Boolean)]);
  waiting = false;
  for (const [i, near] of from)
    if (near.length) {
      light[i] = near.reduce((a, b) => a + b, 0) / near.length;
      waiting = true;
    }
}

// Inside each colour the triangles in the order that is quickest to draw, then the points in the order of their use.
const order = [];
const place = new Map();
const indices = [];
const counts = COLOURS.map((_, colour) => {
  const flat = Uint32Array.from(shown.filter((s) => s.colour === colour).flatMap((s) => s.corners));
  const [remap] = MeshoptEncoder.reorderMesh(flat, true, true); // (flat now holds the new numbers)
  const back = new Map();
  remap.forEach((now, was) => now !== 0xffffffff && back.set(now, was));
  for (const now of flat) {
    const point = back.get(now);
    if (!place.has(point)) place.set(point, order.push(point) - 1);
    indices.push(place.get(point));
  }
  return flat.length / 3;
});
const bytes = writeMesh({
  positions: order.flatMap((i) => all.points[i].map((v) => Math.round(v * STEPS))),
  directions: order.map((i) => all.directions[i]),
  open: order.map((i) => Math.round(light[i] * 255)),
  indices,
  parts: counts,
});
readMesh(bytes); // throws if the app couldn't read it
const small = deflateRawSync(bytes, { level: 9 });
writeFileSync(join(ROOT, "web/src/ui/home/toy/toy.bin"), small);
console.log(
  `${before} triangles, now ${indices.length / 3} (${counts.join(", ")}), ${order.length} points, ${bytes.length} bytes, ${small.length} compressed`,
);
