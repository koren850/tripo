// Small helpers that lib/ and the Worker share, each written once. Nothing of a browser or of Node belongs here.

/** One hour and one day in milliseconds. */
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Whether it is an object with keys: not null, not a list. */
export const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

/** Whether two values differ, compared as JSON. A missing value is the same as null. */
export const differs = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

/** Bytes as hex. @param {Uint8Array} bytes */
export const toHex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** The entries of an object that pass a test. @param {object} object @param {(key: string, value: any) => boolean} test
 *  @returns {Record<string, any>} */
export const pick = (object, test) =>
  Object.fromEntries(Object.entries(object).filter(([key, value]) => test(key, value)));

/** Whether it is a real calendar date, "YYYY-MM-DD" (2026-02-30 is not). @param {any} value */
export const isDate = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !isNaN(Date.parse(value + "T00:00:00Z")) &&
  new Date(value + "T00:00:00Z").toISOString().startsWith(value);

/** Small letters without accents, so that "cafe" is found in "Café". @param {string} text */
export const plainLetters = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** A name as part of an address or an id: "Café Exemplo" → "cafe-exemplo". "" for one in another alphabet.
 *  @param {string} name @param {number} max characters */
export const plainWords = (name, max) =>
  plainLetters(name)
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, max)
    .replace(/^-+|-+$/g, "");
