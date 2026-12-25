#!/usr/bin/env node
// A deployed Worker in real browsers, over https: the host's page and passkeys in Chromium (a virtual authenticator),
// cookies, sockets and the join page in WebKit (Safari's engine), which can't be tried on http://localhost.
//   BASE=https://… SETUP_SECRET=… node test/cloud/browsers.mjs
// Invented people only. The app's service worker is blocked: this is about the Worker, not the app.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { chromium, webkit } from "playwright";

const BASE = process.env.BASE;
const SECRET = process.env.SETUP_SECRET;
const dir = mkdtempSync(path(tmpdir(), "tm-cloud-"));
const step = (text) => console.log(`ok  ${text}`);
const opts = { serviceWorkers: /** @type {const} */ ("block") };
/** From inside a page, as the app does it. */
const api = (page, method, url, body) =>
  page.evaluate(
    async ([method, url, body]) => {
      const r = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body && JSON.stringify(body),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, url, body],
  );
const good = (r) => {
  assert.equal(r.status, 200, JSON.stringify(r).slice(0, 200));
  return r.body;
};
/** A socket opened by the page: what came in 6 seconds after `then` ran. */
const listen = (page, id) =>
  page.evaluate(
    (id) =>
      new Promise((r, no) => {
        const ws = new WebSocket(`${location.origin.replace("http", "ws")}/t/${id}/api/live`);
        /** @type {any} */ (window).got = [];
        /** @type {any} */ (window).ws = ws;
        ws.onmessage = (e) => {
          /** @type {any} */ (window).got.push(JSON.parse(e.data));
          r(true);
        };
        ws.onerror = () => no(new Error("the socket was refused"));
        ws.onclose = (e) => /** @type {any} */ (window).got.push({ type: "closed", code: e.code });
      }),
    id,
  );
const heard = (page, type) =>
  page.waitForFunction((type) => /** @type {any} */ (window).got.some((m) => m.type === type), type, {
    timeout: 20_000,
  });

let failed = false;
const chrome = await chromium.launch();
try {
  /* ---------- Chromium: the host and an owner, with passkeys ---------- */
  const context = await chrome.newContext(opts);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const problems = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) problems.push(m.text().slice(0, 200));
  });
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.goto(`${BASE}/setup`);
  await page.fill("#s", SECRET);
  await page.click("#secret button");
  await page.click("#make");
  await page.waitForSelector("#home:not([hidden])");
  step("host: setup secret, then a passkey, on /setup");
  await page.click("#out");
  await page.click("#signin");
  await page.waitForSelector("#home:not([hidden])");
  step("host: signed out, and in again with the passkey alone");
  const slug = `browser-${Date.now().toString(36)}`;
  await page.click("#home summary");
  await page.fill("#name", "Browser trip");
  await page.fill("#owner", "Anna");
  await page.fill("#slug", slug);
  await page.click("#new button");
  const link = await page.getAttribute("#link a", "href");
  await page.goto(link);
  await page.click("button");
  await page.waitForURL(`${BASE}/${slug}/`);
  const { id } = good(await api(page, "GET", `/api/at/${slug}`));
  const t = `/t/${id}/api`;
  assert.deepEqual(
    [(await api(page, "GET", `${t}/docs`)).body.me.role, (await api(page, "GET", `${t}/docs`)).body.me.passkey],
    ["viewer", "create"],
  );
  step("owner: a trip made on /setup, its invitation, Join; no owner's rights yet");
  await page.goto(`${BASE}/setup`);
  await page.evaluate(readFileSync("scripts/import-token.console.js", "utf8"));
  await page.fill("#import-slug", slug);
  await page.getByText("Make the token").click();
  await page.getByText("Passkey created. The token is ready").waitFor();
  assert.equal(good(await api(page, "GET", `${t}/docs`)).me.role, "owner");
  step("owner: passkey and import token with scripts/import-token.console.js");
  const other = await chrome.newContext(opts);
  const second = await other.newPage();
  const cdp2 = await other.newCDPSession(second);
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  assert.equal(credentials.length, 2); // the host's and the owner's
  await cdp2.send("WebAuthn.enable");
  const a2 = (
    await cdp2.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
  ).authenticatorId;
  const mine = credentials.find((c) => Buffer.from(c.userHandle, "base64").toString().startsWith(`${id}~`));
  await cdp2.send("WebAuthn.addCredential", { authenticatorId: a2, credential: mine });
  await second.goto(`${BASE}/setup`);
  await second.click("#signin");
  await second.waitForURL(`${BASE}/${slug}/`);
  assert.equal(good(await api(second, "GET", `${t}/docs`)).me.role, "owner");
  step("owner: a new device signs in with the synced passkey alone");
  await cdp2.send("WebAuthn.setUserVerified", { authenticatorId: a2, isUserVerified: false });
  const options = good(await api(second, "POST", `${t}/passkeys/options`, { purpose: "confirm" }));
  const weak = await second.evaluate(async (o) => {
    try {
      return /** @type {any} */ (
        await navigator.credentials.get({
          publicKey: PublicKeyCredential.parseRequestOptionsFromJSON({ ...o, userVerification: "discouraged" }),
        })
      ).toJSON();
    } catch (e) {
      return e.name;
    }
  }, options);
  assert.ok(typeof weak === "object", String(weak));
  assert.equal((await api(second, "POST", `${t}/passkeys/confirm`, { response: weak })).status, 403);
  step("a passkey used without face, fingerprint or PIN is refused");

  /* ---------- WebKit: a friend ---------- */
  good(await api(page, "PUT", `${t}/doc/places/cafe`, { name: "Invented cafe", cat: "food" }));
  const invite = good(await api(page, "POST", `${t}/people`, { name: "Ben", role: "editor" })).join;
  let safari = await webkit.launchPersistentContext(dir, opts);
  let ben = await safari.newPage();
  await ben.goto(invite);
  const signIns = async () => (await safari.cookies()).filter(({ name }) => name.startsWith("__Host-"));
  assert.deepEqual(await signIns(), [], "opening an invitation signs nobody in");
  await ben.click("button");
  await ben.waitForURL(`${BASE}/${slug}/`);
  const [cookie, ...more] = await signIns();
  assert.equal(more.length, 0);
  assert.deepEqual(
    [cookie.name, cookie.path, cookie.secure, cookie.httpOnly, cookie.sameSite, cookie.domain],
    [`__Host-tm_${id}`, "/", true, true, "Lax", new URL(BASE).hostname],
  );
  assert.ok(cookie.expires * 1000 > Date.now() + 300 * 86_400_000);
  assert.equal(await ben.evaluate(() => document.cookie), "");
  assert.equal(good(await api(ben, "GET", `${t}/docs`)).me.name, "Ben");
  step(
    "WebKit: Join sets one cookie to sign in with (__Host-, Secure, HttpOnly, Lax, a year), no script can read it, and it signs Ben in",
  );
  await safari.close();
  safari = await webkit.launchPersistentContext(dir, opts);
  ben = await safari.newPage();
  await ben.goto(`${BASE}/t/${id}/`);
  assert.equal(ben.url(), `${BASE}/${slug}/`);
  step("WebKit: still signed in after the browser was closed; /t/<id>/ leads to the trip");
  await listen(ben, id);
  await listen(page, id);
  good(await api(page, "PATCH", `${t}/doc/places/cafe`, { notes: "from Chromium" }));
  await heard(ben, "doc");
  good(await api(ben, "PATCH", `${t}/doc/places/cafe`, { done: true }));
  await page.waitForFunction(() => /** @type {any} */ (window).got.some((m) => m.data?.done));
  step("WebKit and Chromium: live sockets under the page's own policy, changes both ways");

  // another site: a link there works, a request or a form from there does not
  const evil = createServer((_q, r) => {
    r.setHeader("content-type", "text/html");
    r.end(`<a href="${BASE}/t/${id}/">go</a><form method="post" action="${BASE}${t}/me"><button>send</button></form>`);
  });
  await new Promise((r) => evil.listen(0, "127.0.0.1", () => r(null)));
  const site = `http://127.0.0.1:${/** @type {any} */ (evil.address()).port}/`;
  // in Chromium, as the owner: Playwright's WebKit stops with an error of its own when a page goes from one site to another
  const link1 = await other.newPage();
  await link1.goto(site);
  await Promise.all([link1.waitForURL(`${BASE}/${slug}/`), link1.click("a")]);
  const form = await other.newPage();
  const sent = other.waitForEvent("response", (r) => r.url() === `${BASE}${t}/me`);
  await form.goto(site);
  await form.click("button");
  assert.ok([401, 403].includes((await sent).status()), "a form from another site");
  const reader = await safari.newPage();
  await reader.goto(site);
  assert.equal(
    await reader.evaluate(async (u) => {
      try {
        await fetch(u, { credentials: "include" });
        return "read";
      } catch {
        return "refused";
      }
    }, `${BASE}${t}/docs`),
    "refused",
  );
  evil.close();
  step("another site: a link opens the trip, a form is refused (Chromium), a request can't be read (WebKit)");

  await ben.goto(`${BASE}/${slug}/`);
  await listen(ben, id);
  const { id: benId } = good(await api(page, "GET", `${t}/people`)).find((p) => p.name === "Ben");
  good(await api(page, "POST", `${t}/people/${benId}/signout`));
  await heard(ben, "signedout");
  await heard(ben, "closed");
  assert.equal(await ben.evaluate(() => /** @type {any} */ (window).got.find((m) => m.type === "closed").code), 4001);
  assert.equal((await api(ben, "GET", `${t}/docs`)).status, 401);
  assert.equal((await api(ben, "GET", `/api/at/${slug}`)).status, 404);
  step("WebKit: signed out by the owner: told at once, the socket closed (4001), 401 from then on");
  await safari.close();
  assert.deepEqual(problems, []);
  step("nothing was blocked by the pages' own security policy");
} catch (e) {
  failed = true;
  console.error(String(e.stack).replace(/~[\w-]{16,}/g, "~*"));
} finally {
  await chrome.close();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
