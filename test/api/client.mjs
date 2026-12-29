// The app's data layer in real browsers, against the running Worker: two trips in one browser, edits made without a
// connection, two people changing one text, a refused new place, a new address, photos kept offline, signing out, a trip
// that was replaced, a trip that was deleted. Invented people and places only.
import assert from "node:assert/strict";
import test, { after, afterEach } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { chromium, devices } from "playwright";
import { keep, watch } from "../evidence.mjs";
import { BASE, confirm, newHost, newTrip, ok, phone } from "./helpers.mjs";

const browser = await chromium.launch();
after(() => browser.close());
afterEach(async (t) => {
  if (!(/** @type {any} */ (t).passed)) await keep(t.name);
});
let opened = 0;
const problems = []; // errors on any page: the last test looks

const host = await newHost();
/** A trip with three places and a person's invitation link: {…trip, invite(name)}. */
async function sample(name, slug, prefix) {
  const trip = await newTrip(host, {
    name,
    slug,
    config: {
      city: "Lisbon",
      center: { lat: 38.71, lng: -9.14 },
      bounds: [
        [38.6, -9.3],
        [38.8, -9],
      ],
    },
  });
  for (const n of [1, 2, 3])
    ok(
      await trip.api(trip.owner, "PUT", `doc/places/${prefix}${n}`, {
        name: `${name} place ${n}`,
        cat: "food",
        lat: 38.71 + n / 1000,
        lng: -9.14,
        notes: "as it was",
      }),
    );
  const invite = async (who, role = "editor") => ok(await trip.api(trip.owner, "POST", "people", { name: who, role }));
  const place = async (id) => {
    const d = ok(await trip.api(trip.owner, "GET", "docs")).docs.find((x) => x.id === id && x.col === "places");
    return d && { ...d.data, version: d.version, deleted: d.deleted };
  };
  return { ...trip, invite, place };
}
/** A browser of its own. Nothing outside this computer is ever asked. */
async function device({ worker = false } = {}) {
  const n = ++opened;
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: worker ? "allow" : "block" });
  await ctx.route(
    (url) => url.origin !== BASE,
    (r) => r.abort(),
  );
  ctx.on("page", (p) => watch(p, `browser-${n}`));
  ctx.on("page", (p) => p.on("pageerror", (e) => problems.push(String(e))));
  return ctx;
}
const shown = (page, id) => page.locator(`[data-id="${id}"]`).first();
/** Open the invitation and press Join, as a person does. */
async function join(ctx, link, first) {
  const page = await ctx.newPage();
  await page.goto(link);
  await page.locator("form button").click();
  await shown(page, first).waitFor({ state: "attached" });
  return page;
}
const until = async (what, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150)))
    if (await fn()) return;
  assert.fail(`did not happen: ${what}`);
};
/** What waits in a trip's edits database: [[key, record]]. */
const edits = (page, tripId) =>
  page.evaluate(
    (name) =>
      new Promise((done) => {
        const r = indexedDB.open(name);
        r.onupgradeneeded = () => {
          r.transaction.abort();
        };
        r.onerror = () => done([]);
        r.onsuccess = () => {
          const st = r.result.transaction("ops").objectStore("ops");
          const k = st.getAllKeys();
          const v = st.getAll();
          st.transaction.oncomplete = () => {
            r.result.close();
            done(k.result.map((key, i) => [key, v.result[i]]));
          };
        };
      }),
    `tm-edits-${tripId}`,
  );
/** A record of the trip's saved copy: "copy" (documents, roster) or "me". */
const kept = (page, tripId, key) =>
  page.evaluate(
    ([name, k]) =>
      new Promise((done) => {
        const r = indexedDB.open(name);
        r.onupgradeneeded = () => {
          r.transaction.abort();
        };
        r.onerror = () => done(null);
        r.onsuccess = () => {
          const g = r.result.transaction("kv").objectStore("kv").get(k);
          g.onsuccess = () => {
            r.result.close();
            done(g.result ?? null);
          };
        };
      }),
    [`tm-${tripId}`, key],
  );
const keptDoc = async (page, tripId, id) => (await kept(page, tripId, "copy"))?.docs.find((d) => d.id === id)?.data;
const goList = (page) => page.evaluate(() => document.querySelector("#back")?.click());
/** The form's code is fetched when it is first opened, and these browsers have no service worker to keep it. */
async function warm(page) {
  await page.locator("#addBtn").evaluate((e) => e.click());
  await page.locator("#f").waitFor();
  await goList(page);
  await page.locator("#f").waitFor({ state: "detached" });
}
async function tap(page, id, button) {
  await goList(page);
  // a done place waits folded at the end of the list
  await shown(page, id).or(page.locator("#doneFold[aria-expanded=false]")).first().waitFor({ state: "attached" });
  await page.evaluate((id) => {
    if (!document.querySelector(`[data-id="${id}"]`))
      /** @type {any} */ (document.querySelector("#doneFold[aria-expanded=false]"))?.click();
  }, id);
  await shown(page, id).waitFor({ state: "attached" });
  await shown(page, id).evaluate((e) => e.click());
  await page.locator(button).evaluate((e) => e.click());
}
async function openForm(page, id) {
  await tap(page, id, "#edit");
  await page.locator("#f").waitFor();
}
const notes = (page) => page.locator("label", { hasText: "Notes" }).locator("textarea");
const save = (page) => page.evaluate(() => document.querySelector("#f").requestSubmit());
const idle = (page, trip) =>
  until("everything sent, nothing refused", async () => (await edits(page, trip.id)).length === 0);
const dbNames = (page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort());

const A = await sample("Alpha", "alpha-2027", "a");
const B = await sample("Beta", "beta-2027", "b");

test("two trips open at once, both without a connection: each edit reaches its own trip, once", async () => {
  const ctx = await device();
  const a = await join(ctx, (await A.invite("Ben")).join, "a1");
  const b = await join(ctx, (await B.invite("Ben")).join, "b1");
  assert.equal(new URL(a.url()).pathname, "/alpha-2027/");
  assert.equal(new URL(b.url()).pathname, "/beta-2027/");
  const sent = [];
  ctx.on("request", (r) => {
    if (r.method() === "PATCH") sent.push(`${new URL(r.url()).pathname} ${r.headers()["x-op-id"]}`);
  });
  await ctx.setOffline(true);
  await tap(a, "a1", "#tMust");
  await tap(b, "b1", "#tMust");
  await tap(a, "a2", "#tDone");
  await tap(b, "b2", "#tDone");
  await until(
    "two edits wait in each trip",
    async () => (await edits(a, A.id)).length === 2 && (await edits(b, B.id)).length === 2,
  );
  assert.deepEqual(
    (await edits(a, A.id)).map(([, o]) => o.id),
    ["a1", "a2"],
  );
  assert.deepEqual(
    (await edits(b, B.id)).map(([, o]) => o.id),
    ["b1", "b2"],
  );
  await ctx.setOffline(false);
  const back = Date.now();
  await idle(a, A);
  await idle(b, B);
  assert.ok(Date.now() - back < 10_000, `sent ${Date.now() - back} ms after the connection was back`);
  assert.equal((await A.place("a1")).must, true);
  assert.equal((await A.place("a2")).done, true);
  assert.equal((await B.place("b1")).must, true);
  assert.equal((await B.place("b2")).done, true);
  const home = await ctx.newPage();
  await home.goto(`${BASE}/`);
  await home.locator("[data-trip]").nth(1).waitFor();
  assert.deepEqual((await home.locator("[data-trip] b").allInnerTexts()).sort(), ["Alpha", "Beta"]);
  for (const t of [A, B]) {
    const other = t === A ? "b" : "a";
    assert.ok(!ok(await t.api(t.owner, "GET", "docs")).docs.some((d) => d.col === "places" && d.id.startsWith(other)));
    assert.equal(sent.filter((s) => s.startsWith(`/t/${t.id}/`)).length, 2, "each edit is sent once");
  }
  assert.equal(new Set(sent.map((s) => s.split(" ")[1])).size, 4);
  assert.deepEqual(
    (await dbNames(a)).filter((n) => n.startsWith("tm-")),
    [A, B].flatMap((t) => [`tm-${t.id}`, `tm-edits-${t.id}`]).sort(),
  );
  assert.ok((await a.evaluate(() => Object.keys(localStorage))).every((k) => !/^(sort|hint1|hideClaude)$/.test(k)));
  await ctx.close();
});

test("two edits of the same notes without a connection don't refuse each other; a real conflict shows both texts", async () => {
  const ctx = await device();
  const page = await join(ctx, (await A.invite("Cleo")).join, "a1");
  await warm(page);
  await ctx.setOffline(true);
  for (const text of ["first", "second"]) {
    await openForm(page, "a3");
    await notes(page).fill(text);
    await save(page);
    await tap(page, "a1", "#tDone"); // something in between, so the two don't become one
  }
  await ctx.setOffline(false);
  await idle(page, A);
  assert.equal((await A.place("a3")).notes, "second");
  assert.equal(await page.locator("#notSaved").count(), 0);

  await openForm(page, "a3");
  ok(await A.api(A.owner, "PATCH", "doc/places/a3", { notes: "from the owner" }));
  await until("the owner's text arrives", async () => (await keptDoc(page, A.id, "a3"))?.notes === "from the owner"); // (the copy is saved a second after the last change)
  await notes(page).fill("mine, begun before");
  await save(page);
  await page.locator("#notSaved").click();
  const list = await page.locator("#notSavedList").innerText();
  assert.match(list, /mine, begun before/);
  assert.match(list, /from the owner/);
  assert.equal((await A.place("a3")).notes, "from the owner");
  await page.getByRole("button", { name: "Use mine instead" }).click();
  await idle(page, A);
  assert.equal((await A.place("a3")).notes, "mine, begun before");
  await ctx.close();
});

test("the brief changes while someone is editing it: both texts are shown, and the other person's stays", async () => {
  ok(await A.api(A.owner, "PATCH", "doc/trip/brief", { text: "old brief" }));
  const ctx = await device();
  const page = await join(ctx, (await A.invite("Eve")).join, "a1");
  const press = (id) => page.locator(id).evaluate((e) => e.click());
  await press("#tripBtn2");
  await press("#briefEdit");
  assert.equal(await page.locator("#bt").inputValue(), "old brief");
  ok(await A.api(A.owner, "PATCH", "doc/trip/brief", { text: "the owner's long new brief" }));
  await until(
    "the owner's text arrives",
    async () => (await keptDoc(page, A.id, "brief"))?.text === "the owner's long new brief",
  );
  await page.locator("#bt").fill("old brief, plus Eve");
  await page.evaluate(() => document.querySelector("#bf").requestSubmit());
  await page.locator("#notSaved").click();
  const list = await page.locator("#notSavedList").innerText();
  assert.match(list, /old brief, plus Eve/);
  assert.match(list, /the owner's long new brief/);
  const now = async () => ok(await A.api(A.owner, "GET", "docs")).docs.find((d) => d.id === "brief").data.text;
  assert.equal(await now(), "the owner's long new brief");
  await page.getByRole("button", { name: "Use mine instead" }).click();
  await idle(page, A);
  assert.equal(await now(), "old brief, plus Eve");
  await ctx.close();
});

test("an owner back with a code: the edit waits for the passkey, also after a reload, and is then saved", async () => {
  const ctx = await device();
  const page = await ctx.newPage();
  const was = !!(await A.place("a2")).done;
  const tried = [];
  /** Sign this browser in as the owner, as "add this phone" does. */
  const withCode = async () => {
    const { code } = ok(await A.api(A.owner, "POST", "me/code", {}));
    await page.goto(`${BASE}/setup`);
    assert.equal(
      await page.evaluate(
        async (c) =>
          (
            await fetch("/api/code", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ code: c }),
            })
          ).status,
        code,
      ),
      200,
    );
    await page.goto(`${BASE}/alpha-2027/`);
    await shown(page, "a1").waitFor({ state: "attached" });
  };
  // This browser's session, used from here: the passkey is not in the browser.
  const same = async () => phone(Object.fromEntries((await ctx.cookies(BASE)).map((c) => [c.name, c.value])));
  const usePasskey = async () => ok(await confirm(await same(), `/t/${A.id}/api`, A.owner.key));
  const me = async () => {
    const m = await kept(page, A.id, "me");
    return m && [m.role, m.passkey ?? null];
  };
  const isNow = (what, role, passkey) =>
    until(what, async () => JSON.stringify(await me()) === JSON.stringify([role, passkey]));

  await withCode();
  await isNow("a viewer, asked for the passkey", "viewer", "confirm");
  await usePasskey();
  await page.reload();
  await isNow("an owner", "owner", null);
  let block = true;
  await ctx.route("**/api/doc/**", (r) => {
    if (!block) tried.push(r.request().method());
    return block
      ? r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
      : r.continue();
  });
  await tap(page, "a2", "#tDone");
  await until("it waits", async () => (await edits(page, A.id)).length === 1);
  // Signed out just as the edit is about to go: the lock on the waiting edits is held here, with the sender behind it.
  const [edit, send] = [`tm-edits-${A.id}.edit`, `tm-edits-${A.id}.send`];
  const locks = () =>
    page.evaluate(async () => {
      const q = await navigator.locks.query();
      return { held: q.held.map((l) => l.name), pending: q.pending.map((l) => l.name) };
    });
  await page.evaluate(
    (name) =>
      new Promise((mine) => {
        navigator.locks.request(
          name,
          () =>
            new Promise((free) => {
              /** @type {any} */ (window).letGo = free;
              mine(0);
            }),
        );
      }),
    edit,
  );
  await until("the edit is about to be sent again", async () => {
    const l = await locks();
    return l.held.includes(send) && l.pending.includes(edit);
  });
  ok(await (await same()).call("DELETE", `/t/${A.id}/api/me`));
  await page.locator(".getin").waitFor();
  block = false;
  await page.evaluate(() => /** @type {any} */ (window).letGo());
  await until("the sender is done", async () => !(await locks()).held.includes(send));
  assert.deepEqual(tried, [], "nothing is sent after signing out");

  await withCode();
  await isNow("asked again", "viewer", "confirm");
  await page.waitForTimeout(1500);
  await page.reload();
  await shown(page, "a1").waitFor({ state: "attached" });
  await page.waitForTimeout(3000); // the live connection has said who this is, and the catch-up is done
  assert.deepEqual(await me(), ["viewer", "confirm"]);
  const waiting = await edits(page, A.id);
  assert.equal(waiting.length, 1);
  assert.ok(!waiting[0][0].startsWith("no:"), "it is not refused");
  assert.deepEqual(tried, [], "and was not sent");
  await usePasskey();
  await page.reload();
  await idle(page, A);
  assert.equal(!!(await A.place("a2")).done, !was);
  await ctx.close();
});

test("people who joined or changed their name while the phone was closed are known after the next start", async () => {
  const ctx = await device();
  const ben = await A.invite("Benno");
  const page = await join(ctx, ben.join, "a1");
  const names = async (p) => (await kept(p, A.id, "copy"))?.roster.map((x) => x.name) || [];
  await until("a copy is saved", async () => (await names(page)).includes("Benno"));
  await page.close();
  await A.invite("Clio");
  ok(await A.api(A.owner, "PATCH", `people/${ben.person.id}`, { name: "Benjamin" }));
  const again = await ctx.newPage();
  const asked = [];
  again.on("request", (r) => {
    if (/\/api\/docs/.test(r.url())) asked.push(new URL(r.url()).searchParams.get("since"));
  });
  await again.goto(`${BASE}/alpha-2027/`);
  await until("the new names are there", async () => {
    const n = await names(again);
    return n.includes("Clio") && n.includes("Benjamin") && !n.includes("Benno");
  });
  assert.equal(asked.length, 1);
  assert.notEqual(asked[0], "0");
  await ctx.close();
});

test("a person in a language there are no texts for: English, and the trip is fetched whole only once", async () => {
  const who = ok(await A.api(A.owner, "POST", "people", { name: "Noa", role: "editor", lang: "eo" }));
  const ctx = await device();
  const asked = [];
  ctx.on("request", (r) => {
    if (/\/api\/docs/.test(r.url())) asked.push(new URL(r.url()).searchParams.get("since"));
  });
  const page = await join(ctx, who.join, "a1");
  await until("a copy is saved", async () => !!(await kept(page, A.id, "copy")));
  await page.waitForTimeout(2000);
  assert.deepEqual(asked, ["0"]);
  await page.reload();
  await shown(page, "a1").waitFor({ state: "attached" });
  await until("the start's catch-up", () => asked.length === 2);
  await page.waitForTimeout(2000);
  assert.equal(asked.length, 2);
  assert.notEqual(asked[1], "0");
  assert.deepEqual(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]), [
    "en",
    "ltr",
  ]);
  // Once the trip has it, the phone follows.
  ok(await A.api(A.owner, "POST", "admin/strings", { lang: "eo", name: "Esperanto", strings: { Places: "Lokoj" } }));
  await page.reload();
  await until("the person's language", () => page.evaluate(() => document.documentElement.lang === "eo"));
  await ctx.close();
});

test("an answer that gets lost: the edit is sent again under the same id and done once", async () => {
  const ctx = await device();
  const page = await join(ctx, (await A.invite("Ida")).join, "a1");
  const before = await A.place("a2");
  const ids = [];
  await ctx.route("**/api/doc/places/a2", async (r) => {
    ids.push(r.request().headers()["x-op-id"]);
    if (ids.length > 1) return r.continue();
    await r.fetch(); // it arrives, and the connection drops
    return r.abort();
  });
  await tap(page, "a2", "#tMust");
  await until("it is sent twice", () => ids.length === 2);
  await idle(page, A);
  assert.equal(ids[0], ids[1]);
  const now = await A.place("a2");
  assert.deepEqual([now.version, !!now.must], [before.version + 1, !before.must]);
  await ctx.close();
});

test("a new place that is refused keeps its later edits, and is never called deleted", async () => {
  const ctx = await device();
  const page = await join(ctx, (await A.invite("Dora")).join, "a1");
  let refuse = true;
  let body = null;
  await warm(page);
  await ctx.route("**/api/doc/places/**", async (r) => {
    if (r.request().method() !== "PUT") return r.continue();
    assert.equal(r.request().headers()["if-none-match"], "*");
    if (refuse)
      return r.fulfill({
        status: 400,
        contentType: "application/json",
        body: '{"error":"invalid_field","message":"test refusal"}',
      });
    body = r.request().postDataJSON();
    return r.continue({ postData: JSON.stringify({ name: body.name, cat: body.cat, tips: body.tips }) });
  });
  await ctx.setOffline(true);
  await page.locator("#addBtn").evaluate((e) => e.click());
  await page.fill("#f-name", "Brand new");
  await page
    .locator("#f-cats input")
    .first()
    .evaluate((e) => e.click());
  await save(page);
  await until("the new place waits", async () => (await edits(page, A.id)).length === 1);
  const id = (await edits(page, A.id))[0][1].id;
  await openForm(page, id);
  await page.fill("#f-tips", "typed later");
  await save(page);
  await until("its edit waits", async () => (await edits(page, A.id)).length === 2);
  await ctx.setOffline(false);
  await until("one refused place, nothing waiting", async () => {
    const all = await edits(page, A.id);
    return all.length === 1 && all[0][0].startsWith("no:");
  });
  await page.locator("#notSaved", { hasText: "1 change" }).click();
  const list = await page.locator("#notSavedList").innerText();
  assert.match(list, /Brand new/);
  assert.match(list, /typed later/);
  assert.match(list, /test refusal/);
  assert.doesNotMatch(list, /deleted/i);
  refuse = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await idle(page, A);
  assert.equal(body.tips, "typed later");
  assert.equal((await A.place(id)).name, "Brand new");
  await ctx.close();
});

test("a new address, a start without a connection, and photos kept for it", async () => {
  // Three photos of 1.5 MB: more than one pack holds.
  const photo = readFileSync(new URL("../fixtures/photo-s.jpg", import.meta.url));
  const big = Buffer.concat([photo, Buffer.alloc(1_500_000, 7)]);
  const blobs = [];
  for (const place of ["b1", "b2", "b3"]) {
    const form = new FormData();
    form.append("full", new File([big], "full", { type: "image/jpeg" }));
    form.append("small", new File([photo], "small", { type: "image/jpeg" }));
    blobs.push(ok(await B.api(B.owner, "POST", "upload", form)).id);
    ok(await B.api(B.owner, "PATCH", `doc/places/${place}`, { img: `asset:${blobs.at(-1)}` }));
  }
  const [blob] = blobs;
  const addresses = (ids) => ids.flatMap((id) => ["", "-s"].map((x) => `/t/${B.id}/api/blob/${id}${x}`)).sort();
  const ctx = await device({ worker: true });
  const page = await join(ctx, (await B.invite("Eli")).join, "b1");
  const saved = () =>
    page.evaluate(
      async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname).sort(),
      `tm-media-${B.id}`,
    );
  await until("the photos are saved, small and full", async () => (await saved()).length === 6, 30_000);
  assert.deepEqual(await saved(), addresses(blobs));
  ok(await B.api(B.owner, "PATCH", "doc/places/b2", { img: null }));
  await until("one that no place shows any more is dropped", async () => (await saved()).length === 4, 40_000);
  assert.deepEqual(await saved(), addresses([blobs[0], blobs[2]]));
  await until("the app itself is saved", () => page.evaluate(() => !!navigator.serviceWorker.controller), 30_000);

  ok(await B.api(B.owner, "PUT", "slug", { slug: "beta-new" }));
  await page.goto(`${BASE}/beta-2027/`);
  await shown(page, "b1").waitFor({ state: "attached" });
  await until("the address bar shows the new address", () => new URL(page.url()).pathname === "/beta-new/");
  assert.match(await page.locator('link[rel="manifest"]').getAttribute("href"), new RegExp(`^/t/${B.id}/manifest`));

  await ctx.setOffline(true);
  await page.goto(`${BASE}/beta-2027/`); // the old address, too
  await shown(page, "b1").waitFor({ state: "attached" });
  assert.equal(
    await page.evaluate(async (u) => (await (await fetch(u)).arrayBuffer()).byteLength, `/t/${B.id}/api/blob/${blob}`),
    big.length,
  );
  await tap(page, "b3", "#tMust");
  await until("it waits", async () => (await edits(page, B.id)).length === 1);
  await page.reload(); // the edit survives the app being closed
  await ctx.setOffline(false);
  await idle(page, B);
  assert.equal((await B.place("b3")).must, true);

  // the Worker's own pages never come from the saved app
  assert.equal(await page.evaluate(async (u) => (await fetch(u)).status, `/t/${B.id}/api/docs`), 200);
  await page.goto(`${BASE}/setup`);
  await page.locator("#signin").waitFor({ state: "attached" });
  await ctx.close();
});

test("an address says nothing to a stranger", async () => {
  const ctx = await device();
  const page = await ctx.newPage();
  const texts = [];
  for (const slug of ["alpha-2027", "no-such-trip"]) {
    await page.goto(`${BASE}/${slug}/`);
    await page.locator("h1").waitFor();
    texts.push(await page.locator("body").innerText());
  }
  assert.equal(texts[0], texts[1]);
  assert.match(texts[0], /I have an invitation/);
  await ctx.close();
});

test("the trip was replaced: the phone takes the new one whole, and its waiting edit goes along", async () => {
  const ctx = await device();
  const page = await join(ctx, (await A.invite("Fay")).join, "a1");
  await until("a copy is saved", async () => (await dbNames(page)).includes(`tm-${A.id}`));
  await page.waitForTimeout(1500); // the copy is written a second after the last change
  await ctx.setOffline(true);
  await tap(page, "a1", "#tMust");
  const must = !(await A.place("a1")).must;
  await until("it waits", async () => (await edits(page, A.id)).length === 1);
  // As after an import: another epoch, and a document gone without a trace.
  for (const f of readdirSync(process.env.STATE, { recursive: true })
    .map(String)
    .filter((x) => /Trip.*\.sqlite$/.test(x))) {
    const db = new DatabaseSync(`${process.env.STATE}/${f}`, { timeout: 5000 });
    if (
      db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'docs'").get() &&
      db.prepare("SELECT 1 FROM docs WHERE id = 'a2'").get()
    ) {
      db.exec("DELETE FROM docs WHERE id = 'a2'; UPDATE meta SET v = 'another-epoch' WHERE k = 'epoch'");
    }
    db.close();
  }
  await ctx.setOffline(false);
  await until("the place that is no longer there is gone", async () => (await shown(page, "a2").count()) === 0, 40_000);
  await idle(page, A);
  assert.equal(!!(await A.place("a1")).must, must);
  await ctx.close();
});

test("signed out: the copy goes, unsent edits stay and are sent after signing in again", async () => {
  const ctx = await device();
  const who = await A.invite("Gus");
  const page = await join(ctx, who.join, "a1");
  const was = !!(await A.place("a3")).done;
  let block = true;
  await ctx.route("**/api/doc/**", (r) =>
    block ? r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }) : r.continue(),
  );
  await tap(page, "a3", "#tDone");
  await until("it waits", async () => (await edits(page, A.id)).length === 1);
  ok(await A.api(A.owner, "POST", `people/${who.person.id}/signout`, {}));
  await page.locator(".getin").waitFor();
  assert.match(await page.locator(".getin").innerText(), /not sent yet/);
  assert.equal((await edits(page, A.id)).length, 1);
  const kept = await page.evaluate(
    (id) =>
      new Promise((done) => {
        const r = indexedDB.open(`tm-${id}`);
        r.onsuccess = () => {
          const g = r.result.transaction("kv").objectStore("kv").count();
          g.onsuccess = () => {
            r.result.close();
            done(g.result);
          };
        };
      }),
    A.id,
  );
  assert.equal(kept, 0);
  block = false;
  const back = await join(ctx, ok(await A.api(A.owner, "POST", "invites", { person: who.person.id })).join, "a1");
  await idle(back, A);
  assert.equal(!!(await A.place("a3")).done, !was);
  await ctx.close();
});

test("a trip the server no longer knows goes from the phone; an unsent edit stays and is not called a deleted place", async () => {
  const ctx = await device();
  const page = await join(ctx, (await B.invite("Jo")).join, "b1");
  await until("a copy is saved", async () => !!(await kept(page, B.id, "copy")));
  // What the server answers after the 30 days, when the trip's object is empty.
  const gone = (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not_found"}' });
  await ctx.route("**/api/docs?**", gone);
  await ctx.route("**/api/doc/**", gone);
  await ctx.route("**/api/at/**", gone);
  await tap(page, "b1", "#tMust");
  await page.locator(".signedout", { hasText: "deleted" }).waitFor();
  const left = await edits(page, B.id);
  assert.equal(left.length, 1);
  assert.ok(!left[0][0].startsWith("no:"));
  await until(
    "nothing about it is in the settings",
    async () => !(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes(B.id),
  );
  await page.goto(`${BASE}/setup`); // the app had the database open: it goes when the page does
  await until("the copy is gone, the edit is there", async () => {
    const n = await dbNames(page);
    return !n.includes(`tm-${B.id}`) && n.includes(`tm-edits-${B.id}`);
  });
  await ctx.close();

  // The same for a phone that only opens its saved copy.
  const ctx2 = await device();
  const first = await join(ctx2, (await B.invite("Kit")).join, "b1");
  await until("a copy is saved", async () => !!(await kept(first, B.id, "copy")));
  await ctx2.route("**/api/docs?**", gone);
  await ctx2.route("**/api/at/**", gone);
  await ctx2.routeWebSocket(/\/api\/live/, (ws) => ws.close());
  await first.reload();
  await first.locator(".signedout", { hasText: "deleted" }).waitFor();
  assert.equal(await shown(first, "b1").count(), 0);
  await ctx2.close();
});

test("a deleted trip goes from the phone, with everything of it and nothing of another", async () => {
  const ctx = await device();
  const a = await join(ctx, (await A.invite("Hana")).join, "a1");
  const b = await join(ctx, (await B.invite("Hana")).join, "b1");
  await a.waitForTimeout(1500);
  // The app is closed as soon as it says so, in the middle of removing the trip: the next start of any page does the rest.
  await a.evaluate(() => {
    caches.delete = () => new Promise(() => {});
  });
  ok(await confirm(host, "/api/host", host.key)); // on a slow computer the last time is more than 5 minutes ago
  assert.equal((await host.call("DELETE", `/api/trips/${A.id}`)).status, 200);
  await a.locator(".signedout", { hasText: "deleted" }).waitFor();
  await a.close();
  assert.ok((await dbNames(b)).includes(`tm-${A.id}`));
  await b.reload();
  await shown(b, "b1").waitFor({ state: "attached" });
  await until("only the other trip's databases are left", async () =>
    (await dbNames(b)).every((n) => !n.includes(A.id)),
  );
  await until("nothing is left to do", () => b.evaluate(() => !/[^[\]]/.test(localStorage.getItem("tm.wiping") || "")));
  const left = await b.evaluate(async () => ({
    keys: Object.keys(localStorage),
    trips: localStorage.getItem("tm.trips"),
    caches: await caches.keys(),
  }));
  assert.ok(!JSON.stringify(left).includes(A.id));
  assert.ok((await dbNames(b)).includes(`tm-${B.id}`) && left.trips.includes(B.id));
  await b.goto(`${BASE}/`); // one trip left on this device: the home page opens it
  await shown(b, "b1").waitFor({ state: "attached" });
  assert.equal(new URL(b.url()).pathname, "/beta-new/");
  await ctx.close();
});

test("no page reported an error", () => assert.deepEqual(problems, []));
