// Call a trip's connector from the command line, so maintenance edits are checked and logged like any other.
// The token file holds a connector token, made by the trip's owner in the app.
//   node scripts/mcp.mjs <base-url> <token-file> <tool> ['<json args>']
//   node scripts/mcp.mjs <base-url> <token-file> --batch <file.json>    (file: [{tool, args}, …]; runs in order)
//   node scripts/mcp.mjs <base-url> <token-file> --places ['<filters>']    every place, all pages of list_places
import { readFileSync } from "node:fs";
import { connector, listAll } from "./lib/connector.mjs";

const [base, tokenFile, tool, arg] = process.argv.slice(2);
const call = connector(base, tokenFile, {
  // on stderr: the result alone goes to stdout
  note: (text) => {
    if (tool !== "--batch") console.error(text);
  },
});
const show = (v) => (typeof v === "string" ? v : JSON.stringify(v, null, 1));
if (tool === "--batch") {
  let ok = 0;
  let fail = 0;
  for (const job of JSON.parse(readFileSync(arg, "utf8"))) {
    try {
      await call(job.tool, job.args);
      ok++;
    } catch (e) {
      fail++;
      console.error(e.message);
    }
  }
  console.log(`${ok} ok, ${fail} failed`);
  process.exit(fail ? 1 : 0);
} else if (tool === "--places") console.log(show(await listAll(call, JSON.parse(arg || "{}"))));
else console.log(show(await call(tool, JSON.parse(arg || "{}"))));
