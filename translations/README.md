# Ready-made translations

The app speaks English. A trip can add any other language, and these files save the work for four of them: what a
trip hasn't translated itself, the app takes from here. Each phone fetches only the file of its own language, and keeps it for use offline.

| File | Language | State |
|---|---|---|
| `he.json` | עברית (Hebrew) | **Made by a machine. Not yet read by a native speaker.** |
| `ru.json` | Русский (Russian) | **Made by a machine. Not yet read by a native speaker.** |
| `sk.json` | Slovenčina (Slovak) | **Made by a machine. Not yet read by a native speaker.** |
| `uk.json` | Українська (Ukrainian) | **Made by a machine. Not yet read by a native speaker.** |

If you speak one of them, reading it through and sending corrections is a real help
([CONTRIBUTING.md](../CONTRIBUTING.md)). Say in the pull request what you read, and change the state above.

**Use one.** Add the language to the trip (Settings → Languages, with its code): that is all. What you translate there goes before
these texts. A trip can also have its own copy of them, to be independent of later changes here. That needs an assistant that may change settings and translations
([docs/OPERATIONS.md](../docs/OPERATIONS.md#an-assistant-claude)), whose address you save in a file outside this folder:
```sh
node scripts/translations.mjs --batch sk > /tmp/sk-jobs.json
node scripts/mcp.mjs https://<your site> ~/lisbon-token --batch /tmp/sk-jobs.json
```
Each person then chooses the language under **Trip info**.

**After a change of the app's texts:**
```sh
npm run build && node scripts/translations.mjs     # what is missing, and what is no longer used
```
A file is `{ "name": "<the language in itself>", "strings": { "<English>": "<translation>" } }`. Keep `{placeholders}` as they
are. A text with `|` lists the plural forms of the language in the order zero, one, two, few, many, other (only those
it has: Hebrew one, two, other; Russian one, few, many, other).
In a right-to-left language, start a text that begins with a placeholder with `\u200f` when it stands alone (Hebrew: `{kind} שלנו`): a
Latin word at its start would otherwise turn its order around.
