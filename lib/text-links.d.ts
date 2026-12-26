// Types for lib/text-links.js (used by the app).
/** One line, in pieces. href: an http(s) address or tel:; none: plain text. */
export function linkParts(line: string): { text: string; href?: string }[];
/** The lines of a text that aren't empty. gap: an empty one stood before it. */
export function linesOf(text: string): { line: string; gap: boolean }[];
