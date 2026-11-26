// A brand-new, empty trip works with no code changes: set up only through Claude's connector (settings, a language,
// a place, then a template, place fields, a dated stay and the topo map). Runs entirely on this computer, so it uses none of Cloudflare's daily requests:
//   cp test/fixtures/new-trip.toml wrangler.toml && node scripts/new-trip.mjs test/fixtures/new-trip.toml --owner Dana --local
//   npx vite build && (cd live && npx wrangler dev --port 8790 &) && npx wrangler pages dev dist --port 8788 &
//   node test/new-trip.mjs
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = "http://localhost:8788";
const links = fs.readFileSync(".links-new-trip-local", "utf8").split("\n\n")[0] + fs.readFileSync(".links-new-trip-local", "utf8");
const join = /Live[\s\S]*?\/join\/([\w-]+)/.exec(links)[1], mcpTok = /Live[\s\S]*?\/mcp\/([\w-]+)/.exec(links)[1];
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const mcp = async (name, args = {}) => {
  const r = await (await fetch(`${BASE}/mcp/${mcpTok}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json();
  if (r.error || r.result?.isError) throw new Error(`${name}: ${JSON.stringify(r).slice(0, 300)}`);
  const t = r.result.content[0].text; try { return JSON.parse(t); } catch { return t; }
};
const b = await chromium.launch();
const c = await b.newContext({ ...devices["iPhone 15"], serviceWorkers: "block" }); const p = await c.newPage();
const errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

// 1. Empty trip, nothing set up yet
await p.goto(`${BASE}/join/${join}`); await p.waitForSelector("#scroll", { timeout: 30000 }); await p.waitForTimeout(1500);
ok("an empty trip opens without errors", errors.length === 0, errors.join(" | "));
ok("it has a neutral name", (await p.title()) === "Trip map", await p.title());
await p.evaluate(() => document.querySelector("#tripBtn2").click()); await p.waitForTimeout(500);
ok("no language picker while the trip is English-only", await p.evaluate(() => !!document.querySelector("#tripBtn2") && !document.querySelector(".langsel")));
await p.evaluate(() => document.querySelector("#back")?.click());
const man0 = await p.evaluate(() => fetch("/manifest.webmanifest").then((r) => r.json()));
ok("home-screen name is neutral", man0.name === "Trip map", man0.name);
const ins0 = await mcp("get_instructions");
ok("Claude's instructions mention no other trip", !/Lisbon|Sample trip|Exemplo/.test(ins0) && /Dana \(owner\)/.test(ins0));

// 2. Claude sets it up: Lisbon, Portuguese, one place
await mcp("update_trip_config", { title: "Lisbon trip", city: "Lisbon", start: "2027-04-10", end: "2027-04-15", tz: "Europe/Lisbon",
  center: { lat: 38.7110, lng: -9.1390 }, bounds: [[38.65, -9.25], [38.80, -9.05]], offline: { bounds: [[38.70, -9.16], [38.72, -9.12]], minZoom: 13, maxZoom: 15 },
  local: { pt: { title: "Viagem a Lisboa", city: "Lisboa" } } });
const miss = await mcp("get_ui_strings", { lang: "pt", missing: true });
ok("Claude gets the full list of texts to translate", miss.missing.length > 300, `${miss.missing.length}`);
await mcp("set_ui_strings", { lang: "pt", name: "Português", strings: { "Places": "Lugares", "Search {city} places…": "Pesquisar lugares · {city}…", "All": "Tudo", "This map is private": "Este mapa é privado" } });
const langs = await mcp("list_languages");
ok("the trip now has Portuguese", langs.languages.some((l) => l.code === "pt" && l.name === "Português" && l.translated === 4));
await mcp("create_place", { id: "time-out-market", place: { name: "Time Out Market", cat: "food", sub: "local", lat: 38.70696, lng: -9.14590, address: "Av. 24 de Julho 49, 1200-479 Lisboa", about: "Food hall.", tr: { pt: { about: "Mercado de comida." } } } });

// 3. The app follows
await p.reload(); await p.waitForFunction(() => document.querySelectorAll("#scroll .card").length === 1, undefined, { timeout: 20000 }).catch(() => console.log("  (page errors: " + errors.join(" | ") + ")"));
ok("title comes from the new settings", (await p.title()) === "Lisbon trip", await p.title());
ok("search speaks of the city", /Lisbon/.test(await p.evaluate(() => document.querySelector("#tq")?.placeholder || "")));
const ctr = await p.evaluate(() => window.__mapCenter);
ok("the map is in Lisbon", ctr && Math.abs(ctr.lat - 38.71) < 0.1 && Math.abs(ctr.lng + 9.14) < 0.15, JSON.stringify(ctr));
const media = await p.evaluate(() => fetch("/api/media").then((r) => r.json()));
const tiles = Object.keys(media.media).filter((u) => u.startsWith("/tiles/"));
ok("offline list covers the trip's offline area", tiles.length > 5 && tiles.length < 200, `${tiles.length} tiles`);
const tile = await p.evaluate((u) => fetch(u).then(async (r) => [r.status, r.headers.get("content-type"), (await r.arrayBuffer()).byteLength]), tiles[0]);
ok("a new trip's map tile is drawn and stored on first use", tile[0] === 200 && tile[1] === "image/jpeg" && tile[2] > 30000, JSON.stringify(tile));
await p.evaluate(() => document.querySelector("#tripBtn2").click()); await p.waitForSelector(".langsel", { timeout: 5000 }).catch(() => {});
const picker = await p.evaluate(() => [...document.querySelectorAll(".langsel button")].map((x) => x.textContent).join(","));
ok("Trip info offers the trip's languages", picker === "English,Português", picker);

// 4. Portuguese
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "pt" }) }));
await p.reload(); await p.waitForFunction(() => document.documentElement.lang === "pt" && document.querySelectorAll("#scroll .card").length === 1, undefined, { timeout: 20000 });
await p.waitForTimeout(500);
ok("interface in Portuguese (from the trip's database)", (await p.evaluate(() => document.querySelector("#tq")?.placeholder || "")) === "Pesquisar lugares · Lisboa…", await p.evaluate(() => document.querySelector("#tq")?.placeholder));
ok("title in Portuguese", (await p.title()) === "Viagem a Lisboa", await p.title());
ok("untranslated texts fall back to English", await p.evaluate(() => document.body.textContent.includes("Filters")));
const locked = await (await fetch(BASE + "/", { headers: { "Accept-Language": "pt-PT" } })).text();
ok("the private page speaks Portuguese", locked.includes("Este mapa é privado"));
const bad = await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "ru" }) }).then((r) => r.status));
ok("a language the trip doesn't have is refused", bad === 400, `${bad}`);
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }) }));

// 5. Claude turns it into a hiking trip: a template, the trip's own fields, a hike with values, a dated hut, the topo map
const tpl = await mcp("apply_template", { name: "nature" });
ok("apply_template: the nature categories", tpl.categories?.[0] === "trail" && tpl.categories.includes("stay"), JSON.stringify(tpl.categories));
const cfg = await mcp("get_trip_config");
ok("…with place fields, field filters and the topo map", cfg.mapStyle === "topo" && cfg.fields?.some((f) => f.key === "km") && cfg.filters?.some((f) => f.field), JSON.stringify(cfg).slice(0, 160));
const ins1 = await mcp("get_instructions");
ok("Claude's guide lists the new categories, the fields and stay dates", /"trail"/.test(ins1) && /THIS TRIP'S OWN FIELDS/.test(ins1) && /km \(Distance\): a number in km/.test(ins1) && /check-in and check-out day/.test(ins1));
await mcp("create_place", { id: "test-cliff-walk", place: { name: "Test Cliff Walk", cat: "trail", sub: "day", lat: 38.712, lng: -9.14, short: "Invented coastal test hike", extra: { km: 8.2, level: "moderate", ascent: 310, loop: true } } });
let refused = "";
try { await mcp("update_place", { id: "test-cliff-walk", fields: { extra: { km: "long" } } }); } catch (e) { refused = e.message; }
ok("a field value of the wrong type is refused, with the reason", /extra\.km: a number/.test(refused), refused.slice(0, 120));
await mcp("create_place", { id: "test-hut", place: { name: "Test Hut", cat: "stay", stayType: "house", guests: ["Dana"], lat: 38.715, lng: -9.13, from: "2027-04-10", to: "2027-04-13" } });
refused = "";
try { await mcp("update_place", { id: "test-hut", fields: { to: "2027-04-01" } }); } catch (e) { refused = e.message; }
ok("check-out before check-in is refused", /check-out/.test(refused), refused.slice(0, 120));
await p.reload(); await p.waitForFunction(() => document.querySelectorAll("#scroll .card").length >= 2, undefined, { timeout: 20000 }).catch(() => {});
await p.waitForTimeout(1500);
ok("the hike's card shows its fields", await p.evaluate(() => [...document.querySelectorAll("#scroll .card")].some((c) => /8[.,]2 km/.test(c.textContent) && /Moderate/.test(c.textContent))));
ok("the map is the topographic one", await p.evaluate(() => [...document.querySelectorAll(".leaflet-tile")].some((i) => /t\.jpg$/.test(i.src))));
const media2 = await p.evaluate(() => fetch("/api/media").then((r) => r.json()));
ok("the offline list has topo tiles", Object.keys(media2.media).filter((u) => u.startsWith("/tiles/")).every((u) => /t\.jpg$/.test(u)));
ok("no errors along the way", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
