// How long a change takes to reach another phone. Prints numbers, checks nothing. By hand: test/local.sh latency
import { done, open, sampleTrip } from "./helpers.mjs";

const t = await sampleTrip(), A = await open(t), B = await open(t, "ben"), rows = [];
await A.live(); await B.live();
for (let i = 0; i < 10; i++) {
  const t0 = Date.now(), { body } = await A.api("PATCH", "doc/places/pastelaria", { notes: `latency ${i}` }), written = Date.now() - t0;
  await B.heard("places", "pastelaria", body.version);
  rows.push({ "answered (ms)": written, "on the other phone (ms, up to 200 too many)": Date.now() - t0 });
}
console.table(rows);
await done();
