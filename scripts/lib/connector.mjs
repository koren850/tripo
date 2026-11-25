// Shared helpers for the maintenance scripts: talk to a trip's Claude connector (so changes are logged as Claude), and
// sign in as a person (for the few owner-only endpoints). Token files hold one token; their contents are never printed.
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(file, "utf8").trim();

/** call(tool, args) → the tool's result (parsed JSON when it is JSON). Throws on any error. */
export function connector(base, tokenFile) {
  const url = `${base.replace(/\/$/, "")}/mcp/${read(tokenFile)}`;
  let id = 0;
  return async function call(name, args = {}) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) });
    const j = await r.json().catch(() => ({}));
    const txt = j.result?.content?.[0]?.text || JSON.stringify(j.error || j);
    if (!r.ok || j.error || j.result?.isError) throw new Error(`${name} ${JSON.stringify(args).slice(0, 80)}: ${txt.slice(0, 300)}`);
    try { return JSON.parse(txt); } catch { return txt; }
  };
}

/** Sign in with a personal link → headers for API calls as that person. Sign the device out afterwards (People screen). */
export async function signIn(base, linkFile) {
  const r = await fetch(`${base.replace(/\/$/, "")}/join/${read(linkFile)}`, { redirect: "manual" });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  if (!cookie.startsWith("pt=")) throw new Error("couldn't sign in with that link");
  return { cookie, "content-type": "application/json" };
}

/** Sign out the device signIn() made (call when the script is done). */
export const signOut = (base, headers) => fetch(`${base.replace(/\/$/, "")}/api/me`, { method: "DELETE", headers }).catch(() => {});

/** Run fn over items, n at a time. */
export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}
