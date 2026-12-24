// The QR code of an invitation (web/src/ui/people/qr.ts). The fingerprints are of codes that an independent reader
// (Apple's Core Image) read back correctly; that same run read 46 lengths from 1 to 666 bytes, versions 1 to 20.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { qr } from "../../web/src/ui/people/qr.ts";

const text = (n) => ("https://maps.example.org/join/ab~" + "xY_-9".repeat(200)).slice(0, n);
const print = (rows) =>
  createHash("sha256")
    .update(rows.map((r) => r.map(Number).join("")).join("\n"))
    .digest("hex")
    .slice(0, 16);

test("codes that were read back stay the same", () => {
  for (const [n, size, want] of [
    [8, 21, "768268440545cbd8"],
    [99, 41, "3a06fe39d803de71"],
    [120, 45, "4140b3841a05c12a"],
    [652, 97, "6a271d8563e3e847"],
  ]) {
    const rows = qr(text(n));
    assert.equal(rows.length, size, `${n} bytes`);
    assert.equal(print(rows), want, `${n} bytes`);
  }
});
test("a text that is too long is refused", () => {
  assert.equal(qr(text(666)).length, 97);
  assert.throws(() => qr(text(667)), RangeError);
});
