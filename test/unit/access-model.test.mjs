// People and their access as a state machine: thousands of random steps (invite, join, codes, passkeys, roles, removing,
// bringing back, signing out, days passing), and after each one the rules that must always hold. A failure names the seed
// and the last steps. Invented people.
import assert from "node:assert/strict";
import test from "node:test";
import { actingRole, cookieName } from "../../lib/schema.js";
import { authenticate, signInWithCode } from "../../worker/auth.js";
import { join } from "../../worker/join.js";
import { passkeysOf, savePasskey } from "../../worker/passkeys.js";
import { newToken } from "../../worker/tokens.js";
import { countBytes, getMeta } from "../../worker/trip/db.js";
import * as accessLog from "../../worker/trip/access-log.js";
import * as invitesOf from "../../worker/trip/invites.js";
import * as peopleOf from "../../worker/trip/people.js";
import * as sessionsOf from "../../worker/trip/sessions.js";
import { memoryDb } from "./auth-helpers.mjs";

/** What the files of worker/trip/ about people do. */
const P = { ...peopleOf, ...invitesOf, ...sessionsOf, ...accessLog };
const TRIP = "trip01";
const SITE = "https://trips.example";
const DAY = 86_400_000;
const NAMES = ["Ann", "Ben", "Cleo", "Dan", "Eva"];
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

/** What must hold whatever happened. */
function check(db, now, hadOwner) {
  const all = (sql, ...a) => /** @type {any[]} */ (db.all(sql, ...a));
  const people = all("SELECT * FROM people");
  const here = people.filter((p) => !p.revoked_at);
  const sessions = all("SELECT * FROM sessions WHERE revoked_at IS NULL");
  const live = P.listInvites(db, now);
  const keys = all("SELECT * FROM passkeys");
  if (hadOwner)
    assert.ok(
      here.some((p) => p.role === "owner" && keys.some((k) => k.person_id === p.id)),
      "the trip has an owner with a passkey",
    );
  for (const p of people.filter((x) => x.revoked_at)) {
    assert.ok(p.role !== "owner" && !p.owner_until && !p.token_hash, `${p.name}, removed, has no rights left`);
    for (const t of ["sessions", "invites", "passkeys"])
      assert.equal(all(`SELECT 1 FROM ${t} WHERE person_id = ?`, p.id).length, 0, `${p.name}, removed, has no ${t}`);
  }
  for (const p of here) {
    assert.ok(!(p.role === "owner" && p.owner_until), `${p.name} is an owner or is to be one`);
    if (p.role !== "owner")
      assert.ok(
        !keys.some((k) => k.person_id === p.id) && !sessions.some((s) => s.person_id === p.id && s.passkey_at),
        `${p.name} is no owner and has nothing of one`,
      );
    assert.ok(live.filter((i) => i.person_id === p.id).length <= 1, `${p.name} has one invitation`);
    if (
      all(
        "SELECT enroll FROM invites WHERE person_id = ? AND revoked_at IS NULL AND uses = 0 AND expires_at > ?",
        p.id,
        now,
      )[0]?.enroll
    )
      assert.ok(p.role === "owner" || p.owner_until, `${p.name}'s invitation is an owner's only for an owner`);
  }
  assert.ok(live.filter((i) => !i.person_id).length <= 1, "one group link");
  assert.ok(all("SELECT 1 FROM invites WHERE uses > max_uses").length === 0, "no invitation is used too often");
  assert.equal(new Set(here.map((p) => p.name.toLowerCase())).size, here.length, "names are unique");
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db), "the bytes are counted right");
}

async function walk(seed, steps) {
  const db = memoryDb();
  const rnd = random(seed);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const log = [];
  let now = 1_800_000_000_000;
  let hadOwner = false;
  let keys = 0;
  const phones = Array.from({ length: 7 }, () => ({ cookie: "" }));
  const links = /** @type {string[]} */ ([]);
  const codes = /** @type {string[]} */ ([]);
  const req = (d, init = {}) =>
    new Request(`${SITE}/t/${TRIP}/api/docs`, { ...init, headers: { Cookie: d.cookie, Origin: SITE } });
  const actor = (d) => authenticate(db, req(d), { tripId: TRIP, now });
  const anyone = () => {
    const all = /** @type {any[]} */ (db.all("SELECT * FROM people ORDER BY rowid"));
    const waiting = all.filter((p) => p.owner_until);
    return pick(waiting.length && rnd() < 0.4 ? waiting : all);
  };
  const took = (d, c) => {
    d.cookie = c.split(";")[0];
  };
  /** The phones where an owner is signed in. */
  const owners = async () => {
    const out = [];
    for (const d of phones) {
      const a = await actor(d);
      if (a?.sessionId && P.personOf(db, a.id)?.role === "owner") out.push(d);
    }
    return out;
  };
  const link = async (make) => {
    const { token, hash } = await newToken(TRIP);
    const r = make(hash);
    if (!("error" in r)) links.push(token);
    return r.error || "made";
  };
  /** A step of an owner, checked the way the routes do it. */
  const owner = (fresh, change) => async (d) => {
    const a = await actor(d);
    if (!a) return "nobody";
    const no = P.ownerCheck(db, a, now, { fresh });
    return no ? no.error : ((await change(a)) ?? "done");
  };
  const said = (r) => r.error || "done";
  /** @type {Record<string, (d: {cookie: string}, token?: string) => any>} */
  const STEPS = {
    add: owner(true, (by) =>
      link((tokenHash) =>
        db.tx(() => {
          const p = P.addPerson(db, {
            by,
            now,
            name: pick(NAMES),
            role: pick(["viewer", "member", "editor", "owner"]),
            maxDevices: pick([1, 1, 2]),
          });
          return "error" in p ? p : P.makeInvite(db, { by, now, tokenHash, person: p.id, days: pick([1, 7, 30]) });
        }),
      ),
    ),
    assistant: owner(true, async (by) =>
      said(P.addPerson(db, { by, now, name: "Claude", role: "assistant", tokenHash: (await newToken(TRIP)).hash })),
    ),
    invite: owner(true, (by) =>
      link((tokenHash) => P.makeInvite(db, { by, now, tokenHash, person: anyone().id, days: pick([1, 7, 30]) })),
    ),
    group: owner(false, (by) =>
      link((tokenHash) =>
        P.makeInvite(db, { by, now, tokenHash, role: pick(["viewer", "member", "editor"]), max_uses: pick([1, 2, 5]) }),
      ),
    ),
    cancel: owner(false, (by) =>
      said(P.endInvite(db, { by, now, id: pick(db.all("SELECT id FROM invites ORDER BY rowid"))?.id || "" })),
    ),
    role: owner(true, (by) =>
      said(
        P.changePerson(db, {
          by,
          now,
          id: anyone().id,
          patch: { role: pick(["viewer", "member", "editor", "owner"]) },
        }),
      ),
    ),
    /** Someone who is signed in becomes an owner, passkey and all. */
    crown: owner(true, async (by) => {
      const d = pick(phones);
      const a = await actor(d);
      if (!a?.sessionId) return "nobody there";
      const r = P.changePerson(db, { by, now, id: a.id, patch: { role: "owner" } });
      return "error" in r ? r.error : STEPS.passkey(d);
    }),
    rename: owner(false, (by) =>
      said(
        P.changePerson(db, { by, now, id: anyone().id, patch: { name: pick(NAMES), max_devices: pick([1, 1, 3]) } }),
      ),
    ),
    remove: owner(true, (by) => said(P.removePerson(db, { by, now, id: anyone().id }))),
    restore: owner(false, (by) => said(P.restorePerson(db, { by, now, id: anyone().id }))),
    out: owner(false, (by) => said(P.signOutPerson(db, { by, now, id: anyone().id, except: by.sessionId }))),
    lockdown: owner(true, (by) =>
      rnd() < 0.2
        ? said(sessionsOf.signOutEveryone(db, { by, now, except: by.sessionId, assistants: rnd() < 0.5 }))
        : "not now",
    ),
    /** Someone who is signed in gets an invitation for one more phone. */
    more: owner(true, async (by) => {
      const a = await actor(pick(phones));
      if (!a?.sessionId) return "nobody there";
      const r = await link((tokenHash) => P.makeInvite(db, { by, now, tokenHash, person: a.id }));
      return r === "made" ? STEPS.join(pick(phones), links[links.length - 1]) : r;
    }),
    async join(d, token = rnd() < 0.6 ? links[links.length - 1] : pick(links)) {
      const before = (await actor(d))?.id;
      const one = db.all("SELECT * FROM people");
      const counts = Object.fromEntries(
        one.map((p) => [p.id, P.listPeople(db, true, now).find((x) => x.id === p.id)?.devices?.length]),
      );
      const res = await join(
        new Request(`${SITE}/join/${token}`, {
          method: "POST",
          headers: { Origin: SITE, Cookie: d.cookie },
          body: new URLSearchParams({ name: pick(NAMES), ...(rnd() < 0.3 ? { once: "o".repeat(32) } : {}) }),
        }),
        { db, tripId: TRIP, secret: token.split("~")[1], now },
      );
      const c = res.headers.get("Set-Cookie");
      if (c && res.status === 303) took(d, c); // (the page with the form has a cookie of its own)
      const a = await actor(d);
      if (res.status === 303) assert.ok(a, "whoever is let in is signed in");
      else assert.equal(a?.id, before, "a refusal changes nothing here");
      if (a) {
        const p = /** @type {any} */ (P.personOf(db, a.id));
        const n = P.listPeople(db, true, now).find((x) => x.id === a.id)?.devices?.length || 0;
        assert.ok(
          p.role === "owner" || p.owner_until || n <= Math.max(p.max_devices, counts[a.id] || 0),
          "no more devices than allowed",
        );
      }
      return res.status;
    },
    async code(d) {
      const a = await actor(d);
      if (!a?.sessionId) return "nobody";
      P.keepCode(db, { personId: a.id, sessionId: a.sessionId, expiresAt: now + 600_000 });
      codes.push(a.id);
      return "made";
    },
    async useCode(d) {
      const personId = pick(codes);
      if (!personId) return "none";
      const r = await signInWithCode(req(d), { db, tripId: TRIP, personId, now });
      if ("error" in r) return r.error;
      took(d, r.cookie);
      const a = await actor(d);
      assert.equal(a?.id, personId);
      assert.notEqual(a?.role, "owner", "a code never brings an owner's rights");
      return "in";
    },
    async passkey(d) {
      // as POST passkeys does, without the cryptography
      const a = await actor(d);
      const at = a?.sessionId && P.sessionOf(db, a.sessionId);
      const why = at && P.whyCreatePasskey(at.person, at.session, now);
      if (!at || !why) return "refused";
      if (at.person.role === "owner" && why === "add" && passkeysOf(db, at.person.id).length > 3) return "enough";
      db.tx(() => {
        if (why === "enroll") db.run("DELETE FROM passkeys WHERE person_id = ?", at.person.id);
        savePasskey(
          db,
          at.person.id,
          /** @type {any} */ ({ id: `k${++keys}`, handle: "h", publicKey: new Uint8Array([1]), alg: -7, counter: 0 }),
          { now },
        );
        P.passkeyCreated(db, { ...at, why, now });
      });
      hadOwner = true;
      assert.equal((await actor(d))?.role, "owner");
      return why;
    },
    async confirm(d) {
      // as POST passkeys/confirm
      const a = await actor(d);
      const at = a?.sessionId && P.sessionOf(db, a.sessionId);
      if (!at || at.person.role !== "owner") return "refused";
      assert.ok(passkeysOf(db, at.person.id).length, "an owner always has a passkey to show");
      db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, at.session.id);
      return "checked";
    },
    async leave(d) {
      const a = await actor(d);
      if (!a?.sessionId) return "nobody";
      P.endSessions(db, a.id, now, { sessionId: a.sessionId });
      return "out";
    },
    host: async () =>
      rnd() < 0.1 || !(await owners()).length ? link((tokenHash) => P.ownerInvite(db, { now, tokenHash })) : "not now",
    /** An owner who lost every passkey comes back with the host's invitation. */
    async lost(d) {
      await link((tokenHash) => P.ownerInvite(db, { now, tokenHash }));
      await STEPS.join(d, links[links.length - 1]);
      return STEPS.passkey(d);
    },
    wait() {
      now += pick([1, 60_000, 6 * 60_000, DAY, 8 * DAY]);
      if (rnd() < 0.3) P.purgeAccess(db, now);
      return "later";
    },
  };
  try {
    log.push(await link((tokenHash) => P.firstOwner(db, { now, name: "Olga", tokenHash })));
    const [first] = phones;
    took(
      first,
      /** @type {string} */ (
        (
          await join(
            new Request(`${SITE}/join/${links[0]}`, {
              method: "POST",
              headers: { Origin: SITE },
              body: new URLSearchParams(),
            }),
            { db, tripId: TRIP, secret: links[0].split("~")[1], now },
          )
        ).headers.get("Set-Cookie")
      ),
    );
    await STEPS.passkey(first);
    for (let i = 0; i < steps; i++) {
      const what = pick([...Object.keys(STEPS), "join", "join", "join", "passkey", "role", "add"]);
      const can = await owners();
      const d =
        can.length && rnd() < 0.6 && !["join", "useCode", "leave", "passkey"].includes(what) ? pick(can) : pick(phones); // or nearly every step would be refused
      if (what !== "passkey" && rnd() < 0.7) await STEPS.confirm(d);
      log.push(`${what}(${phones.indexOf(d)}) ${await STEPS[what](d)}`);
      check(db, now, hadOwner);
      for (const x of phones) {
        const a = await actor(x);
        const need = a && P.passkeyNeed(db, a, now);
        const at = a?.sessionId && P.sessionOf(db, a.sessionId);
        if (at) assert.equal(a.role, actingRole(at.person, at.session));
        if (need === "create")
          assert.ok(P.whyCreatePasskey(at.person, at.session, now), "who is asked to make a passkey may do it");
        if (need === "confirm") assert.ok(passkeysOf(db, a.id).length, "who is asked to show a passkey has one");
        if (x.cookie) assert.ok(x.cookie.startsWith(cookieName(TRIP)));
      }
    }
    return log;
  } catch (e) {
    throw new Error(`seed ${seed}, after: ${log.slice(-12).join(" · ")}\n${/** @type {Error} */ (e).message}`, {
      cause: e,
    });
  }
}

test("whatever people do, and in whatever order, the rules about access hold", async () => {
  const seen = new Set();
  for (let seed = 1; seed <= Number(process.env.SEEDS || 10); seed++)
    for (const l of await walk(seed, 150)) seen.add(l.replace(/\(\d\)/, ""));
  for (const l of [
    "join 303",
    "more 403",
    "more 303",
    "join 404",
    "join 400",
    "useCode in",
    "useCode unauthorized",
    "useCode forbidden",
    "crown owner",
    "passkey add",
    "lost enroll",
    "remove done",
    "restore done",
    "role done",
    "role invalid_argument",
    "remove invalid_argument",
    "add owner_only",
  ])
    assert.ok(seen.has(l), `the walk came by "${l}"`);
});
