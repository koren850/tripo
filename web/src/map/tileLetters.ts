// Which letters the names of a map tile need: "save offline" fetches only the files of those (offlineSave.ts).
//
// A tile is a file in the Mapbox Vector Tile format (https://github.com/mapbox/vector-tile-spec), written as a protobuf: a
// row of fields, each with a number that says what it is. This reads only as much of it as the names need.

/** The numbers of the fields that are read here, by what they are in. */
const TILE = { layer: 3 };
const LAYER = { feature: 2, key: 3, value: 4 };
const FEATURE = { tags: 2 };
const VALUE = { text: 1 };
/** How a field's content is written: the last three bits of what stands before it. */
const WIRE = { varint: 0, eightBytes: 1, withLength: 2, fourBytes: 5 };
/** A part of a file: from (included) and to (not included). */
type Part = [from: number, to: number];

/** Reads numbers one after the other. A "varint" has 7 bits in each byte, the lowest first; the top bit says that more
 *  follow. */
function reader(bytes: Uint8Array, from: number) {
  const at = { pos: from, varint };
  function varint() {
    let value = 0;
    let factor = 1;
    let byte;
    do {
      byte = bytes[at.pos++];
      value += (byte & 127) * factor;
      factor *= 128;
    } while (byte & 128);
    return value;
  }
  return at;
}
/** The fields in a part of a file that have a length (texts, and things made of fields): their number, and where their
 *  content is. The others are skipped. */
function* fields(bytes: Uint8Array, [from, to]: Part = [0, bytes.length]): Generator<[number: number, content: Part]> {
  const read = reader(bytes, from);
  while (read.pos < to) {
    const tag = read.varint();
    const number = Math.floor(tag / 8);
    const wire = tag & 7;
    if (wire === WIRE.varint) read.varint();
    else if (wire === WIRE.eightBytes) read.pos += 8;
    else if (wire === WIRE.fourBytes) read.pos += 4;
    else if (wire === WIRE.withLength) {
      const length = read.varint();
      const start = read.pos;
      yield [number, [start, start + length]];
      read.pos = start + length;
    } else return; // damaged
  }
}

// Scripts MapLibre draws with the phone's own font (Chinese, Japanese, Korean; Indic and South-East Asian): no files.
const PHONE_FONT =
  /[\u0900-\u109f\u1100-\u11ff\u1700-\u17ff\u1900-\u194f\u19e0-\u1aaf\u1b00-\u1c4f\u2e80-\ua4cf\ua800-\ud7ff\uf900-\ufaff\ufe10-\ufe4f\uff00-\uffef]/;
const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u0870-\u08ff]/;
/** Adds the blocks of 256 letters that `text` is drawn with. */
export function letterBlocks(text: string, blocks: Set<number>) {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 65536 && !PHONE_FONT.test(ch)) blocks.add(cp >> 8);
  }
  // Arabic letters are drawn in the shape they take in the word, and those shapes are letters of their own, in two blocks.
  if (ARABIC.test(text)) blocks.add(0xfb).add(0xfe);
}
/** Where a tile has the names in a language: it knows no regions ("pt-BR" is "name:pt"). */
export const nameKey = (lang: string) => `name:${lang.split("-")[0]}`;
/** Adds the letter blocks of the names a map in `lang` shows. A tile has names in some 80 languages: reading them all asked
 *  for nearly every alphabet there is (over 50 MB), so only the keys that are shown count (nameIn in source.ts). */
export function scanTile(buf: ArrayBuffer, blocks: Set<number>, lang: string) {
  const bytes = new Uint8Array(buf);
  const decoder = new TextDecoder();
  const textAt = ([from, to]: Part) => decoder.decode(bytes.subarray(from, to));
  const shown = new Set(["name", "name:latin", nameKey(lang), "ref"]);
  for (const [number, layer] of fields(bytes)) {
    if (number !== TILE.layer) continue;

    // 1. What the layer holds. Its features don't write out their keys and values, but say which of these two lists it is.
    const keys: string[] = [];
    const values: Part[] = [];
    const features: Part[] = [];
    for (const [part, content] of fields(bytes, layer)) {
      if (part === LAYER.feature) features.push(content);
      else if (part === LAYER.key) keys.push(textAt(content));
      else if (part === LAYER.value) values.push(content);
    }
    if (!keys.some((key) => shown.has(key))) continue;

    // 2. Which values are names that are shown. A feature's tags are pairs of numbers: a key's and a value's place in
    // those lists.
    const names = new Set<number>();
    for (const feature of features)
      for (const [part, [from, to]] of fields(bytes, feature)) {
        if (part !== FEATURE.tags) continue;
        const read = reader(bytes, from);
        while (read.pos < to) {
          const key = read.varint();
          const value = read.varint();
          if (shown.has(keys[key])) names.add(value);
        }
      }

    // 3. The letters of those.
    for (const name of names)
      if (values[name])
        for (const [part, content] of fields(bytes, values[name]))
          if (part === VALUE.text) letterBlocks(textAt(content), blocks);
  }
}
