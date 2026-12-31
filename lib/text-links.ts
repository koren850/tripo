// The addresses and phone numbers in a text that people wrote (notes, tips, the trip info), found so that a screen can make
// links of them. Only http, https and tel ever come out. Nothing here makes HTML: the answer is pieces of the text.

/** Between the digits of a number with a plus: one space, dot, dash or slash. */
const GAP = "[ \\u00a0\\u202f.\\-/]";
// An address, or a number that looks like one to call: +39 055 123 456 · 01 42 68 53 00 · 021 555 0123 · (415) 555-0123 ·
// 415-555-0123. Without a plus only these shapes: a date, a price or opening hours must not become a call.
const FIND = new RegExp(
  [
    '(https?:\\/\\/[^\\s<>"。，、；！？」）]+)',
    `(\\+\\d(?:${GAP}?\\(?\\d\\)?){6,14}(?![\\d:])` +
      "|(?:0\\d(?:[ .-]\\d\\d){4}|0\\d{9,10}|0\\d{1,4}[ -]\\d{3,4}[ -]?\\d{3,4}" +
      "|\\(\\d{2,5}\\)[ -]?\\d{3,4}[ -]?\\d{3,4}|[2-9]\\d\\d([ -])\\d{3}\\3\\d{4})(?![ .-]?\\d|:))",
  ].join("|"),
  "gi",
);
/** What stands before a number that is part of something else: a word, a date, a decimal. */
const GOES_ON = /[\p{L}\p{N}_+/#-]$|\d[.,]$/u;

/** Numbers in the shape of a phone number that are none: "+38.71110" on a map, and the hours "0930 1200 1430". */
const NO_PHONE = /^(\+\d{1,3}\.\d{4,}|([01]\d|2[0-3])[0-5]\d( ([01]\d|2[0-3])[0-5]\d)+)$/;

/** An address without the full stop or bracket of the sentence around it. */
function trimmed(url: string) {
  // How many of each bracket close nothing in it. (Counted once: an address can be as long as the text.)
  const lonely: Record<string, number> = { ")": 0, "]": 0 };
  for (const sign of url) {
    if (sign === "(") lonely[")"]--;
    else if (sign === "[") lonely["]"]--;
    else if (sign in lonely) lonely[sign]++;
  }
  let end = url.length;
  for (; end > 0; end--) {
    const last = url[end - 1];
    if (lonely[last] > 0) lonely[last]--;
    else if (!/[.,;:!?'"*»”’…]/.test(last)) break;
  }
  return url.slice(0, end);
}
/** Whether it leads where it seems to: "https://bank.example@other.example" doesn't. */
export function isHonest(url: string) {
  try {
    const { hostname, username, password } = new URL(url);
    return !!hostname && !username && !password;
  } catch {
    return false;
  }
}
const isWeb = (found: string) => /^https?:/i.test(found);

/** One line, in pieces: plain text, and what leads somewhere. Put together again they are the line. */
export function linkParts(line: string): { text: string; href?: string }[] {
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
    } else if (!NO_PHONE.test(found) && !GOES_ON.test(line.slice(Math.max(0, index - 2), index))) {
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
export function linesOf(text: string): { line: string; gap: boolean }[] {
  const lines = [];
  let gap = false;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line) lines.push({ line, gap: gap && lines.length > 0 });
    gap = !line;
  }
  return lines;
}
