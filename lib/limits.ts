// Every size, number and time that is limited, and the errors the server answers with. Listed in docs/CONTRACTS.md,
// "Limits", and docs/API.md, "Errors".
import type { Failure } from "./types.ts";

/** Every size, number and time that is limited, for the Worker, the app and the scripts. */
export const LIMITS = {
  tripBytes: 750 * 1024 * 1024, // photos, history and documents together (507 quota). Cloudflare: 1 GB in one object on the free plan
  versions: [10, 3], // of each document, the newest that stay when a full trip drops old ones: at first, and at least
  docChars: 200_000, // one document as JSON, in characters (413)
  requestBytes: 250_000, // one doc request body (413)
  photoBytes: 1_800_000,
  thumbBytes: 200_000,
  opDays: 30, // how long an x-op-id is remembered (sent again, it changes nothing), and a photo that nothing uses is kept
  devices: { min: 1, max: 5, default: 3 },
  inviteDays: { min: 1, max: 30, default: 7 }, // how long an invitation or a group link works; the choices shown are DAYS in ui/people/ui.tsx
  challengeMs: 5 * 60_000, // a passkey challenge: single use
  freshMs: 5 * 60_000, // how long a passkey check counts for the actions that ask for it again (isFresh)
  importMs: 60 * 60_000, // the one-trip credential for scripts/import-trip.mjs
  idleDays: 0, // a trip without config.idleDays: devices are never signed out for being idle
  comment: 1000, // one comment on a place
  note: 80, // the note on a meet pin
  number: 1e12, // history ids and versions in an archive: far above any real one, far below where counting gets inexact
};
/** The code of "Add a phone". No 0, 1, I and O: they are easily mixed up. */
export const CODE = {
  length: 8,
  ttlMs: 10 * 60_000,
  alphabet: "23456789ABCDEFGHJKLMNPQRSTUVWXYZ",
};

/** Error code → HTTP status. The body is {error, message?, current?}. */
export const ERRORS: Record<string, number> = {
  invalid_field: 400,
  invalid_config: 400,
  invalid_argument: 400,
  bad_path: 400,
  unauthorized: 401,
  read_only: 403,
  owner_only: 403,
  bad_origin: 403,
  passkey_needed: 403,
  forbidden: 403,
  not_found: 404,
  exists: 409,
  conflict: 409,
  trip_deleted: 410,
  too_large: 413,
  rate_limited: 429,
  quota: 507,
};
/** An error result, as write() returns it and routes send it: a Failure. */
export const fail = (error: string, message?: string, more?: Record<string, unknown>): Failure => ({
  error,
  status: ERRORS[error] || 400,
  ...(message ? { message } : {}),
  ...more,
});
