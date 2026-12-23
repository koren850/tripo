// Shared helpers for the maintenance scripts: talk to a trip's connector (so changes are logged as the assistant's), and
// sign in as a person (for the few owner-only endpoints). Token files hold one token; their contents are never printed.
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(file, "utf8").trim();

/** call(tool, args) → the tool's result (parsed JSON when it is JSON). Throws on any error. note: gets what the connector
 *  says about a result (its version, whether there is more), which comes apart from it. */
export function connector(base, tokenFile, { note = (/** @type {string} */ text) => {} } = {}) {
  // A token "<tripId>~<secret>" goes in a header, so that it stays out of addresses and logs. (Older sites only know it in the address.)
  const token = read(tokenFile), bearer = token.includes("~"), site = base.replace(/\/$/, "");
  const url = bearer ? `${site}/mcp` : `${site}/mcp/${token}`;
  const headers = { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${token}` } : {}) };
  let id = 0;
  return async function call(name, args = {}) {
    const r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) });
    const j = await r.json().catch(() => ({}));
    const txt = j.result?.content?.[0]?.text || JSON.stringify(j.error || j);
    if (!r.ok || j.error || j.result?.isError) throw new Error(`${name} ${JSON.stringify(args).slice(0, 80)}: ${txt.slice(0, 300)}`);
    for (const more of j.result?.content?.slice(1) || []) if (more.type === "text") note(more.text);
    try { return JSON.parse(txt); } catch { return txt; }
  };
}

/** Every place the filters find: list_places page by page. (Older sites answer with all of them at once.) */
export async function listAll(call, args = {}) {
  const places = [];
  for (let cursor; ;) {
    const r = await call("list_places", { ...args, ...(cursor ? { cursor } : {}) });
    places.push(...r.places);
    if (!r.next) return places;
    cursor = r.next;
  }
}

/** The sign-in token in a file: .tokens-<trip>.json ({token: name}; OWNER=<name> picks one), a .links-<trip> file or a
 *  link (…/join/<token>), or a bare token. */
export function tokenFrom(file) {
  const txt = read(file);
  try { const o = JSON.parse(txt); if (o && typeof o === "object") return Object.keys(o).find((k) => !process.env.OWNER || o[k] === process.env.OWNER); } catch {}
  const m = txt.match(/\/join\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : txt;
}
/** Sign in with a personal link → headers for API calls as that person. Sign the device out afterwards (signOut). */
export async function signIn(base, linkFile) {
  const r = await fetch(`${base.replace(/\/$/, "")}/join/${tokenFrom(linkFile)}`, { redirect: "manual" });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  if (!cookie.startsWith("pt=")) throw new Error("couldn't sign in with that link");
  return { cookie, "content-type": "application/json", origin: base.replace(/\/$/, "") };
}

/** Sign out the device signIn() made (call when the script is done). */
export const signOut = (base, headers) => fetch(`${base.replace(/\/$/, "")}/api/me`, { method: "DELETE", headers }).catch(() => {});

/** Run fn over items, n at a time. */
export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}
