// The auth code in the real Workers runtime (wrangler dev), which `npm test` doesn't start:
//   node test/unit/auth-runtime.mjs [port]
// 1. auth.test.mjs inside a Durable Object, on its SQLite. 2. In real browsers: invitations and __Host- cookies in
// Chromium and WebKit, and, in Chromium with a virtual authenticator, an owner's passkey from first to last.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";

const PORT = process.argv[2] || "8822";
const SITE = `http://localhost:${PORT}`;
const here = import.meta.dirname;
const wrangler = join(here, "../../node_modules/wrangler/bin/wrangler.js");
/** Run fn while `wrangler dev` serves one of the configurations, then stop it. */
async function serve(config, fn) {
  const state = mkdtempSync(join(tmpdir(), "auth-runtime-"));
  const p = spawn(
    process.execPath,
    [
      wrangler,
      "dev",
      "-c",
      join(here, "auth-runtime", config),
      "--port",
      PORT,
      "--inspector-port",
      "0",
      "--persist-to",
      state,
      "--show-interactive-dev-session=false",
    ],
    { env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", CI: "1" } },
  );
  let out = "";
  let over = false;
  const exit = new Promise((ok) =>
    p.on("exit", () => {
      over = true;
      ok();
    }),
  );
  for (const s of [p.stdout, p.stderr])
    s.on("data", (d) => {
      out += d;
    });
  try {
    for (const until = Date.now() + 120_000; !out.includes("Ready on"); await new Promise((ok) => setTimeout(ok, 200)))
      if (over || Date.now() > until) throw new Error(`wrangler dev did not start:\n${out}`);
    await fn();
  } catch (e) {
    console.error(out.slice(-3000));
    throw e;
  } finally {
    p.kill("SIGTERM");
    await exit;
    rmSync(state, { recursive: true, force: true });
  }
}
const done = (text) => console.log(`ok  ${text}`);

/** In the page: call the API, and make or use a passkey the way the app will. */
const api = (page, method, path, body) =>
  page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch(p, { method: m, ...(b ? { body: JSON.stringify(b) } : {}) });
      const d = await r.json();
      return Array.isArray(d) ? d : { status: r.status, ...d };
    },
    [method, path, body],
  );
const T = "/t/trip01/api/";
const create = (page) =>
  page.evaluate(async (T) => {
    const post = async (p, b) => {
      const r = await fetch(T + p, { method: "POST", body: JSON.stringify(b) });
      return { status: r.status, ...(await r.json()) };
    };
    const o = await post("passkeys/options", { purpose: "create" });
    if (o.error) return o;
    const key = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(o) });
    return post("passkeys", { response: key.toJSON(), label: "Test key" });
  }, T);
const use = (page, optionsPath, answerPath) =>
  page.evaluate(
    async ([a, b]) => {
      const post = async (p, x) => {
        const r = await fetch(p, { method: "POST", body: JSON.stringify(x) });
        return { status: r.status, ...(await r.json()) };
      };
      const o = await post(a, { purpose: "confirm" });
      const key = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(o) });
      const response = key.toJSON();
      const first = await post(b, { response });
      return { ...first, replayed: (await post(b, { response })).status };
    },
    [optionsPath, answerPath],
  );
const confirm = (page) => use(page, `${T}passkeys/options`, `${T}passkeys/confirm`);
const signIn = (page) => use(page, "/api/passkey/options", "/api/passkey");
const role = async (page) => (await api(page, "GET", `${T}whoami`)).role;
async function ownerLink() {
  return SITE + (await (await fetch(`${SITE}/__owner-link`)).json()).join;
}
/** Press Join on an invitation's page. */
async function press(page, link) {
  await page.goto(link);
  await page.getByRole("button", { name: "Join the trip" }).click();
  await page.waitForURL(`${SITE}/t/trip01/`);
}

await serve("tests.jsonc", async () => {
  const r = await (await fetch(SITE)).json();
  assert.deepEqual(r.failed, []);
  assert.ok(r.run > 20);
  done(`auth.test.mjs in a Durable Object: ${r.run} tests`);
});

await serve("site.jsonc", async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const add = (isUserVerified = true) =>
      cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified,
          automaticPresenceSimulation: true,
        },
      });
    const { authenticatorId } = await add();

    await press(page, await ownerLink());
    const cookie = (await context.cookies()).find((c) => c.name.startsWith("__Host-"));
    assert.deepEqual(
      [cookie.name, cookie.secure, cookie.httpOnly, cookie.sameSite, cookie.path],
      ["__Host-tm_trip01", true, true, "Lax", "/"],
    );
    assert.equal(await role(page), "viewer");
    assert.equal((await api(page, "POST", `${T}people`, { name: "Ann", role: "member" })).error, "owner_only");
    const made = await create(page);
    assert.equal(made.status, 200, JSON.stringify(made));
    assert.equal(await role(page), "owner");
    done("Chromium: the invitation, its cookie, and a passkey that makes an owner");

    const again = await confirm(page);
    assert.deepEqual([again.status, again.replayed], [200, 403]);
    await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
    assert.match(
      await confirm(page).then(
        (r) => `status ${r.status}`,
        (e) => String(e),
      ),
      /NotAllowedError|status 403/,
    );
    await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
    done("confirming works once per challenge, and not without user verification");

    const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    assert.equal(credentials.length, 1);
    assert.match(Buffer.from(credentials[0].userHandle, "base64").toString(), /^trip01~/);
    await context.clearCookies();
    await page.goto(SITE);
    assert.equal((await api(page, "GET", `${T}whoami`)).status, 401);
    const signed = await signIn(page);
    assert.deepEqual([signed.status, signed.replayed], [200, 401]);
    assert.equal(await role(page), "owner");
    done("signing in with the passkey alone");

    const { join: ann } = await api(page, "POST", `${T}people`, { name: "Ann", role: "member" });
    const { code } = await api(page, "POST", `${T}me/code`);
    for (const [name, type] of [
      ["Chromium", null],
      ["WebKit", webkit],
    ]) {
      const b = type ? await type.launch() : browser;
      try {
        // WebKit keeps no Secure cookie from http://localhost, so there only the pages can be checked
        const c = await b.newContext();
        const p = await c.newPage();
        const link = type ? (await api(page, "POST", `${T}people`, { name: "Ben", role: "viewer" })).join : ann;
        await p.goto(link);
        assert.match(await p.textContent("h1"), /invited, (Ann|Ben)/);
        const posted = p.waitForResponse((r) => r.request().method() === "POST");
        await p.getByRole("button", { name: "Join the trip" }).click();
        const res = await posted;
        if (type) {
          // like any browser that keeps no cookies: the page says so, and the invitation is not used up
          assert.equal(res.status(), 400);
          await p.getByRole("alert").filter({ hasText: "doesn’t keep the sign-in" }).waitFor();
          assert.equal((await p.goto(link)).status(), 200);
          done(`${name}: without the cookies nothing is used up, and the page says why`);
          continue;
        }
        assert.equal(res.status(), 303);
        await p.waitForURL(`${SITE}/t/trip01/`);
        assert.ok((await c.cookies()).some((x) => x.name === "__Host-tm_trip01"));
        await p.goto(link);
        assert.equal(p.url(), `${SITE}/t/trip01/`, "on this device the used link leads to the trip");
        const stranger = await (await b.newContext()).newPage();
        await stranger.goto(link);
        assert.match(await stranger.textContent("h1"), /doesn’t work any more/);
        done(`${name}: joining works once, and the __Host- cookie is kept`);
      } finally {
        if (type) await b.close();
      }
    }

    const phone = await browser.newContext();
    const pp = await phone.newPage();
    await pp.goto(SITE);
    assert.equal((await api(pp, "POST", "/api/code", { code: code.toLowerCase() })).status, 200);
    assert.equal(await role(pp), "viewer");
    assert.equal((await api(pp, "POST", "/api/code", { code })).status, 401);
    done("an owner's code signs in once, without an owner's rights");

    // The host's recovery invitation, on a device that still has the old passkey, then on one that has none.
    const recover = async () => {
      await press(page, await ownerLink());
      assert.equal(await role(page), "viewer");
      const made = await create(page);
      assert.equal(made.status, 200, JSON.stringify(made));
      assert.equal(await role(page), "owner");
      assert.deepEqual(
        (await api(page, "GET", `${T}passkeys`)).map((k) => k.id),
        [made.id],
      );
      return made.id;
    };
    const second = await recover();
    const kept = (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials;
    assert.deepEqual(
      kept.map((c) => Buffer.from(c.credentialId, "base64").toString("base64url")),
      [second],
      "the device replaced its old key",
    );
    assert.equal((await api(pp, "GET", `${T}whoami`)).status, 401);
    assert.equal((await confirm(page)).status, 200);
    assert.match(
      await create(page).then(
        (r) => `status ${r.status}`,
        (e) => String(e),
      ),
      /InvalidStateError/,
      "adding one: a device holds one key",
    );
    done("recovery on a device with the old passkey: the new one replaces it and ends the other sessions");
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
    await add();
    await recover();
    done("recovery on a device without a passkey");
  } finally {
    await browser.close();
  }
});
