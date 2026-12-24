// Small helpers that lib/ and the Worker share, each written once. Nothing of a browser or of Node belongs here.

/** One day in milliseconds. */
export const DAY_MS = 86_400_000;

/** Whether it is an object with keys: not null, not a list. */
export const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

/** Whether two values differ, compared as JSON. A missing value is the same as null. */
export const differs = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

/** Bytes as hex. @param {Uint8Array} bytes */
export const toHex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
