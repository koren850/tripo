# Ready-made translations

The app speaks English and the fourteen languages of these files: everyone chooses theirs, in every trip. A trip can add
these and any other language as its own, to have its places translated too, or other words for the app: what a trip
hasn't translated itself, the app takes from here. Each phone fetches only the file of its own language, and keeps it
for use offline.

| File | Language | State |
|---|---|---|
| `ar.json` | العربية (Arabic) | **Made by a machine. Not yet read by a native speaker.** |
| `bn.json` | বাংলা (Bengali) | **Made by a machine. Not yet read by a native speaker.** |
| `de.json` | Deutsch (German) | **Made by a machine. Not yet read by a native speaker.** |
| `es.json` | Español (Spanish) | **Made by a machine. Not yet read by a native speaker.** |
| `fr.json` | Français (French) | **Made by a machine. Not yet read by a native speaker.** |
| `he.json` | עברית (Hebrew) | **Made by a machine. Not yet read by a native speaker.** |
| `hi.json` | हिन्दी (Hindi) | **Made by a machine. Not yet read by a native speaker.** |
| `id.json` | Bahasa Indonesia (Indonesian) | **Made by a machine. Not yet read by a native speaker.** |
| `pt.json` | Português (Portuguese, as in Brazil) | **Made by a machine. Not yet read by a native speaker.** |
| `ru.json` | Русский (Russian) | **Made by a machine. Not yet read by a native speaker.** |
| `sk.json` | Slovenčina (Slovak) | **Made by a machine. Not yet read by a native speaker.** |
| `uk.json` | Українська (Ukrainian) | **Made by a machine. Not yet read by a native speaker.** |
| `ur.json` | اردو (Urdu) | **Made by a machine. Not yet read by a native speaker.** |
| `zh.json` | 简体中文 (Chinese, simplified) | **Made by a machine. Not yet read by a native speaker.** |

If you speak one of them, reading it through and sending corrections is a real help
([CONTRIBUTING.md](../CONTRIBUTING.md)). Say in the pull request what you read, and change the state above.

**Use one.** Choose it under **People**: that is all. For places in that language too, add it to the trip (Settings →
Languages → Add). What you translate there goes before
these texts. A trip can also have its own copy of them, to be independent of later changes here. That needs an assistant that may change settings and translations
([docs/OPERATIONS.md](../docs/OPERATIONS.md#an-assistant-claude)), whose address you save in a file outside this folder:
```sh
node scripts/translations.mjs --batch sk > /tmp/sk-jobs.json
node scripts/mcp.mjs https://<your site> ~/lisbon-token --batch /tmp/sk-jobs.json
```

**After a change of the app's texts:**
```sh
npm run build && node scripts/translations.mjs     # what is missing in each file, and what is no longer used
node scripts/translations.mjs --missing es          # those texts, ready to fill in
```
Every file has the same texts: `npm test` names the ones that a file lacks when another has them. Until a text is translated
the app shows it in English.

**A new language** is one more file here with its row in the table above, its code in `inLanguage` (`worker/home-page.js`) and
the number on the home page (`lib/home.js`): `npm test` says when one of them is forgotten.

A file is `{ "name": "<the language in itself>", "strings": { "<English>": "<translation>" } }`. Keep `{placeholders}` as they
are. A text with `|` lists the plural forms of the language in the order zero, one, two, few, many, other (only those
it has: Hindi one, other; Hebrew one, two, other; Spanish one, many, other; Russian one, few, many, other; Chinese only other).
In a right-to-left language, start a text that begins with a placeholder with `\u200f` when it stands alone (Hebrew: `{kind} שלנו`): a
Latin word at its start would otherwise turn its order around.
