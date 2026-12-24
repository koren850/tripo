// A QR code of a short text (a link), made on the phone: an invitation must not be sent to a QR service. Byte mode, error
// correction M, versions 1 to 20 (up to 666 bytes). ISO/IEC 18004.
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
const LEVEL_M = 0;

/** Modules for data and error correction: everything but the fixed patterns. */
function dataModules(v: number) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}
const dataBytes = (v: number) => (dataModules(v) >> 3) - ECC_PER_BLOCK[v] * BLOCKS[v];

/* Reed-Solomon over GF(256), polynomial 0x11d */
function mul(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function divisor(degree: number) {
  const r = new Uint8Array(degree);
  r[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = mul(root, 2))
    for (let j = 0; j < degree; j++) {
      r[j] = mul(r[j], root);
      if (j + 1 < degree) r[j] ^= r[j + 1];
    }
  return r;
}
function remainder(data: Uint8Array, div: Uint8Array) {
  const r = new Uint8Array(div.length);
  for (const b of data) {
    const f = b ^ r[0];
    r.copyWithin(0, 1);
    r[r.length - 1] = 0;
    for (let i = 0; i < r.length; i++) r[i] ^= mul(div[i], f);
  }
  return r;
}

function codewords(bytes: Uint8Array, v: number) {
  const data = new Uint8Array(dataBytes(v));
  let bit = 0;
  const put = (value: number, n: number) => {
    for (let i = n - 1; i >= 0; i--, bit++) data[bit >> 3] |= ((value >>> i) & 1) << (7 - (bit & 7));
  };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  for (let i = Math.ceil(bit / 8), pad = 0xec; i < data.length; i++, pad ^= 0xec ^ 0x11) data[i] = pad; // the 4 bits left in the last byte are the end mark
  // Into blocks, each with its error correction, then taken in turns.
  const blocks = BLOCKS[v];
  const ecc = ECC_PER_BLOCK[v];
  const all = dataModules(v) >> 3;
  const short = blocks - (all % blocks);
  const size = Math.floor(all / blocks) - ecc;
  const div = divisor(ecc);
  const parts: { d: Uint8Array; e: Uint8Array }[] = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    const n = size + (i < short ? 0 : 1);
    const d = data.subarray(at, at + n);
    at += n;
    parts.push({ d, e: remainder(d, div) });
  }
  const out: number[] = [];
  for (let i = 0; i <= size; i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]);
  for (let i = 0; i < ecc; i++) for (const p of parts) out.push(p.e[i]);
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Rows of modules, true = dark, without the white edge a QR code needs (4 modules). */
export function qr(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v <= 20 && dataBytes(v) < bytes.length + (v < 10 ? 2 : 3)) v++; // 12 or 20 bits before the text
  if (v > 20) throw new RangeError("too long for a QR code");
  const size = v * 4 + 17;
  const on: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed: boolean[][] = on.map((r) => [...r]);
  const set = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && y >= 0 && x < size && y < size) {
      on[y][x] = dark;
      fixed[y][x] = true;
    }
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const d = Math.max(Math.abs(x), Math.abs(y));
        set(cx + x, cy + y, d !== 2 && d !== 4);
      }
  if (v >= 2) {
    const n = Math.floor(v / 7) + 2;
    const step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    const at = [6];
    for (let p = size - 7; at.length < n; p -= step) at.splice(1, 0, p);
    at.forEach((cx, i) =>
      at.forEach((cy, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return; // the three corners
        for (let y = -2; y <= 2; y++)
          for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
      }),
    );
  }
  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const bits = (v << 12) | r;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  const format = (mask: number) => {
    const d = (LEVEL_M << 3) | mask;
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((d << 10) | r) ^ 0x5412;
    const dark = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, dark(i));
    set(8, 7, dark(6));
    set(8, 8, dark(7));
    set(7, 8, dark(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, dark(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, dark(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, dark(i));
    set(8, size - 8, true);
  };
  format(0);

  const words = codewords(bytes, v);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
        if (!fixed[y][x] && i < words.length * 8) {
          on[y][x] = ((words[i >> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
  }
  // The mask that leaves the fewest confusing patterns.
  const flip = (m: number) => {
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[m](x, y)) on[y][x] = !on[y][x];
  };
  let best = 0;
  let least = Infinity;
  for (let m = 0; m < 8; m++) {
    flip(m);
    format(m);
    const p = penalty(on);
    if (p < least) {
      least = p;
      best = m;
    }
    flip(m);
  }
  flip(best);
  format(best);
  return on;
}

function penalty(m: boolean[][]) {
  const n = m.length;
  let p = 0;
  let dark = 0;
  for (const at of [(a: number, b: number) => m[a][b], (a: number, b: number) => m[b][a]])
    for (let a = 0; a < n; a++) {
      let run = 1;
      let line = at(a, 0) ? "1" : "0";
      for (let b = 1; b <= n; b++) {
        if (b < n) line += at(a, b) ? "1" : "0";
        if (b < n && at(a, b) === at(a, b - 1)) {
          run++;
          continue;
        }
        if (run >= 5) p += run - 2;
        run = 1;
      }
      for (const like of ["10111010000", "00001011101"])
        for (let i = line.indexOf(like); i >= 0; i = line.indexOf(like, i + 1)) p += 40;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
  return p + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}
