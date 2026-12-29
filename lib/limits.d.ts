// Types for lib/limits.js.
import type { Failure } from "./schema.js";

/** Every size, number and time that is limited, for the Worker, the app and the scripts. Listed in docs/CONTRACTS.md, "Limits". */
export const LIMITS: {
  tripBytes: number;
  versions: number[];
  docChars: number;
  requestBytes: number;
  photoBytes: number;
  thumbBytes: number;
  opDays: number;
  devices: { min: number; max: number; default: number };
  inviteDays: { min: number; max: number; default: number };
  challengeMs: number;
  freshMs: number;
  importMs: number;
  idleDays: number;
  comment: number;
  note: number;
  number: number;
};
/** The code of "Add a phone". */
export const CODE: { length: number; ttlMs: number; alphabet: string };
/** Error code → HTTP status. */
export const ERRORS: Record<string, number>;
/** An error result, as write() returns it and routes send it. */
export function fail(error: string, message?: string, more?: Record<string, unknown>): Failure;
