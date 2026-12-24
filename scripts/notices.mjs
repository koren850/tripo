#!/usr/bin/env node
// THIRD-PARTY-NOTICES.md: everything others made that is part of the app, with their licences. Run it after changing a
// dependency (test/unit/public.test.mjs says when it is out of date):   node scripts/notices.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const json = (path) => JSON.parse(readFileSync(at(path), "utf8"));
/** The packages `npm ci --omit=dev` installs, with what they bring along. */
export const shipped = () =>
  Object.entries(json("package-lock.json").packages)
    .filter(([path, p]) => path && !p.dev && !p.devOptional && !p.optional)
    .map(([path, p]) => ({
      path,
      name: path.replace(/^.*node_modules\//, ""),
      version: p.version,
      licence: p.license || json(`${path}/package.json`).license,
    }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
/** The ways a package.json writes the address of its repository, and what makes each a link. Applied in this order. */
const TO_LINK = [
  [/^git\+/, ""],
  [/^git:\/\//, "https://"],
  [/^(git\+)?ssh:\/\/git@/, "https://"],
  [/^git@github\.com:/, "https://github.com/"],
  [/^github:/, "https://github.com/"],
  [/^([\w-]+\/[\w.-]+)$/, "https://github.com/$1"], // only owner/name
  [/\.git$/, ""],
];
/** The page of a package's source code, or "". path: its folder in node_modules. */
function sourceLink(path) {
  const { repository } = json(`${path}/package.json`);
  const written = typeof repository === "string" ? repository : repository?.url || "";
  return TO_LINK.reduce((address, [pattern, by]) => address.replace(pattern, by), written);
}
/** Published without a licence file: what its page says. */
const NO_FILE = {
  "murmurhash-js":
    "MIT License. Copyright (c) 2011 Gary Court. JavaScript implementation of MurmurHash by Gary Court, packaged by Mikola Lysenko.",
};

/** Every licence text once, with the names of the packages it belongs to. */
function licenceTexts(list) {
  const texts = new Map();
  for (const p of list) {
    const file = readdirSync(at(p.path)).find((f) => /^(licen[cs]e|copying)/i.test(f));
    if (!file && !NO_FILE[p.name]) throw new Error(`${p.name} has no licence file: look it up and add it to NO_FILE`);
    const text = file
      ? readFileSync(at(`${p.path}/${file}`), "utf8")
          .replace(/\r/g, "")
          .replace(/[ \t]+$/gm, "")
          .trim()
      : NO_FILE[p.name];
    texts.set(text, [...(texts.get(text) || []), p.name]);
  }
  return texts;
}

/** The whole page. */
function build() {
  const list = shipped();
  const texts = licenceTexts(list);
  return `# Third-party notices

Tripopotamus itself is licensed under the [GNU Affero General Public License, version 3](LICENSE). It is built with the work
of others, listed here with their licences. This file is made by \`node scripts/notices.mjs\`.

## Map and search (services, not part of this repository)
| What | From | Terms |
|---|---|---|
| Map data | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | Open Database License (ODbL) 1.0 |
| How the map data is arranged | © [OpenMapTiles](https://www.openmaptiles.org/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for the design of the schema, BSD 3-Clause for its code; needs the credit shown on the map |
| Map tiles, letters and icons | [OpenFreeMap](https://openfreemap.org) | [its terms](https://openfreemap.org/tos/): among others, at most 3,000 tiles and 50 MB per offline download |
| Place search | [Photon](https://photon.komoot.io), run by komoot, with OpenStreetMap's data | fair use only; extensive use is throttled |

The credit on the map must stay visible. Saved offline maps are parts of the same data, under the same licence.

## Map styles (in \`web/src/map/styles/\`)
\`liberty.json\` and \`fiord.json\` are [OpenFreeMap's styles](https://github.com/hyperknot/openfreemap-styles) (MIT), unchanged. They come from
[OSM Liberty](https://github.com/maputnik/osm-liberty), itself from OSM Bright and Mapbox Open Styles, and from
[Fiord Color](https://github.com/openmaptiles/fiord-color-gl-style) by OpenMapTiles: code BSD 3-Clause, design
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app changes colours and labels when it loads them (\`web/src/map/source.ts\`).

## Letters and drawings
| What | Where | Licence |
|---|---|---|
| Inter | the app's text | SIL Open Font License 1.1 (text below) |
| Bricolage Grotesque | the app's headings | SIL Open Font License 1.1 (text below) |
| Fredoka, © 2016 [The Fredoka Project Authors](https://github.com/hafontia/Fredoka-One) | the word "Tripopotamus" in \`docs/brand/lockup*.svg\`, \`static/word.svg\` and \`social.png\`, as drawn outlines (the font itself is not included) | SIL Open Font License 1.1 |
| The cog icon | \`web/src/ui/icons.tsx\` | shape from [Lucide](https://lucide.dev), ISC License, © Lucide Contributors |

The hippo Tripo, the logo and the other icons were made for this project.

## Packages in the app and the Worker
What \`npm ci --omit=dev\` installs. Not all of it ends up in what is delivered: the build leaves out what isn't used.

| Package | Version | Licence |
|---|---|---|
${list
  .map((p) => {
    const link = sourceLink(p.path);
    return `| ${link ? `[${p.name}](${link})` : p.name} | ${p.version} | ${p.licence} |`;
  })
  .join("\n")}

## Licence texts
${[...texts].map(([text, names]) => `### ${names.join(", ")}\n\n\`\`\`text\n${text}\n\`\`\`\n`).join("\n")}`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(at("THIRD-PARTY-NOTICES.md"), build());
  console.log("THIRD-PARTY-NOTICES.md written");
}
