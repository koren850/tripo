// A small XML reader for the files of maps (KML, GPX), which works without a browser's DOM. It knows no entities of a
// file's own and fetches nothing, so a file can't do anything but be read. Names of tags and attributes come without their
// namespace and in small letters: <gx:Track> is "track".

/** One tag of a file. text: what stands directly in it, all in one. */
export type Tag = { tag: string; attributes: Record<string, string>; children: Tag[]; text: string };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** &amp;, &#233; and &#xe9; as the letters they stand for. An unknown name stays as it is; a number that is no letter goes. */
export const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,6});/gi, (all, entity: string) => {
    if (entity[0] !== "#") return NAMED[entity.toLowerCase()] ?? all;
    const code = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    const isLetter = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
    return isLetter ? String.fromCodePoint(code) : "";
  });

/** The pieces a file is made of, in the order they are tried. (What is never closed goes on to the end, so that no file
 *  makes this look through the rest again and again.) Comments, <?…?> and <!…> have no group: they are skipped. */
const PIECES = new RegExp(
  [
    /<!--[\s\S]*?(?:-->|$)/, // a comment
    /<!\[CDATA\[(?<raw>[\s\S]*?)(?:\]\]>|$)/, // text as it is
    /<\?[\s\S]*?(?:\?>|$)/, // <?xml …?>
    /<![^>]*(?:>|$)/, // <!DOCTYPE …>
    /<\/(?<closes>[^\s<>]+)\s*>/, // </name>
    /<(?<opens>[^\s/<>]+)(?=[\s/>])(?<rest>(?:"[^"<]*"|'[^'<]*'|[^<>"'])*)>/, // <name attribute="…"> or <name/>
    /(?<text>[^<]+)/,
  ]
    .map((piece) => piece.source)
    .join("|"),
  "g",
);
/** name="…", or a name alone, which is passed over. */
const ATTRIBUTE = /([^\s="']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const localName = (name: string) => name.slice(name.indexOf(":") + 1).toLowerCase();

/** Reads a file into a tag without a name that holds everything. null: its end is missing. */
export function readXml(source: string): Tag | null {
  const root: Tag = { tag: "", attributes: {}, children: [], text: "" };
  const open = [root]; // from the outermost to the one we are in
  for (const { groups } of source.matchAll(PIECES)) {
    const { raw, closes, opens, rest, text } = groups!;
    const inside = open[open.length - 1];
    if (raw !== undefined) inside.text += raw;
    else if (text !== undefined) inside.text += decode(text);
    else if (closes) {
      // Closes the ones left open in it too. One that closes nothing is ignored.
      const at = open.map((x) => x.tag).lastIndexOf(localName(closes));
      if (at > 0) open.length = at;
    } else if (opens) {
      const tag: Tag = { tag: localName(opens), attributes: {}, children: [], text: "" };
      for (const [, name, inDouble, inSingle] of rest.matchAll(ATTRIBUTE))
        if ((inDouble ?? inSingle) !== undefined) tag.attributes[localName(name)] = decode(inDouble ?? inSingle);
      inside.children.push(tag);
      if (!rest.endsWith("/")) open.push(tag);
    }
  }
  return open.length > 1 ? null : root;
}

/** The first tag of this name directly in another. */
export const child = (parent: Tag | undefined, name: string) => parent?.children.find((x) => x.tag === name);
/** Its text, or "". */
export const textOf = (parent: Tag | undefined, name: string) => child(parent, name)?.text.trim() || "";
/** Every tag of this name below another (not inside one of the same name). */
export function* allBelow(parent: Tag, name: string): Generator<Tag> {
  for (const x of parent.children)
    if (x.tag === name) yield x;
    else yield* allBelow(x, name);
}
/** Whether there is one. */
export const hasBelow = (parent: Tag, name: string) => !allBelow(parent, name).next().done;
