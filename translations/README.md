# Ready-made translations

The app speaks English. A trip can add any other language, and these files save the work for three of them.

| File | Language | State |
|---|---|---|
| `ru.json` | Русский (Russian) | **Made by a machine. Not yet read by a native speaker.** |
| `sk.json` | Slovenčina (Slovak) | **Made by a machine. Not yet read by a native speaker.** |
| `uk.json` | Українська (Ukrainian) | **Made by a machine. Not yet read by a native speaker.** |

If you speak one of them, reading it through and sending corrections is a real help
([CONTRIBUTING.md](../CONTRIBUTING.md)). Say in the pull request what you read, and change the state above.

**Put one into a trip.** The trip needs an assistant that may change settings and translations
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
are. A text with `|` lists the plural forms of the language in the order one, few, many, other (only those it has).
