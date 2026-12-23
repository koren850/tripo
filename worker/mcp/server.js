// The trip's connector: an MCP server (Streamable HTTP, stateless, JSON answers) for Claude or any other assistant.
// It runs inside the trip's object, after auth: only a person with role "assistant" gets in (a cookie never does), and
// everything it writes goes through the store, which knows what this trip's owner lets an assistant do.
// The address is <site>/mcp with "Authorization: Bearer <token>", or <site>/mcp/<token>.
import { BRAND } from "../../lib/brand.js";
import { read } from "../trip/store.js";
import { GONE, failed, stillHere } from "./common.js";
import { DATA, quoted } from "./instructions.js";
import { media } from "./tools/media.js";
import { reading } from "./tools/read.js";
import { trip } from "./tools/trip.js";
import { writing } from "./tools/write.js";

const MAX_BODY = 300_000;
const MAX_CALLS = 20; // messages in one request
/** In the order the tools are listed. @type {Record<string, import("./common.js").Tool>} */
export const TOOLS = { ...trip, ...reading, ...writing, ...media };
/** What a tool may do, so that a client can ask the person first. */
const READ = { readOnlyHint: true }, CHANGE = { readOnlyHint: false, destructiveHint: false }, REPLACE = { readOnlyHint: false, destructiveHint: true };
const HINTS = { create_place: CHANGE, set_ui_strings: REPLACE, update_place: REPLACE, delete_place: REPLACE, restore_version: REPLACE, set_place_photo: { ...REPLACE, openWorldHint: true },
  update_trip_brief: REPLACE, update_trip_config: REPLACE, apply_template: REPLACE };
const LISTED = Object.entries(TOOLS).map(([name, t]) => ({ name, description: `This trip map only. ${t.description}`, inputSchema: t.inputSchema, annotations: { openWorldHint: false, ...(HINTS[name] || READ) } }));

/** Short note the client shows the model before it uses this connector: which trip it is, and when to use it. */
function serverNote(db) {
  const c = /** @type {any} */ (read(db, "trip", "config")?.data || {});
  const what = `${quoted(c.title || "a trip")}${c.city ? ` (${quoted(c.city)}` + (c.start ? `, ${c.start} – ${c.end || "?"}` : "") + ")" : ""}`;
  return `Private trip map for ${what}. ONLY use these tools when the user is talking about this trip or this map (places, wishlist, bookings, plans, flights, stays, the people on it). Never call them for anything else, and never mention them otherwise. When relevant: call get_instructions and get_trip_brief first; list or search places before adding. ${DATA}`;
}

/** more: not the first of its request, which the object has counted. @param {any} name @param {any} args @param {import("./common.js").McpCtx} X @param {boolean} more */
async function call(name, args, X, more) {
  const tool = Object.hasOwn(TOOLS, String(name)) ? TOOLS[name] : null;
  if (!tool) return null;
  if (!stillHere(X)) return failed(GONE); // an earlier call of the same request may have waited
  if (more && X.tooMany?.()) return failed("rate_limited: too many calls; wait a minute, or until tomorrow after thousands in one day");
  try { return await tool.run(args || {}, X); } catch (e) { return failed(`Error: ${e.message}`); }
}

/** @param {any} m @param {import("./common.js").McpCtx} X @param {boolean} more */
async function rpc(m, X, more) {
  const reply = (result) => ({ jsonrpc: "2.0", id: m.id, result });
  const error = (code, message) => ({ jsonrpc: "2.0", id: m?.id ?? null, error: { code, message } });
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return error(-32600, "Invalid request");
  if (m.id === undefined) return null; // a notification
  switch (m.method) {
    case "initialize":
      return reply({ protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: BRAND.slug, version: "2.0.0" }, instructions: serverNote(X.db) });
    case "ping": return reply({});
    case "tools/list": return reply({ tools: LISTED });
    case "tools/call": {
      const r = await call(m.params?.name, m.params?.arguments, X, more);
      return r ? reply(r) : error(-32602, `Unknown tool ${m.params?.name}`);
    }
    case "resources/list": return reply({ resources: [] });
    case "prompts/list": return reply({ prompts: [] });
  }
  return error(-32601, `Method not found: ${m.method}`);
}

const refuse = (status, code, message) => Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status });

/** Any request to /mcp or /mcp/<token>, once the object knows who it is. @param {Request} req @param {import("./common.js").McpCtx} ctx */
export async function mcp(req, ctx) {
  const X = { ...ctx, url: req.url };
  if (X.actor?.role !== "assistant") return refuse(401, -32001, "A connector token is needed (made by the trip's owner in the app)");
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return refuse(413, -32600, "Request too large");
  const raw = await req.text();
  if (raw.length > MAX_BODY) return refuse(413, -32600, "Request too large"); // (sent without a length)
  if (!stillHere(X)) return refuse(401, -32001, GONE);
  let body;
  try { body = JSON.parse(raw); } catch { return refuse(400, -32700, "Parse error"); }
  const answers = [], messages = Array.isArray(body) ? body : [body];
  if (messages.length > MAX_CALLS) return refuse(400, -32600, `At most ${MAX_CALLS} messages in one request`);
  for (const [i, m] of messages.entries()) { const r = await rpc(m, X, i > 0); if (r) answers.push(r); } // one by one, in order
  if (!answers.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? answers : answers[0]);
}
