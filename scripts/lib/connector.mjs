// Talk to a trip's connector from a script (scripts/mcp.mjs), so that changes are checked, and logged as the assistant's.
// The token file holds one token; its contents are never printed.
import { readFileSync } from "node:fs";

/** The file may hold the token, or the whole connector address the app shows (…/mcp/<token>). */
const read = (file) => readFileSync(file, "utf8").trim().replace(/^.*\/mcp\//, "");

/** call(tool, args) → the tool's result (parsed JSON when it is JSON). Throws on any error. */
export function connector(base, tokenFile) {
  // In a header, so that the token stays out of addresses and logs.
  const url = `${base.replace(/\/$/, "")}/mcp`, headers = { "content-type": "application/json", authorization: `Bearer ${read(tokenFile)}` };
  let id = 0;
  return async function call(name, args = {}) {
    const r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) });
    const j = await r.json().catch(() => ({}));
    const txt = j.result?.content?.[0]?.text || JSON.stringify(j.error || j);
    if (!r.ok || j.error || j.result?.isError) throw new Error(`${name} ${JSON.stringify(args).slice(0, 80)}: ${txt.slice(0, 300)}`);
    try { return JSON.parse(txt); } catch { return txt; }
  };
}
