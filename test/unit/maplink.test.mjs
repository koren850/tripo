// Pasted map links (real link shapes, invented places): node --test test/unit/maplink.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { pinFromLink, isLink } from "../../lib/maplink.ts";

const pin = (lat, lng) => ({ lat, lng });
const G = "https://www.google.com/maps";

test("a place link: the place's pin (!3d!4d), not the screen centre (@)", () => {
  assert.deepEqual(
    pinFromLink(
      `${G}/place/Cafe+Exemplo/@38.7000000,-9.1500000,17z/data=!3m1!4b1!4m6!3m5!1s0xd19000000000001:0x1!8m2!3d38.7101234!4d-9.1402345!16s%2Fg%2F11abc?entry=ttu`,
    ),
    pin(38.7101234, -9.1402345),
  );
});
test("!3d!4d wins over q=, and q= over @", () => {
  assert.deepEqual(pinFromLink(`${G}?q=38.1111,-9.1111&data=!3d38.2222!4d-9.2222`), pin(38.2222, -9.2222));
  assert.deepEqual(pinFromLink(`${G}/@38.3333,-9.3333,15z?q=38.1111,-9.1111`), pin(38.1111, -9.1111));
});
test("several !3d!4d pairs: the last one", () => {
  assert.deepEqual(pinFromLink(`${G}/place/x/data=!4m10!3d38.1!4d-9.1!4m2!3d38.2!4d-9.2`), pin(38.2, -9.2));
});
test("q=, query=, ll= and destination=, plain or encoded", () => {
  assert.deepEqual(pinFromLink("https://maps.google.com/?q=38.7101,-9.1402"), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink("https://maps.google.com/maps?q=loc:38.7101,-9.1402&z=17"), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink(`${G}/search/?api=1&query=38.7101%2C-9.1402`), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink(`${G}/dir/?api=1&destination=38.7101%2C%20-9.1402`), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink("https://maps.apple.com/?ll=38.7101,-9.1402&q=Pin"), pin(38.7101, -9.1402));
});
test("a q= value may carry a label, and whole degrees count when nothing else follows", () => {
  assert.deepEqual(pinFromLink("https://maps.google.com/?q=38.7101,-9.1402+(Cafe+Exemplo)"), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink("https://maps.google.com/?q=38.7101,-9.1402%20%28Cafe%29"), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink("https://maps.google.com/?q=7,8"), pin(7, 8));
});
test("@ when it is all there is", () => {
  assert.deepEqual(pinFromLink(`${G}/@38.7101,-9.1402,17z`), pin(38.7101, -9.1402));
});
test("coordinates in the path, or typed on their own", () => {
  assert.deepEqual(pinFromLink(`${G}/search/38.710100,+-9.140200?entry=tts`), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink("38.71010, -9.14020"), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink("-33.85680 151.21530"), pin(-33.8568, 151.2153));
});
test("a point in the path wins over the screen centre; in directions, the last stop", () => {
  assert.deepEqual(pinFromLink(`${G}/search/38.71,+-9.14/@38.72,-9.15,17z`), pin(38.71, -9.14));
  assert.deepEqual(pinFromLink(`${G}/place/38.7101,-9.1402/@38.72,-9.15,17z/data=!3m1`), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink(`${G}/dir/38.5,-9.5/38.7101,-9.1402/@38.6,-9.3,12z/data=!4m2`), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink(`${G}/dir//38.7101%2C-9.1402/@38.6,-9.3,12z`), pin(38.7101, -9.1402));
  assert.deepEqual(pinFromLink(`${G}/dir/38.5,-9.5/Cafe+Exemplo/@38.7,-9.1,12z`), pin(38.7, -9.1)); // never the start
});
test("directions to a place that only has a name: never where they start, or a stop on the way", () => {
  for (const s of [
    `${G}/dir/?api=1&origin=38.51234,-9.51234&destination=Cafe+Exemplo`,
    `${G}/dir/?api=1&destination=Cafe+Exemplo&waypoints=38.51234%2C-9.51234`,
    `${G}/dir/38.51234,-9.51234/Cafe+Exemplo/`,
    "https://maps.google.com/?saddr=38.51234,-9.51234&daddr=Cafe+Exemplo",
  ])
    assert.equal(pinFromLink(s), null, s);
  assert.deepEqual(
    pinFromLink("https://maps.google.com/?saddr=38.51234,-9.51234&daddr=38.71,-9.14"),
    pin(38.71, -9.14),
  );
});
test("southern and eastern hemispheres", () => {
  assert.deepEqual(pinFromLink(`${G}/place/x/data=!3d-33.8568!4d151.2153`), pin(-33.8568, 151.2153));
});
test("no pin", () => {
  for (const s of [
    "",
    "Cafe Exemplo",
    "https://maps.app.goo.gl/AbCdEf123456",
    `${G}/search/?api=1&query=Cafe%20Exemplo%2C%20Rua%2010`,
    "https://maps.google.com/?cid=12345678901234567890",
    "https://maps.google.com/?q=200.5,500.5",
    "Room 12, 3 nights",
    `${G}/search/?api=1&query=12%2C%205th%20Avenue%2C%20Town`,
    "https://maps.google.com/?q=7,+8+May+Square",
  ])
    assert.equal(pinFromLink(s), null, s);
});
test("links are told apart from other text", () => {
  assert.ok(isLink("https://maps.app.goo.gl/AbCdEf"));
  assert.ok(isLink("Cafe Exemplo\nmaps.app.goo.gl/AbCdEf"));
  assert.ok(!isLink("38.71"));
  assert.ok(!isLink("Rua Exemplo 10"));
});
