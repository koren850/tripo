// Types for lib/maplink.js (used by the app).
/** The pin in a pasted map link, or null. */
export function pinFromLink(text: string): { lat: number; lng: number } | null;
/** Whether the pasted text is a link (so a missing pin is worth saying). */
export function isLink(text: string): boolean;
