// Types for lib/shared.js, which passes on what these files hold.
export * from "./languages.js";
export * from "./trip-config.js";
export * from "./categories.js";
/** Whether it is a real calendar date, "YYYY-MM-DD" (2026-02-30 is not). */
export function isDate(s: unknown): boolean;
