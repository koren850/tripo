// The map and the drawer without a finger or a mouse: the handle, where the focus goes when a screen opens and closes,
// Escape, less motion, the row of tabs in Admin, and a road trip on a saved map with no connection.   test/local.sh keyboard
import { done, emptyTrip, must, ok, open, sampleTrip, saveMap, sleep, until } from "./helpers.mjs";

const D = await open(await sampleTrip(), "anna", { viewport: { width: 390, height: 844 } }), p = D.p, key = (k) => p.keyboard.press(k);
const high = () => p.evaluate(() => Math.round(innerHeight - document.getElementById("sheet").getBoundingClientRect().top));
/** What has the focus, in a word. */
const at = () => p.evaluate(() => { const x = /** @type {any} */ (document.activeElement); return x.dataset?.id || x.id || (x.className && String(x.className)) || `${x.tagName} ${x.textContent.slice(0, 40)}`; });
const settled = async () => { let last = -1; await until(async () => { const h = await high(); const same = h === last; last = h; return same; }, 5000); return last; };
await D.click("#hintx").catch(() => {});

// The handle
await p.focus("#handle"); const half = await settled();
await key("ArrowUp"); const full = await settled();
ok("the handle: arrow up makes the drawer full", full > half + 200, `${half} → ${full}`);
await key("End"); const shut = await settled();
ok("End closes it", shut < 50, `${shut}`);
ok("…and what is off the screen can't be reached", await p.evaluate(() => /** @type {any} */ (document.getElementById("scroll")).inert && /** @type {any} */ (document.getElementById("sheethead")).inert));
await key("Tab"); ok("…also not by the Tab key", !await p.evaluate(() => !!document.activeElement?.closest("#scroll, #sheethead")), await at());
await p.focus("#handle"); await key("Enter");
ok("Enter opens it half", Math.abs(await settled() - half) < 5);
ok("the handle says what it does", /half open/.test(await p.getAttribute("#handle", "aria-label") || "") && await p.getAttribute("#handle", "aria-expanded") === "true");

// By mouse: one press is one step
await p.focus("#handle"); await key("End"); await settled(); await p.locator("#handle").click(); const once = await settled(); await sleep(500); await p.locator("#handle").click();
ok("a press on the handle is one step: half, then full", Math.abs(once - half) < 5 && Math.abs(await settled() - full) < 5, `${once}`);
await p.locator("#handle").click(); await settled();

// A place and back
await p.focus('[data-id="tasca"]'); await key("Enter"); await D.has(".dtitle");
ok("a place opens with the focus on its name", await until(async () => /Tasca/.test(await p.evaluate(() => document.activeElement?.textContent || ""))), await at());
await key("Escape");
ok("Escape goes back to the list, on the same card", await D.gone(".dtitle") && await until(async () => await at() === "tasca"), await at());
await p.evaluate(() => { const c = [...document.querySelectorAll("#scroll .card")]; /** @type {any} */ (c[9]).focus({ preventScroll: true }); });
await key("Tab");
ok("the Tab key never leaves the focus below the screen", await until(() => p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; })), await at());
await p.evaluate(() => /** @type {any} */ (document.querySelector("#handle")).focus()); await key("ArrowDown"); await settled();

// The other screens
for (const [button, what] of [["tripBtn2", "trip info"], ["meetBtn", "meet here"], ["adminBtn", "admin"], ["addBtn", "a new place"]]) {
  await until(async () => { await p.focus(`#${button}`); return await at() === button; }); await key("Enter"); // (it fades in with the drawer half open)
  ok(`${what}: the focus is on its heading`, await until(() => p.evaluate(() => !!document.activeElement?.matches("#sheet h2"))), await at());
  if (what === "a new place") {
    await p.fill("#f-name", "Half a name"); await key("Escape");
    ok("Escape while writing only leaves the field", await D.count("#f-name") === 1 && await p.inputValue("#f-name") === "Half a name" && await at() !== "f-name", await at());
  }
  await key("Escape"); ok(`${what}: Escape closes it`, await D.gone("#back"));
  ok("…and the focus is not lost", await until(() => p.evaluate(() => document.activeElement !== document.body)), await at());
  await p.focus("#handle"); await key("ArrowDown"); await settled();
}

// Admin's tabs
await D.click("#adminBtn");
if (await D.has(".admintabs", 5000)) {
  await D.click("#at-trip");
  ok("Admin: the row slides to the chosen tab", await until(() => p.evaluate(() => { const r = document.querySelector("#at-trip").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), await p.evaluate(() => JSON.stringify(document.querySelector("#at-trip").getBoundingClientRect())));
  await D.toList(); await D.click("#adminBtn"); await D.has(".admintabs");
  ok("…also when Admin opens on it", await until(() => p.evaluate(() => { const r = document.querySelector("#at-trip")?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth; })));
}
await D.toList();

// Names for a screen reader
const unnamed = await p.evaluate(() => [...document.querySelectorAll("#map [role=button], .fab button, .top button, #sheet button")].filter((b) => !(b.getAttribute("aria-label") || b.textContent || "").trim()).map((b) => b.outerHTML.slice(0, 80)));
ok("every button has a name", !unnamed.length, unnamed.join(" "));
ok("the map says what it is and how to use it", await p.evaluate(() => { const m = document.getElementById("map"); return m.getAttribute("role") === "region" && /Lisbon/.test(m.getAttribute("aria-label")) && !!document.getElementById(m.getAttribute("aria-describedby"))?.textContent; }));
await D.ctx.close();

// Less motion
const S = await open(D.trip, "ben", { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
await S.p.evaluate(() => /** @type {any} */ (window).__map.setView([38.72, -9.13], 16, { animate: false }));
const jumped = await S.p.evaluate(async () => {
  const sheet = document.getElementById("sheet"), was = sheet.getBoundingClientRect().top; let moves = 0, last = "";
  const map = /** @type {any} */ (window).__map; map.on("move", () => { const c = String(map.getCenter()); if (c !== last) moves++; last = c; });
  /** @type {any} */ (document.querySelector('[data-id="tasca"]')).click(); await new Promise((r) => setTimeout(r, 700));
  /** @type {any} */ (document.querySelector("#handle")).click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)));
  return { moves, drawer: was - sheet.getBoundingClientRect().top };
});
ok("less motion: the map and the drawer jump instead of sliding", jumped.moves <= 1 && jumped.drawer > 200, JSON.stringify(jumped));
await S.ctx.close();

// A road trip far wider than the saved map can be drawn, with no connection.
const R = await emptyTrip({ name: "Wide", owner: "Anna", config: { title: "Wide", center: { lat: 45, lng: 10 }, bounds: [[42, -5], [48, 25]], offline: { bounds: [[45.0, 9.6], [45.1, 9.8]] } } });
for (const [id, lat, lng] of [["start", 43.2, -4.2], ["halfway", 45.05, 9.7], ["end", 42.6, 24.1]]) must(await R.api(R.owner, "PUT", `doc/places/${id}`, { name: String(id), cat: "sight", lat, lng }));
const W = await open(R, "owner", { cards: 3, worker: true, viewport: { width: 390, height: 844 } });
await sleep(1500); ok("the middle of a road trip is saved", await saveMap(W));
ok("…and the app itself", await W.until(() => !!navigator.serviceWorker.controller, undefined, 60_000));
await W.ctx.setOffline(true); W.outside.down = true; await W.p.reload(); await W.loaded(3); await W.gone("#loadmsg"); await sleep(500);
const seen = () => W.p.evaluate(() => /** @type {any} */ (window).__pinPts().filter(({ x, y }) => x > 8 && x < innerWidth - 8 && y > 60 && y < document.querySelector("#sheet").getBoundingClientRect().top).length);
ok("offline with a saved map: the whole road trip is on one screen", await until(async () => await seen() === 3), `${await seen()} of 3`);
ok("…and it says where the saved map begins", await W.says(".nomap", "Zoom in"));
await W.p.evaluate(() => /** @type {any} */ (window).__map.setView([45.05, 9.7], 11, { animate: false }));
ok("…which goes away closer in", await W.gone(".nomap"), await W.p.evaluate(() => `zoom ${/** @type {any} */ (window).__map.getZoom()}: ${document.querySelector(".nomap")?.textContent || ""}`));
await done();
