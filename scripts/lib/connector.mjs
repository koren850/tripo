// Talk to a trip's connector from a script (scripts/mcp.mjs), so that changes are checked, and logged as the assistant's.
// The token file holds one token; its contents are never printed.
import { readFileSync } from "node:fs";

/** The file may hold the token, or the whole connector address the app shows (…/mcp/<token>). */
const read = (file) =>
  readFileSync(file, "utf8")
    .trim()
    .replace(/^.*\/mcp\//, "");

/** call(tool, args) → the tool's result (parsed JSON when it is JSON). Throws on any error. note: gets what the connector
 *  says about a result (its version, whether there is more), which comes apart from it. */
export function connector(base, tokenFile, { note = (/** @type {string} */ _text) => {} } = {}) {
  // In a header, so that the token stays out of addresses and logs.
  const url = `${base.replace(/\/$/, "")}/mcp`;
  const headers = { "content-type": "application/json", authorization: `Bearer ${read(tokenFile)}` };
  let id = 0;
  return async function call(name, args = {}) {
    const r = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }),
    });
    const j = await r.json().catch(() => ({}));
    const txt = j.result?.content?.[0]?.text || JSON.stringify(j.error || j);
    if (!r.ok || j.error || j.result?.isError)
      throw new Error(`${name} ${JSON.stringify(args).slice(0, 80)}: ${txt.slice(0, 300)}`);
    for (const more of j.result?.content?.slice(1) || []) if (more.type === "text") note(more.text);
    try {
      return JSON.parse(txt);
    } catch {
      return txt;
    }
  };
}

/** Every place the filters find: list_places page by page. */
export async function listAll(call, args = {}) {
  const places = [];
  for (let cursor; ;) {
    const r = await call("list_places", { ...args, ...(cursor ? { cursor } : {}) });
    places.push(...r.places);
    if (!r.next) return places;
    cursor = r.next;
  }
}
