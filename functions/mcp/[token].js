// Remote MCP server (Streamable HTTP, stateless JSON) so Claude on any device can read and edit the trip data.
// Add in claude.ai → Settings → Connectors → Add custom connector, URL https://<this site>/mcp/<the Claude person's link token>.
// Auth is the token in the path (a person with role "claude" in the people table, checked in _middleware); writes are logged under that name.
import { readDoc, writeDoc, activity, restore } from "../../lib/store.js";
import { instructions } from "../../lib/instructions.js";
import { listPeople } from "../../lib/people.js";
import { uiKeys, setUiStrings } from "../../lib/strings.js";
import { presetConfig } from "../../lib/presets.js";
import { TR_FIELDS, isLangCode, checkTripConfig, tripCategories } from "../../lib/shared.js";
import { countTiles, MAX_OFFLINE_TILES } from "../../lib/tiles.js";

const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const LIST_FIELDS = ["name", "cat", "address", "must", "done", "fav", "book", "booked", "status", "confidence", "by", "tags", "lat", "lng", "guests", "stayType", "from", "to", "sub", "for", "veg", "rating", "crowd", "short", "extra"];

const TOOLS = [
  { name: "get_instructions", description: "This trip map only. How this trip map works: data schema for places and the protocol for adding places. Call this first in a session before writing.",
    inputSchema: { type: "object", properties: {} } },
  { name: "get_trip_brief", description: "This trip map only. Read the trip brief (flights, stays, bookings, taste, to-dos, decisions). Read it before planning anything.",
    inputSchema: { type: "object", properties: {} } },
  { name: "update_trip_brief", description: "This trip map only. Replace the trip brief text (read it first and send the full new text: keep what's there; append or edit), and/or its translations tr: {<language code>: {text}, …} (one entry per language from list_languages). Changing the English text without tr drops the old translations.",
    inputSchema: { type: "object", properties: { text: { type: "string" }, tr: { type: "object" } } } },
  { name: "get_trip_config", description: "This trip map only. The trip's settings: title, city, start/end dates (YYYY-MM-DD), time zone, map area (bounds [[south,west],[north,east]], center {lat,lng}) and the offline map area (offline {bounds, minZoom, maxZoom}: tiles kept on phones; ≤1500 tiles).",
    inputSchema: { type: "object", properties: {} } },
  { name: "update_trip_config", description: "This trip map only. Change some trip settings (others stay; null removes one). Only when the user asks (e.g. setting up a new trip).",
    inputSchema: { type: "object", properties: { title: { type: "string" }, city: { type: "string" }, start: { type: "string" }, end: { type: "string" }, tz: { type: "string" },
      center: { type: "object" }, bounds: { type: "array" }, offline: { type: "object" },
      travel: { type: "string", description: "\"walk\" (default: distances as walking times), \"drive\" (road trips) or \"hike\" (nature trips: just the distance)" }, units: { type: "string", description: "\"km\" (default) or \"mi\"" },
      idleDays: { type: "number", description: "devices unused this many days are signed out (default 30; 0 = never). Only when the owner asks." },
      categories: { type: "object", description: "the trip's changes to the default categories, replaced as a whole: {<key>: {name, about, icon, color \"#rrggbb\", indoor, subs [[key, name, \"in\"|\"out\"]], hideSubs [keys], hidden, tr {<lang>: {name, subs {<key>: name}}}}}; a new key adds a category (needs name). icon: food, sweets, drinks, activity, action, sight, museum, hidden, market, shopping, stay, beach, hike, car, ski, camera, music, tent, boat, heart, star" },
      filters: { type: "array", description: "the trip's own quick filters (up to 12), e.g. [{key: \"xmas\", emoji: \"🎄\", label: \"Christmas\", tags: [\"christmas\"], subs: [\"xmas\"], tr: {he: \"חג המולד\"}}]: a place matches by tag or sub-category" },
      local: { type: "object", description: "title and city per language code: {<code>: {title, city}}, e.g. {ja: {title: \"東京旅行\", city: \"東京\"}}" },
      base: { type: "string", description: "\"city\" (default: the built-in city categories plus the trip's changes) or \"none\" (only the trip's own categories, in their order)" },
      quick: { type: "array", description: "which built-in quick filters to show: any of veg, indoor, free, calm" },
      ideas: { type: "array", description: "search ideas shown under an empty search box, up to 16 [emoji, word] pairs" },
      preset: { type: "string", description: "the template the trip started from (information only; apply_template sets it)" },
      mapStyle: { type: "string", description: "\"streets\" (default) or \"topo\" (contours and trails, for hiking and ski trips). Changing it redraws the map (stored tiles are cleared)." },
      fields: { type: "array", description: "the trip's own place fields (up to 12), replaced as a whole, e.g. [{key: \"km\", label: \"Distance\", type: \"number\", unit: \"km\", cats: [\"trail\"]}, {key: \"level\", label: \"Difficulty\", type: \"choice\", options: [[\"easy\", \"Easy\"], [\"hard\", \"Hard\"]]}]; types number|text|choice|yesno. Places keep values in extra {<key>: value}. A filter can use one: {field: {key: \"km\", max: 8}} or {field: {key: \"level\", eq: \"easy\"}}" } } } },
  { name: "apply_template", description: "This trip map only. Start the trip's categories, sub-categories, quick filters and search ideas from a template: city (the built-in defaults), nature (hiking), road (road trip), beach (beach & family) or ski. It replaces the categories, quick filters, search ideas and place fields, and sets the map style and distances (nature, ski: topo map; city brings back the street map); places keep their category key (an unknown one shows under the first category). Only when the owner asks, usually when setting up a new trip.",
    inputSchema: { type: "object", properties: { name: { type: "string", enum: ["city", "nature", "road", "beach", "ski"] } }, required: ["name"] } },
  { name: "list_languages", description: "This trip map only. The languages this trip's app offers (English is built in), with how much of the app's text each has translated.",
    inputSchema: { type: "object", properties: {} } },
  { name: "get_ui_strings", description: "This trip map only. The app's interface texts for one language: English text → translation. missing:true returns only the English texts not translated yet (translate those, then set_ui_strings). Plural texts are \"one|other\" in English; translate them as the language's plural forms joined by | in Intl.PluralRules order one|few|many|other. Keep {placeholders} exactly.",
    inputSchema: { type: "object", properties: { lang: { type: "string", description: "a language code, e.g. de or pt-BR" }, missing: { type: "boolean" } }, required: ["lang"] } },
  { name: "set_ui_strings", description: "This trip map only. Add or change interface translations for a language (merged into what's there; an empty string removes one). A new language code adds that language to the trip: send its name too (in that language, e.g. \"Deutsch\"). Only when the user asks for a language.",
    inputSchema: { type: "object", properties: { lang: { type: "string" }, name: { type: "string" }, strings: { type: "object" } }, required: ["lang"] } },
  { name: "list_places", description: "This trip map only. List every place with its key fields (id, name, cat, address, must=wishlist, done, fav, book, booked, status, confidence, by, tags, lat, lng). Optional filters.",
    inputSchema: { type: "object", properties: {
      cat: { type: "string", description: "a category key (get_instructions lists this trip's)" },
      untranslated: { type: "string", description: "a language code of this trip (see list_languages): only places missing a translation in that language (for any translated text field)" },
      must: { type: "boolean", description: "Only wishlisted (true) or not (false)" },
      done: { type: "boolean" } } } },
  { name: "search_places", description: "This trip map only. Find places whose name, tags, about, tips, address or note contain all the words in the query.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "get_place", description: "This trip map only. Full data for one place.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "create_place", description: "This trip map only. Add a new place. id = short lowercase slug (letters, digits, dashes). Fails if the id exists. Needs at least name, cat, lat, lng. See get_instructions for all fields.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, place: { type: "object" } }, required: ["id", "place"] } },
  { name: "update_place", description: "This trip map only. Change some fields of a place; other fields stay. Set a field to null to remove it. E.g. {\"must\":true} to wishlist, {\"done\":true} to mark visited.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, fields: { type: "object" } }, required: ["id", "fields"] } },
  { name: "delete_place", description: "This trip map only. Delete a place. Only when one of the travellers asked for it.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "set_place_photo", description: `This trip map only. Give a place a photo: the server downloads the https image (JPEG/PNG/WebP, ≤1.8 MB; prefer freely licensed, e.g. Wikimedia Commons, ~1600px wide or less) and stores it on the site. Without add it becomes the main photo; add:true adds it to the place's gallery (up to 6 photos that show what the place offers: the inside, a dish, the view; one call per photo).`,
    inputSchema: { type: "object", properties: { id: { type: "string" }, url: { type: "string" }, add: { type: "boolean", description: "add to the gallery instead of replacing the main photo" } }, required: ["id", "url"] } },
  { name: "get_history", description: "This trip map only. Every saved version of one place (or the brief: id \"brief\"), newest first, with who changed what. Use the entry number with restore_version.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "restore_version", description: "This trip map only. Put a place (or the brief) back exactly as it was in a history entry (from get_history / get_activity). For a delete entry this undoes the delete. Only when one of the travellers asks.",
    inputSchema: { type: "object", properties: { entry: { type: "number" } }, required: ["entry"] } },
  { name: "get_activity", description: "This trip map only. Recent change log: who (each person, or Claude) changed what and when, newest first.",
    inputSchema: { type: "object", properties: { limit: { type: "number", description: "default 50, max 500" }, who: { type: "string", description: "a person's name as in the app, or Claude" }, place_id: { type: "string" } } } },
];

const text = (v) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }] });
const fail = (msg) => ({ content: [{ type: "text", text: msg }], isError: true });
/** A write's result: an error is reported as one, so Claude sees it failed. */
const done = (r) => (r?.error ? fail(`${r.error}${r.message ? `: ${r.message}` : ""}`) : text(r));

async function allPlaces(env) {
  const { results } = await env.DB.prepare("SELECT id, data FROM docs WHERE col='places' AND deleted=0").all();
  return results.flatMap((r) => { try { return [{ ...JSON.parse(r.data), id: r.id }]; } catch { return []; } });
}
const pick = (p) => Object.fromEntries([["id", p.id], ...LIST_FIELDS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])]);
const plain = (o) => o && typeof o === "object" && !Array.isArray(o);
// Photos must live on this site (privacy: an outside image URL would ping that server from both phones).
const IMG_OK = (v) => v === undefined || v === null || v === "" || (typeof v === "string" && /^asset:[0-9a-f]{32}$/.test(v));
/** A place's gallery: up to MAX_GALLERY more photos besides img. */
const MAX_GALLERY = 6;
const IMGS_OK = (v) => v === undefined || v === null || (Array.isArray(v) && v.length <= MAX_GALLERY && v.every((x) => typeof x === "string" && /^asset:[0-9a-f]{32}$/.test(x)));
const IMG_MSG = `img must be empty or asset:<id>, imgs a list of up to ${MAX_GALLERY} asset:<id>. To add a photo from the web use set_place_photo.`;

/** Download an https image (≤ 1.8 MB), keep it as an uploaded photo, return its asset id. */
async function fetchPhoto(env, url, who) {
  if (!/^https:\/\/[^\s]+$/i.test(url)) throw new Error("photo_url must be https");
  const r = await fetch(url, { headers: { "User-Agent": "trip-map/2.0 (private trip planner)", Accept: "image/*" }, redirect: "follow", cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  const type = (r.headers.get("content-type") || "").split(";")[0];
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) throw new Error(`not a JPEG/PNG/WebP image (${type || "unknown"})`);
  if (Number(r.headers.get("content-length") || 0) > 1_800_000) throw new Error("image is larger than 1.8 MB; find a smaller version (≤1600 px)");
  const used = await env.DB.prepare("SELECT COALESCE(SUM(length(data)), 0) n FROM blobs").first();
  if (used.n >= 240 * 1024 * 1024) throw new Error("the trip's photo space is full (240 MB)");
  const buf = await r.arrayBuffer();
  if (buf.byteLength > 1_800_000) throw new Error("image is larger than 1.8 MB; find a smaller version (≤1600 px)");
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO blobs (id, type, data, created_at) VALUES (?1, ?2, ?3, ?4)").bind(id, type, buf, Date.now()),
    env.DB.prepare("INSERT INTO activity (at, who, action, col, doc_id, name, changes) VALUES (?1, ?2, 'upload', 'blobs', ?3, 'Photo upload', ?4)").bind(Date.now(), who, id, JSON.stringify({ source: [null, url.slice(0, 200)] })),
  ]);
  return id;
}


async function call(env, name, a = {}, X) {
  switch (name) {
    case "get_instructions": {
      const [cfg, people, rows] = await Promise.all([readDoc(env, "trip", "config"), listPeople(env, false), env.DB.prepare("SELECT id, json_extract(data, '$.name') name FROM docs WHERE col = 'i18n' AND deleted = 0").all()]);
      return text(instructions(cfg?.data, people, X.base, [{ code: "en", name: "English" }, ...rows.results.map((r) => ({ code: r.id, name: r.name || r.id }))]));
    }
    case "list_languages": {
      const [keys, rows] = await Promise.all([uiKeys(env), env.DB.prepare("SELECT id, data FROM docs WHERE col = 'i18n' AND deleted = 0").all()]);
      const langs = rows.results.map((r) => { const d = JSON.parse(r.data); const s = d.strings || {}; return { code: r.id, name: d.name, translated: keys.filter((k) => s[k]).length, of: keys.length }; });
      return text({ languages: [{ code: "en", name: "English", builtIn: true }, ...langs] });
    }
    case "get_ui_strings": {
      if (!isLangCode(a.lang)) return fail("lang must be a language code, e.g. de or pt-BR");
      if (a.lang === "en") return fail("English is the app's own language: nothing to translate");
      const d = (await readDoc(env, "i18n", a.lang))?.data || {}, s = d.strings || {};
      if (!a.missing) return text({ lang: a.lang, name: d.name, strings: s });
      return text({ lang: a.lang, missing: (await uiKeys(env)).filter((k) => !s[k]) });
    }
    case "set_ui_strings": {
      const r = await setUiStrings(env, X.who, a, X);
      return r.error ? fail(r.message || r.error) : text(r);
    }
    case "get_trip_config": { const d = await readDoc(env, "trip", "config"); return text(d?.data || {}); }
    case "apply_template": {
      const body = presetConfig(a.name);
      if (!body) return fail("name: city, nature, road, beach or ski");
      const r = await writeDoc(env, X.who, "trip", "config", { ...body, name: "Trip settings" }, "patch", {}, X);
      return r.error ? done(r) : text({ ok: true, template: a.name, categories: Object.keys(tripCategories(r.data)) });
    }
    case "update_trip_config": {
      const { name, tr, ...body } = a; // (not settings)
      if (!Object.keys(body).length) return fail("send one or more settings (see get_trip_config)");
      const bad = checkTripConfig(body);
      if (bad) return fail(bad);
      const r = await writeDoc(env, X.who, "trip", "config", { ...body, name: "Trip settings" }, "patch", {}, X);
      if (r.error || !r.data?.offline) return text(r);
      const n = countTiles(r.data.offline); // tell Claude what the offline area costs each phone (a tile is ~90 KB)
      return text({ ok: true, settings: r.data, offlineTiles: n, offlineMB: Math.round(Math.min(n, MAX_OFFLINE_TILES) * 0.09), note: n > MAX_OFFLINE_TILES ? `the offline area needs ${n} tiles; only the first ${MAX_OFFLINE_TILES} (far-out zooms first) are kept: make it smaller or lower maxZoom` : undefined });
    }
    case "get_trip_brief": { const d = await readDoc(env, "trip", "brief"); return text(d?.data?.text || "(empty)"); }
    case "update_trip_brief":
      if (a.text !== undefined && (typeof a.text !== "string" || !a.text.trim())) return fail("text can't be empty");
      if (a.text === undefined && !a.tr) return fail("send text and/or tr");
      return done(await writeDoc(env, X.who, "trip", "brief", { ...(typeof a.text === "string" ? { text: a.text } : {}), ...(a.tr ? { tr: a.tr } : {}) }, "patch", {}, X));
    case "list_places": {
      let ps = await allPlaces(env);
      if (a.cat) ps = ps.filter((p) => p.cat === a.cat || (a.cat === "stay" && p.cat === "trip"));
      if (a.untranslated) ps = ps.filter((p) => TR_FIELDS.some((f) => p[f] && !p.tr?.[a.untranslated]?.[f]));
      if (typeof a.must === "boolean") ps = ps.filter((p) => !!p.must === a.must);
      if (typeof a.done === "boolean") ps = ps.filter((p) => !!p.done === a.done);
      ps.sort((x, y) => (x.order ?? 1e9) - (y.order ?? 1e9));
      return text({ count: ps.length, places: ps.map(pick) });
    }
    case "search_places": {
      const words = String(a.query || "").toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) return fail("query is required");
      const ps = (await allPlaces(env)).filter((p) => {
        const hay = [p.id, p.name, (Array.isArray(p.tags) ? p.tags : []).join(" "), p.about, p.tips, p.address, p.note].join(" ").toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      return text({ count: ps.length, places: ps.map(pick) });
    }
    case "get_place": { const d = await readDoc(env, "places", String(a.id)); return d ? text({ id: a.id, ...d.data }) : fail(`No place with id "${a.id}"`); }
    case "create_place": {
      if (!ID.test(String(a.id))) return fail("id must be a short lowercase slug (a-z, 0-9, dashes)");
      if (!plain(a.place)) return fail("place must be an object");
      const p = a.place;
      if (!p.name || !p.cat || typeof p.lat !== "number" || typeof p.lng !== "number") return fail("place needs name, cat, lat (number), lng (number)");
      if (await readDoc(env, "places", a.id)) return fail(`"${a.id}" already exists; use update_place`);
      const { results } = await env.DB.prepare("SELECT MAX(CAST(json_extract(data,'$.order') AS REAL)) m FROM docs WHERE col='places'").all();
      if (!IMG_OK(p.img) || !IMGS_OK(p.imgs)) return fail(IMG_MSG);
      const body = { must: false, done: false, fav: false, by: "claude", order: (results[0]?.m || 0) + 1, ...p };
      delete body.updatedBy; delete body.updatedAt;
      return done(await writeDoc(env, X.who, "places", a.id, body, "set", {}, X));
    }
    case "update_place": {
      if (!plain(a.fields)) return fail("fields must be an object");
      if (!(await readDoc(env, "places", String(a.id)))) return fail(`No place with id "${a.id}"`);
      const f = { ...a.fields }; delete f.updatedBy; delete f.updatedAt;
      if (("img" in f && !IMG_OK(f.img)) || ("imgs" in f && !IMGS_OK(f.imgs))) return fail(IMG_MSG);
      return done(await writeDoc(env, X.who, "places", String(a.id), f, "patch", {}, X));
    }
    case "delete_place": {
      if (!(await readDoc(env, "places", String(a.id)))) return fail(`No place with id "${a.id}"`);
      return done(await writeDoc(env, X.who, "places", String(a.id), null, "delete", {}, X));
    }
    case "set_place_photo": {
      const cur = (await readDoc(env, "places", String(a.id)))?.data;
      if (!cur) return fail(`No place with id "${a.id}"`);
      const gallery = Array.isArray(cur.imgs) ? cur.imgs : [];
      const add = a.add === true && !!cur.img; // (a place without a main photo gets this one as its main photo)
      if (add && gallery.length >= MAX_GALLERY) return fail(`The gallery is full (${MAX_GALLERY} photos besides the main one). Remove one first: update_place {fields: {imgs: [...]}}.`);
      try {
        const pid = await fetchPhoto(env, String(a.url || ""), X.who);
        // Added to the gallery in one SQL step, so several photos sent at once all land.
        const r = add ? await writeDoc(env, X.who, "places", String(a.id), {}, "patch", {}, { ...X, append: { field: "imgs", value: "asset:" + pid, max: MAX_GALLERY } })
          : await writeDoc(env, X.who, "places", String(a.id), { img: "asset:" + pid }, "patch", {}, X);
        if (r.error) {
          await env.DB.prepare("DELETE FROM blobs WHERE id = ?1").bind(pid).run().catch(() => {}); // not used: don't keep it
          return fail(r.error === "list_full" ? `The gallery is full (${MAX_GALLERY} photos besides the main one).` : `Couldn't add the photo: ${r.message || r.error}`);
        }
        return text(r);
      } catch (e) { return fail(`Couldn't add the photo: ${e.message}`); }
    }
    case "get_history": {
      const rows = await activity(env, { limit: 200, doc: String(a.id), withImports: true });
      return text(rows.map((r) => ({ entry: r.id, when: new Date(r.at).toISOString(), who: r.who, action: r.action, version: r.version, restorable: r.restorable, changes: r.changes })));
    }
    case "restore_version": {
      const r = await restore(env, X.who, a.entry, X);
      return r.error ? fail(`Can't restore entry ${a.entry}: ${r.error}`) : text(r);
    }
    case "get_activity": {
      const rows = await activity(env, { limit: a.limit || 50, who: a.who, doc: a.place_id });
      return text(rows.map((r) => ({ entry: r.id, when: new Date(r.at).toISOString(), who: r.who, action: r.action, id: r.doc_id, name: r.name, changes: r.changes })));
    }
  }
  return null;
}

/** Short note claude.ai shows the model before it uses this connector: which trip it is, and when to use it. */
async function serverNote(env) {
  const c = (await readDoc(env, "trip", "config"))?.data || {};
  const what = `${c.title || "a trip"}${c.city ? ` (${c.city}` + (c.start ? `, ${c.start} – ${c.end || "?"}` : "") + ")" : ""}`;
  return `Private trip map for ${what}. ONLY use these tools when the user is talking about this trip or this map (places, wishlist, bookings, plans, flights, stays, the people on it). Never call them for anything else, and never mention them otherwise. When relevant: call get_instructions and get_trip_brief first; list or search places before adding.`;
}

async function rpc(env, m, X) {
  const reply = (result) => ({ jsonrpc: "2.0", id: m.id, result });
  const error = (code, message) => ({ jsonrpc: "2.0", id: m?.id ?? null, error: { code, message } });
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return error(-32600, "Invalid request");
  if (m.id === undefined) return null; // notification
  switch (m.method) {
    case "initialize":
      return reply({
        protocolVersion: m.params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "trip-map", version: "2.0.0" },
        instructions: await serverNote(env),
      });
    case "ping": return reply({});
    case "tools/list": return reply({ tools: TOOLS });
    case "tools/call": {
      try {
        const r = await call(env, m.params?.name, m.params?.arguments || {}, X);
        return r ? reply(r) : error(-32602, `Unknown tool ${m.params?.name}`);
      } catch (e) { return reply(fail(`Error: ${e.message}`)); }
    }
    case "resources/list": return reply({ resources: [] });
    case "prompts/list": return reply({ prompts: [] });
  }
  return error(-32601, `Method not found: ${m.method}`);
}

export async function onRequestPost(ctx) {
  const { request, env, data } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  if (Number(request.headers.get("content-length") || 0) > 300_000) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, { status: 413 });
  const X = { who: data.user || "Claude", defer: waitUntil, base: new URL(request.url).origin };
  let body;
  try { body = await request.json(); } catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 }); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => rpc(env, m, X)))).filter(Boolean);
    return out.length ? Response.json(out) : new Response(null, { status: 202 });
  }
  const out = await rpc(env, body, X);
  return out ? Response.json(out) : new Response(null, { status: 202 });
}
export const onRequestGet = () => new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
export const onRequestDelete = () => new Response(null, { status: 405 });
