// The addresses and phone numbers in a text that people wrote (notes, tips, the trip info), found so that a screen can make
// links of them. Only http, https and tel ever come out. Nothing here makes HTML: the answer is pieces of the text.
// Types: lib/text-links.d.ts.

/** Between the digits of a phone number: one space, dot, dash or slash. */
const GAP = "[ \\u00a0\\u202f.\\-/]";
// An address, or a number that looks like one to call: +39 055 123 456 · 01 42 68 53 00 · 021 555 0123 · (415) 555-0123 ·
// 415-555-0123. Without a plus only these shapes: a date, a price or opening hours must not become a call.
const FIND = new RegExp(
  [
    '(https?:\\/\\/[^\\s<>"。，、；！？」）]+)',
    `(\\+\\d(?:${GAP}?\\(?\\d\\)?){6,14}(?![\\d:])` +
      "|(?:0\\d(?:[ .-]\\d\\d){4}|0\\d{9,10}|0\\d{1,4}[ /-]\\d{3,4}[ -]?\\d{3,4}" +
      "|\\(\\d{2,5}\\)[ -]?\\d{3,4}[ -]?\\d{3,4}|\\d{3}([ -])\\d{3}\\3\\d{4})(?![ .-]?\\d|:))",
  ].join("|"),
  "gi",
);
/** What stands before a number that is part of something else: a word, a date, a decimal. */
const GOES_ON = /[\p{L}\p{N}_+/#-]$|\d[.,]$/u;

/** An address without the full stop or bracket of the sentence around it. */
function trimmed(url) {
  let kept = url;
  for (;;) {
    const last = kept.at(-1);
    const open = { ")": "(", "]": "[" }[last];
    const lonely = open && kept.split(last).length > kept.split(open).length;
    if (!lonely && !/[.,;:!?'"*»”’…]/.test(last)) return kept;
    kept = kept.slice(0, -1);
  }
}
/** Whether it leads where it seems to: "https://bank.example@other.example" doesn't. */
function isHonest(url) {
  try {
    const { hostname, username, password } = new URL(url);
    return !!hostname && !username && !password;
  } catch {
    return false;
  }
}
const isWeb = (found) => /^https?:/i.test(found);

/** One line, in pieces: plain text, and what leads somewhere. Put together again they are the line. */
export function linkParts(line) {
  const parts = [];
  let last = 0;
  for (const match of line.matchAll(FIND)) {
    const [found] = match;
    const { index } = match;
    let text = found;
    let href = "";
    if (isWeb(found)) {
      text = trimmed(found);
      if (isHonest(text)) href = text;
    } else if (!GOES_ON.test(line.slice(0, index))) {
      text = found.replace(/ \d$/, ""); // ("+39 055 123456 2 people": the 2 is not part of it)
      href = `tel:${text.replace("(0)", "").replace(/[^\d+]/g, "")}`; // ("+44 (0)20 …": from abroad without the 0)
    }
    if (!href) continue;
    if (index > last) parts.push({ text: line.slice(last, index) });
    parts.push({ text, href });
    last = index + text.length;
  }
  if (last < line.length) parts.push({ text: line.slice(last) });
  return parts;
}

/** The lines of a text that aren't empty. gap: an empty one stood before it. */
export function linesOf(text) {
  const lines = [];
  let gap = false;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line) lines.push({ line, gap: gap && lines.length > 0 });
    gap = !line;
  }
  return lines;
}
