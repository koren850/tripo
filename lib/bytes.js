// Photos and map tiles are BLOBs in D1. D1 hands a BLOB to the Function as a JSON list of numbers (one per byte), which
// costs ~4 ms of CPU per 200 KB photo to parse: the free plan allows 10 ms a request. Reading `hex(data)` instead and
// decoding it natively is ~10x cheaper.
export const HEX = "hex(data)";
/** Bytes from the hex text of `SELECT hex(data)`. */
export function fromHex(h) {
  if (typeof Uint8Array.fromHex === "function") return Uint8Array.fromHex(h);
  const out = new Uint8Array(h.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
