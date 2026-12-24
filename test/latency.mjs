// How long a change takes to reach another phone. Prints numbers, checks nothing. By hand: test/local.sh latency
import { done, open, sampleTrip } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
const B = await open(t, "ben");
const rows = [];
await A.live();
await B.live();
for (let i = 0; i < 10; i++) {
  const t0 = Date.now();
  const { body } = await A.api("PATCH", "doc/places/pastelaria", { notes: `latency ${i}` });
  const written = Date.now() - t0;
  await B.heard("places", "pastelaria", body.version);
  rows.push({ "answered (ms)": written, "on the other phone (ms, up to 200 too many)": Date.now() - t0 });
}
console.table(rows);
await done();
