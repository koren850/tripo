// Looking for words in a column, whatever their capitals: for the history of a trip and the lists of the host.

/** What to look for in a text that went through SQLite's lower(), which only changes A to Z: "кафе" is also "Кафе" and
 *  "КАФЕ". */
function spellings(words: string) {
  const small = words.toLowerCase();
  const start = (text: string, pattern: RegExp) => text.replace(pattern, (letter: string) => letter.toUpperCase());
  const all = [words, small, start(small, /^\p{L}/u), start(small, /(?<![\p{L}\p{M}])\p{L}/gu), words.toUpperCase()];
  return [...new Set(all.map((text) => text.replace(/[A-Z]+/g, (letters: string) => letters.toLowerCase())))];
}

/** The condition that one of these columns has the words, and its values. (instr, not LIKE: Cloudflare allows 50 bytes in a
 *  LIKE pattern.) */
export function saysIn(columns: string[], words: string): { sql: string; values: string[] } {
  const spelled = spellings(words);
  const has = (column: string) => spelled.map(() => `instr(lower(${column}), ?) > 0`).join(" OR ");
  return { sql: `(${columns.map(has).join(" OR ")})`, values: columns.flatMap(() => spelled) };
}
