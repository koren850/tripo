// Who may do what: every route, called once by each role, against the rules in docs/CONTRACTS.md ("Roles", "Signing in"), docs/API.md
// and docs/SECURITY.md, on a running Worker (test/api.sh roles). The routes and tools come from the routers themselves: one without a
// row here fails the test. A refused call must also change nothing and show nothing of the trip.
import "../unit/workers-stub.mjs"; // first: the routers import "cloudflare:workers"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { before } from "node:test";
import {
  addPerson,
  confirm,
  createPasskey,
  newHost,
  reopenSetup,
  newTrip,
  ok,
  passkey as newKey,
  phone,
  signIn,
} from "./helpers.mjs";

const { ROUTES: TRIP } = await import("../../worker/trip/object.ts");
const { ROUTES: HOST } = await import("../../worker/host/handle.ts");
const { TOOLS } = await import("../../worker/mcp/server.ts");
const names = (table) => table.map((r) => `${r.method} ${r.parts.join("/")}`).sort();
const MARK = "Hidden cove"; // in the trip's title and its place: no refusal may show it
const MIN = 60_000;
const KEY = "a".repeat(64);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
const photo = () => {
  const f = new FormData();
  f.set("full", new Blob([JPEG], { type: "image/jpeg" }), "a.jpg");
  return f;
};
const spot = { cat: "food", lat: 41.15, lng: -8.61 };

/* ---------- the people ---------- */
/** Signed in to the trip. unconfirmed: the owner on a phone where the passkey was not checked, who counts as a viewer. */
const INSIDE = ["viewer", "member", "editor", "owner", "unconfirmed"];
/** visitor: no sign-in. elsewhere: the owner of another trip. host: whoever runs the site. assistant: this trip's connector token. */
const OUTSIDE = ["visitor", "elsewhere", "host", "assistant"];
let host, other, main;

/** A trip with someone in every role. empty: without places, as an import needs it. */
async function cast({ empty = false } = {}) {
  const t = await newTrip(host, { name: MARK });
  const p = { owner: t.owner, visitor: phone(), elsewhere: other.owner, host, unconfirmed: phone() };
  for (const [role, name] of [
    ["viewer", "Vera"],
    ["member", "Milo"],
    ["editor", "Edda"],
  ])
    p[role] = await addPerson(t, name, role);
  const gus = await addPerson(t, "Gus", "member");
  const bot = await addPerson(t, "Helper", "assistant"); // Gus: someone else, for "others' marks and pins"
  ok(await p.unconfirmed.post("/api/code", { code: ok(await t.api(t.owner, "POST", "me/code")).code }));
  p.owner.id = p.unconfirmed.id = ok(await t.api(t.owner, "GET", "docs")).me.id;
  const all = {
    ...t,
    p,
    gus,
    bot,
    checked: Date.now(),
    as: (role, m, path, body, headers = {}) =>
      (role === "assistant" ? phone() : p[role]).call(m, `/t/${t.id}/api/${path}`, body, {
        ...(role === "assistant" ? { Authorization: `Bearer ${bot.token}` } : {}),
        ...headers,
      }),
  };
  if (!empty) {
    ok(await t.api(t.owner, "PUT", "doc/places/cove", { ...spot, name: MARK }));
    all.photo = ok(await t.api(t.owner, "POST", "upload", photo())).id;
  }
  return all;
}
/** What the owner sees of the trip: documents, people with their devices, invitations. */
const state = async (t) => [
  ok(await t.api(t.owner, "GET", "docs")),
  ok(await t.api(t.owner, "GET", "people")),
  ok(await t.api(t.owner, "GET", "invites")),
];
const victim = (role) => async (t) => (await addPerson(t, `Zoe ${++n}`, role)).id;
let n = 0;

before(async () => {
  host = await newHost();
  other = await newTrip(host, { name: "Another trip", owner: "Ben" });
  main = await cast();
});

/* ---------- a trip's routes ---------- */
const ALL = INSIDE.join(" ");
const WRITERS = "owner editor";
const JOINERS = "owner editor member";
const OWNER = "owner";
const NOBODY = "";
/**
 * may: who the documents allow. Everyone else inside gets a 403, everyone outside a 401.
 * what: which rule, when a route has several · at(x, role, t): the path, else the route's own · body(x, role, t)
 * first(t): makes what the call needs → x · yes: the answer that shows the door was open, when not a 200
 * no: other refusals than 403 · but: {role: status} · see(body, role): what the answer may hold · apart: in a trip of its own
 */
const RULES = {
  "GET docs": [{ may: ALL, see: (b, role) => assert.equal(b.me.role, role === "unconfirmed" ? "viewer" : role) }],
  "PUT doc/:col/:id": [
    {
      what: "add a place",
      may: WRITERS,
      at: (_, role) => `doc/places/by-${role}`,
      body: () => ({ ...spot, name: "Cafe" }),
    },
    {
      what: "put a deleted place back",
      may: OWNER,
      at: (id) => `doc/places/${id}`,
      body: () => ({ ...spot, name: "Back" }),
      first: deleted,
    },
    {
      what: "own mark",
      may: JOINERS,
      at: (_, role, t) => `doc/marks/cove.${t.p[role]?.id || "x"}`,
      body: () => ({ want: true }),
    },
    {
      what: "someone else's mark",
      may: NOBODY,
      at: (_x, _r, t) => `doc/marks/cove.${t.gus.id}`,
      body: () => ({ want: true }),
    },
    {
      what: "own comment",
      may: JOINERS,
      at: (_, role, t) => `doc/comments/cove.${t.p[role]?.id || "x"}.one`,
      body: () => ({ text: "Nice" }),
    },
    {
      what: "a comment in someone else's name",
      may: NOBODY,
      at: (_x, _r, t) => `doc/comments/cove.${t.gus.id}.one`,
      body: () => ({ text: "Nice" }),
    },
    {
      what: "brief",
      may: WRITERS,
      at: () => "doc/trip/brief",
      body: (_, role) => ({ text: `Written by the ${role}` }),
    },
    {
      what: "a pin or a language, which have routes of their own",
      may: NOBODY,
      no: [400],
      at: () => "doc/meet/x",
      body: () => ({}),
    },
  ],
  "PATCH doc/:col/:id": [
    {
      what: "change a place",
      may: WRITERS,
      at: () => "doc/places/cove",
      body: (_, role) => ({ about: `By the ${role}` }),
    },
    {
      what: "done and notes",
      may: JOINERS,
      at: () => "doc/places/cove",
      body: (_, role) => ({ done: true, notes: `By the ${role}` }),
    },
    { what: "settings", may: OWNER, at: () => "doc/trip/config", body: () => ({ city: "Porto" }) },
    {
      what: "what assistants may do",
      may: OWNER,
      at: () => "doc/trip/config",
      body: () => ({ assistant: { delete: false } }),
    },
  ],
  "DELETE doc/:col/:id": [
    { what: "a place", may: OWNER, at: (id) => `doc/places/${id}`, first: place },
    { what: "a place that an editor added", may: WRITERS, at: (id) => `doc/places/${id}`, first: editorsPlace },
    {
      what: "own mark",
      may: JOINERS,
      at: (_, role, t) => `doc/marks/cove.${t.p[role]?.id || "x"}`,
      first: async (t) => {
        for (const r of JOINERS.split(" ")) ok(await t.as(r, "PUT", `doc/marks/cove.${t.p[r].id}`, { want: true }));
      },
    },
    {
      what: "someone else's mark",
      may: OWNER,
      at: (_x, _r, t) => `doc/marks/cove.${t.gus.id}`,
      first: async (t) => {
        ok(await t.api(t.gus, "PUT", `doc/marks/cove.${t.gus.id}`, { want: true }));
      },
    },
    {
      what: "own comment",
      may: JOINERS,
      at: (_, role, t) => `doc/comments/cove.${t.p[role]?.id || "x"}.two`,
      first: async (t) => {
        for (const r of JOINERS.split(" "))
          ok(await t.as(r, "PUT", `doc/comments/cove.${t.p[r].id}.two`, { text: "Nice" }));
      },
    },
    {
      what: "a comment in someone else's name",
      may: OWNER,
      at: (_x, _r, t) => `doc/comments/cove.${t.gus.id}.two`,
      first: async (t) => {
        ok(await t.api(t.gus, "PUT", `doc/comments/cove.${t.gus.id}.two`, { text: "Nice" }));
      },
    },
    { what: "the settings", may: NOBODY, no: [400, 403], at: () => "doc/trip/config" },
    { what: "the brief", may: NOBODY, no: [400, 403], at: () => "doc/trip/brief" },
  ],
  "GET activity": [
    {
      may: ALL,
      see: (rows, role) =>
        assert.equal(
          rows.some((r) => r.col === "people"),
          role === "owner",
          "people and sign-ins are the owner's to see",
        ),
    },
    { what: "sign-in history", may: OWNER, at: () => "activity?kind=access" },
  ],
  "POST restore": [
    {
      what: "an older version of a place",
      may: WRITERS,
      body: (entry) => ({ entry }),
      first: async (t) => {
        const id = await place(t);
        ok(await t.api(t.owner, "PATCH", `doc/places/${id}`, { name: "Newer" }));
        return entry(t, id, "create");
      },
    },
    {
      what: "a deleted place",
      may: OWNER,
      body: (entry) => ({ entry }),
      first: async (t) => entry(t, await deleted(t), "delete"),
    },
    {
      what: "a place that an editor added and deleted",
      may: WRITERS,
      body: (entry) => ({ entry }),
      first: async (t) => {
        const id = await editorsPlace(t);
        ok(await t.as("editor", "DELETE", `doc/places/${id}`));
        return entry(t, id, "delete");
      },
    },
    {
      what: "a place that an editor added and the owner deleted",
      may: OWNER,
      body: (entry) => ({ entry }),
      first: async (t) => {
        const id = await editorsPlace(t);
        ok(await t.api(t.owner, "DELETE", `doc/places/${id}`));
        return entry(t, id, "delete");
      },
    },
    {
      what: "older settings",
      may: OWNER,
      body: (entry) => ({ entry }),
      first: async (t) => {
        ok(await t.api(t.owner, "PATCH", "doc/trip/config", { city: `Town ${++n}` }));
        return entry(t, "config", "update");
      },
    },
  ],
  "GET undo": [{ may: OWNER, at: () => "undo?hours=1" }],
  "POST undo": [
    {
      may: OWNER,
      body: ({ after, to }) => ({ after, to }),
      first: async (t) => {
        const { to: after } = ok(await t.api(t.owner, "GET", "undo?hours=1"));
        await place(t);
        return { after, to: ok(await t.api(t.owner, "GET", "undo?hours=1")).to };
      },
      see: (r) => assert.equal(r.added, 1),
    },
  ],
  "POST status": [
    {
      what: "archive, and open again",
      may: OWNER,
      apart: true,
      body: () => ({ status: "archived" }),
      see: (r) => assert.equal(r.status, "archived"),
    },
  ],
  "GET attention": [{ may: OWNER }],
  "POST upload": [{ may: WRITERS, body: photo }],
  "GET blob/:id": [{ may: ALL, at: (_x, _r, t) => `blob/${t.photo}` }],
  "POST pack": [{ may: ALL, body: (_x, _r, t) => ({ ids: [t.photo] }) }],
  "GET media": [{ may: ALL }],
  "POST resolve-link": [{ may: WRITERS, yes: 400, body: () => ({ url: "https://example.org/" }) }], // not a map link, so nothing is asked outside
  "POST meet": [{ may: JOINERS, body: () => ({ lat: 41.1, lng: -8.6 }) }],
  "DELETE meet": [
    {
      what: "own pin",
      may: JOINERS,
      first: async (t) => {
        for (const r of JOINERS.split(" ")) ok(await t.as(r, "POST", "meet", { lat: 41, lng: -8 }));
      },
    },
    {
      what: "someone else's pin",
      may: OWNER,
      at: (_x, _r, t) => `meet?id=${t.gus.id}`,
      first: async (t) => {
        ok(await t.api(t.gus, "POST", "meet", { lat: 41, lng: -8 }));
      },
    },
  ],
  "POST me": [{ may: ALL, body: () => ({ lang: "en" }) }],
  "DELETE me": [{ may: ALL, apart: true }],
  "DELETE me/visit": [{ may: NOBODY }], // only the host, on a device of one of the trip's people (isolation.mjs)
  "POST me/code": [{ may: ALL, body: () => ({}) }],
  "GET people": [
    {
      may: ALL,
      see: (list, role) => {
        assert.equal(
          list.some((p) => p.role === "assistant"),
          role === "owner",
        );
        if (role !== "owner")
          for (const p of list)
            assert.deepEqual(
              Object.keys(p).filter((k) => !["id", "name", "role", "lang"].includes(k)),
              [],
              "the others see names and roles",
            );
      },
    },
  ],
  "POST people": [
    { may: OWNER, body: () => ({ name: `Zoe ${++n}`, role: "viewer" }) },
    { what: "an owner", may: OWNER, body: () => ({ name: `Zoe ${++n}`, role: "owner" }) },
    { what: "an assistant", may: OWNER, body: () => ({ name: `Bot ${++n}`, role: "assistant" }) },
  ],
  "PATCH people/:id": [
    { may: OWNER, at: (id) => `people/${id}`, body: () => ({ role: "editor" }), first: victim("viewer") },
    {
      what: "make yourself an owner",
      may: OWNER,
      at: (_, role, t) => `people/${t.p[role]?.id || t.p.viewer.id}`,
      body: () => ({ role: "owner" }),
    },
  ],
  "DELETE people/:id": [{ may: OWNER, at: (id) => `people/${id}`, first: victim("viewer") }],
  "POST people/:id/restore": [
    {
      may: OWNER,
      at: (id) => `people/${id}/restore`,
      first: async (t) => {
        const id = await victim("viewer")(t);
        ok(await t.api(t.owner, "DELETE", `people/${id}`));
        return id;
      },
    },
  ],
  "POST people/:id/signout": [{ may: OWNER, at: (id) => `people/${id}/signout`, first: victim("viewer") }],
  "POST people/:id/token": [{ may: OWNER, at: (id) => `people/${id}/token`, first: victim("assistant") }],
  "GET invites": [{ may: OWNER }],
  "POST invites": [
    { what: "the group link", may: OWNER, body: () => ({ role: "viewer" }) },
    { what: "for a person", may: OWNER, body: (_x, _r, t) => ({ person: t.gus.id }) },
  ],
  "DELETE invites/:id": [
    {
      may: OWNER,
      at: (id) => `invites/${id}`,
      first: async (t) => ok(await t.api(t.owner, "POST", "invites", { role: "viewer" })).id,
    },
  ],
  "GET passkeys": [{ may: OWNER }],
  "POST passkeys/options": [
    { what: "create", may: OWNER, body: () => ({ purpose: "create" }) },
    { what: "confirm", may: "owner unconfirmed", body: () => ({ purpose: "confirm" }) },
  ],
  // A challenge is used up by one answer, right or wrong. The others answer one that was made for the owner.
  "POST passkeys": [
    {
      may: OWNER,
      no: [400, 403],
      body: async (_x, _r, t) => ({
        response: newKey().create(ok(await t.api(t.owner, "POST", "passkeys/options", { purpose: "create" }))),
      }),
    },
  ],
  "POST passkeys/confirm": [
    {
      may: "owner unconfirmed",
      apart: true,
      body: async (_, role, t) => ({
        response: t.owner.key.get(
          ok(await t.as(role === "unconfirmed" ? role : "owner", "POST", "passkeys/options", { purpose: "confirm" })),
          { userHandle: t.owner.key.handle },
        ),
      }),
    },
  ],
  "DELETE passkeys/:id": [
    {
      may: OWNER,
      at: (id) => `passkeys/${id}`,
      first: async (t) => {
        await createPasskey(t.owner, `/t/${t.id}/api`);
        return ok(await t.api(t.owner, "GET", "passkeys"))
          .map((k) => k.id)
          .find((id) => id !== t.owner.key.id);
      },
    },
  ],
  "PUT slug": [{ may: OWNER, body: () => ({ slug: `cove-${++n}` }) }],
  "GET stats": [{ may: OWNER }],
  "GET admin/strings": [{ may: OWNER, at: () => "admin/strings?lang=de" }],
  "POST admin/strings": [{ may: OWNER, body: () => ({ lang: "de", name: "Deutsch", strings: { Save: "Speichern" } }) }],
  "POST admin/lockdown": [{ may: OWNER, body: () => ({}), apart: true }],
  "POST admin/free-space": [
    {
      may: OWNER,
      body: () => ({}),
      apart: true,
      first: async (t) => {
        await deleted(t);
      },
    },
  ],
  "GET export": [
    { may: OWNER },
    { what: "history", may: OWNER, at: () => "export?history=0&to=9" },
    { what: "photos", may: OWNER, at: (_x, _r, t) => `export?media=${t.photo}` },
  ],
  "POST import": [
    {
      what: "begin",
      may: OWNER,
      body: () => ({ key: KEY, step: "begin", last: 1000, bytes: 0 }),
      apart: true,
      empty: true,
    },
    {
      what: "an archive without history",
      may: OWNER,
      body: () => ({ key: KEY, step: "begin", last: 0, bytes: 0 }),
      apart: true,
      empty: true,
      see: (b) => assert.equal(b.history, 0),
    },
    {
      what: "cancel",
      may: OWNER,
      body: () => ({ step: "cancel" }),
      apart: true,
      empty: true,
      first: async (t) => {
        ok(await t.api(t.owner, "POST", "import", { key: KEY, step: "begin", last: 0, bytes: 0 }));
      },
      see: (b) => assert.equal(b.cancelled, true),
    },
  ],
  "POST import/token": [{ may: OWNER, body: () => ({}), apart: true, empty: true }],
  "GET live": [{ may: ALL, yes: 426 }], // without asking for a socket; test/api/isolation.mjs opens real ones
};
async function place(t) {
  const id = `spot-${++n}`;
  ok(await t.api(t.owner, "PUT", `doc/places/${id}`, { ...spot, name: "Spot" }));
  return id;
}
async function editorsPlace(t) {
  const id = `spot-${++n}`;
  ok(await t.as("editor", "PUT", `doc/places/${id}`, { ...spot, name: "Spot" }));
  return id;
}
async function deleted(t) {
  const id = await place(t);
  ok(await t.api(t.owner, "DELETE", `doc/places/${id}`));
  return id;
}
async function entry(t, id, action) {
  const row = ok(await t.api(t.owner, "GET", `activity?doc=${id}`)).find((r) => r.action === action);
  assert.ok(row, `${action} of ${id}`);
  return row.id;
}

test("every route of a trip has its rule here", () => assert.deepEqual(Object.keys(RULES).sort(), names(TRIP)));

for (const [route, rules] of Object.entries(RULES))
  for (const rule of rules)
    test(`${route}${rule.what ? `: ${rule.what}` : ""}`, async () => {
      const [method, own] = route.split(" ");
      const may = rule.may.split(" ");
      const t = rule.apart ? await cast(rule) : main;
      if (Date.now() - t.checked > 2 * MIN) {
        ok(await confirm(t.owner, `/t/${t.id}/api`, t.owner.key));
        t.checked = Date.now();
      } // the age of the check is test/api/isolation.mjs's
      const x = await rule.first?.(t);
      const call = async (role) =>
        t.as(role, method, rule.at ? rule.at(x, role, t) : own, await rule.body?.(x, role, t));
      const was = method === "GET" ? null : await state(t);
      for (const role of [...OUTSIDE, ...INSIDE.filter((r) => !may.includes(r))]) {
        const r = await call(role);
        const want = OUTSIDE.includes(role) ? [401] : rule.no || [403];
        assert.ok(
          want.includes(r.status),
          `${role}: ${r.status} instead of ${want.join(" or ")}: ${r.text.slice(0, 200)}`,
        );
        assert.ok(
          !r.text.includes(MARK) && !r.headers.getSetCookie().length,
          `${role}: the refusal gives something away`,
        );
      }
      if (was) assert.deepEqual(await state(t), was, "a refused call changed something");
      for (const role of INSIDE.filter((r) => may.includes(r))) {
        const r = await call(role);
        assert.equal(r.status, rule.yes || 200, `${role}: ${r.text.slice(0, 200)}`);
        rule.see?.(r.body, role);
      }
    });

/* ---------- the host's routes ---------- */
/** setup: has used the setup secret and made no passkey yet. member: someone of a trip, its owner even. */
const HOST_ROLES = ["visitor", "member", "assistant", "setup", "host"];
const EVERYONE = HOST_ROLES.join(" ");
const SESSION = "setup host";
const extra = () => newTrip(host, { name: `Extra ${++n}` }).then((t) => t.id);
/** An assistant of the whole site: its id. */
const helper = async () => ok(await host.post("/api/assistants", { name: `Helper ${++n}` })).id;
/** As above. Without a host's session: 401; with one that has checked no passkey: 403. */
const HOST_RULES = {
  "POST setup": [{ what: "a wrong secret", may: NOBODY, no: [401], body: () => ({ secret: "a wrong secret" }) }], // the right one: test/api/isolation.mjs
  "POST api/code": [{ what: "a wrong code", may: NOBODY, no: [401], body: () => ({ code: "AAAAAAAA" }) }],
  "POST api/passkey/options": [{ may: EVERYONE, body: () => ({}) }],
  "POST api/passkey": [{ what: "no passkey", may: NOBODY, no: [401], body: () => ({ response: {} }) }],
  "GET api/host": [{ may: SESSION, see: (b, role) => assert.equal("log" in b, role === "host") }],
  "POST api/host/passkeys/options": [{ what: "create", may: SESSION, body: () => ({ purpose: "create" }) }],
  "POST api/host/passkeys": [
    {
      may: "host",
      no: [400, 401],
      body: async () => ({
        response: newKey().create(ok(await host.post("/api/host/passkeys/options", { purpose: "create" }))),
      }),
    },
  ], // setup, here with the host's challenge; its own: newHost()
  "POST api/host/passkeys/confirm": [
    {
      may: "host",
      body: async () => ({
        response: host.key.get(ok(await host.post("/api/host/passkeys/options", { purpose: "confirm" })), {
          userHandle: host.key.handle,
        }),
      }),
    },
  ],
  "GET api/host/passkeys": [{ may: "host" }],
  "GET api/assistants": [{ may: "host" }],
  "POST api/assistants": [{ may: "host", body: () => ({ name: `Helper ${++n}` }) }],
  "PATCH api/assistants/:id": [
    { may: "host", at: (id) => `api/assistants/${id}`, body: () => ({ all_trips: false }), first: helper },
  ],
  "POST api/assistants/:id/token": [{ may: "host", at: (id) => `api/assistants/${id}/token`, first: helper }],
  "DELETE api/assistants/:id": [{ may: "host", at: (id) => `api/assistants/${id}`, first: helper }],
  "DELETE api/host/passkeys/:id": [
    {
      may: "host",
      at: (id) => `api/host/passkeys/${id}`,
      first: async () => {
        await createPasskey(host, "/api/host");
        return ok(await host.get("/api/host/passkeys"))
          .passkeys.map((k) => k.id)
          .find((id) => id !== host.key.id);
      },
      see: async () => {
        assert.equal((await hosts.setup.get("/api/host")).status, 401, "every other device of the host is signed out");
        hosts.setup = null; // the next test signs it in again
      },
    },
  ],
  "GET api/host/sessions": [{ may: "host", see: (b) => assert.equal(b.sessions.filter((s) => s.here).length, 1) }],
  "DELETE api/host/sessions/:id": [
    {
      may: "host",
      at: (id) => `api/host/sessions/${id}`,
      first: async () => {
        await signIn(phone(), host.key);
        return ok(await host.get("/api/host/sessions")).sessions.find((s) => !s.here).id;
      },
    },
  ],
  "DELETE api/host/sessions": [
    {
      may: "host",
      see: async () => {
        assert.equal((await hosts.setup.get("/api/host")).status, 401, "every other device of the host is signed out");
        hosts.setup = null;
      },
    },
  ],
  "GET api/host/log": [{ may: "host" }],
  "GET api/host/activity": [{ may: "host", see: (b) => assert.ok(b.rows.some((row) => row.col)) }],
  "GET api/host/people": [
    { may: "host", at: () => "api/host/people?q=anna", see: (b) => assert.equal(b.people[0].name, "Anna") },
  ],
  "GET api/host/overview": [
    { may: "host", see: (b) => assert.ok(!JSON.stringify(b).includes("Anna"), "no names of people") },
  ],
  "GET api/trips/:id": [
    { may: "host", at: (id) => `api/trips/${id}`, first: extra, see: (b) => assert.ok(b.people.length) },
  ],
  "GET api/trips": [{ may: "host" }],
  "POST api/trips": [{ may: "host", body: () => ({ name: `Extra ${++n}` }) }],
  "PATCH api/trips/:id": [
    { may: "host", at: (id) => `api/trips/${id}`, body: () => ({ status: "archived" }), first: extra },
  ],
  "DELETE api/trips/:id": [{ may: "host", at: (id) => `api/trips/${id}`, first: extra }],
  "POST api/trips/:id/owner-link": [
    { may: "host", at: (id) => `api/trips/${id}/owner-link`, body: () => ({}), first: extra },
  ],
  "POST api/trips/:id/visit": [{ may: "host", at: (id) => `api/trips/${id}/visit`, first: extra }],
  "POST api/trips/:id/join-link": [
    { may: "host", at: (id) => `api/trips/${id}/join-link`, body: () => ({ name: "Hana" }), first: extra },
  ],
  "DELETE api/host": [{ may: SESSION }], // last: it signs the host out
};
test("every route of the host has its rule here", () => assert.deepEqual(Object.keys(HOST_RULES).sort(), names(HOST)));

/* ---------- the connector ---------- */
/** needs: the owner's switch without which the tool is refused. Reading, places and the brief need none. */
const TOOL_RULES = {
  get_instructions: {},
  get_trip_brief: {},
  get_trip_config: {},
  list_languages: {},
  list_places: {},
  get_activity: {},
  get_ui_strings: { args: () => ({ lang: "de" }) },
  search_places: { args: () => ({ query: "cove" }) },
  get_place: { args: () => ({ id: "cove" }) },
  get_history: { args: () => ({ id: "cove" }) },
  update_trip_brief: { args: () => ({ append: "One more line" }) },
  create_place: { args: () => ({ place: { ...spot, name: `Bar ${++n}` } }) },
  update_place: { args: () => ({ id: "cove", fields: { about: `Text ${++n}` } }) },
  upsert_places: { args: () => ({ places: [{ ...spot, name: `Bar ${++n}` }] }) },
  find_on_map: { args: () => ({ queries: ["Cove"] }), other: true }, // nobody answers for the place search in the tests
  set_place_photo: { args: () => ({ id: "cove", url: "https://photos.example/a.jpg" }), other: true }, // refused for its host, before anything is fetched
  delete_place: { needs: "delete", args: async (t) => ({ id: await place(t) }) },
  restore_version: { needs: "delete", args: async (t) => ({ entry: await entry(t, await deleted(t), "delete") }) },
  update_trip_config: { needs: "settings", args: () => ({ city: `Town ${++n}` }) },
  apply_template: { needs: "settings", args: () => ({ name: "nature" }) },
  set_ui_strings: {
    needs: "settings",
    args: () => ({ lang: "fr", name: "Français", strings: { Save: `Enregistrer ${++n}` } }),
  },
};
test("every tool of the connector has its rule here", () =>
  assert.deepEqual(Object.keys(TOOL_RULES).sort(), Object.keys(TOOLS).sort()));

test("an assistant may do what the owner has switched on, and never more", async () => {
  const t = await cast();
  t.mcp = async (name, args = {}) => {
    const r = ok(
      await phone().post(
        "/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
        { Authorization: `Bearer ${t.bot.token}` },
      ),
    ).result;
    return { error: !!r.isError, text: r.content.map((c) => c.text).join("\n") };
  };
  for (const on of [null, { delete: true, settings: false }, { delete: false, settings: true }]) {
    // null: as a new trip is
    if (on) ok(await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: on }));
    for (const [name, { needs, args, other: elseRefused }] of Object.entries(TOOL_RULES)) {
      const sent = await args?.(t);
      const off = needs && !on?.[needs];
      const was = off && (await state(t));
      const r = await t.mcp(name, sent);
      const at = `${name}, ${JSON.stringify(on)}: ${r.text.slice(0, 200)}`;
      if (off) {
        assert.ok(r.error && r.text.includes("owner_only"), at);
        assert.deepEqual(await state(t), was, at);
      } else {
        assert.equal(r.error, !!elseRefused, at);
        assert.doesNotMatch(r.text, /owner_only|read_only/, at);
      }
      if (name === "get_activity")
        assert.doesNotMatch(r.text, /"action":"(signin|invite|new-link)"/, "sign-ins and invitations are the owner's");
    }
    await t.mcp("update_trip_config", { assistant: { delete: true, settings: true } });
    const { assistant } = ok(await t.api(t.owner, "GET", "docs")).docs.find((d) => d.id === "config").data;
    assert.deepEqual(
      [!!assistant?.delete, !!assistant?.settings],
      [!!on?.delete, !!on?.settings],
      "never its own permissions",
    );
  }
});

/* ---------- the front door ---------- */
test("the paths outside the routers: the same roles", async () => {
  // worker/index.ts picks these by hand. A new one must be added here, with its rule below.
  const paths = [...readFileSync("worker/index.ts", "utf8").matchAll(/\b(?:top|second|path) === "([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.deepEqual([...new Set(paths)].sort(), ["/api/me/trips", "/setup", "api", "at", "join", "mcp", "t"]);
  const t = main;
  const { slug } = ok(await t.api(t.owner, "PUT", "slug", { slug: "front-door" }));
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const { join: link } = ok(await t.api(t.owner, "POST", "people", { name: "Nora", role: "viewer" }));
  for (const role of [...INSIDE, ...OUTSIDE]) {
    const p = role === "assistant" ? phone() : t.p[role];
    const h = role === "assistant" ? { Authorization: `Bearer ${t.bot.token}` } : {};
    const inside = INSIDE.includes(role);
    assert.equal(
      (await p.get(`/t/${t.id}/`, h)).headers.get("location"),
      inside ? `/${slug}/` : "/",
      `${role}: the trip's fixed address`,
    );
    assert.equal(
      (await p.get(`/t/${t.id}/manifest.webmanifest`, h)).status,
      inside ? 200 : 401,
      `${role}: the manifest`,
    );
    const at = await p.get(`/api/at/${slug}`, h);
    const none = await p.get("/api/at/no-such-trip", h);
    if (inside) assert.equal(at.body.id, t.id, role);
    else assert.deepEqual([at.status, at.text], [404, none.text], `${role}: like an address nobody has`);
    assert.deepEqual(
      ok(await p.get("/api/me/trips", h)).trips.map((x) => x.id),
      inside ? [t.id] : role === "elsewhere" ? [other.id] : [],
      `${role}: own trips only`,
    );
    assert.equal((await p.post("/mcp", list, h)).status, role === "assistant" ? 200 : 401, `${role}: the connector`);
    assert.equal(
      (await p.get(new URL(link).pathname, h)).status,
      200,
      `${role}: looking at an invitation uses nothing up`,
    );
  }
});

/* ---------- the host, last: signing out ends it ---------- */
const hosts = {};
for (const [route, rules] of Object.entries(HOST_RULES))
  for (const rule of rules)
    test(`the host: ${route}${rule.what ? `: ${rule.what}` : ""}`, async () => {
      if (!hosts.setup) {
        Object.assign(hosts, { visitor: phone(), member: main.owner, assistant: phone(), setup: phone(), host });
        reopenSetup();
        ok(await hosts.setup.post("/setup", { secret: process.env.SETUP_SECRET }));
      }
      ok(await confirm(host, "/api/host", host.key));
      const [method, own] = route.split(" ");
      const may = rule.may.split(" ");
      const x = await rule.first?.();
      const call = async (role) =>
        hosts[role].call(
          method,
          `/${rule.at ? rule.at(x) : own}`,
          await rule.body?.(x),
          role === "assistant" ? { Authorization: `Bearer ${main.bot.token}` } : {},
        );
      const trips = async () => ok(await host.get("/api/trips"));
      const was = await trips();
      for (const role of HOST_ROLES.filter((r) => !may.includes(r))) {
        const r = await call(role);
        const want = rule.no || (role === "setup" ? [403] : [401]);
        assert.ok(
          want.includes(r.status),
          `${role}: ${r.status} instead of ${want.join(" or ")}: ${r.text.slice(0, 200)}`,
        );
        assert.ok(!r.text.includes(MARK), `${role}: the refusal gives something away`);
      }
      assert.deepEqual(await trips(), was, "a refused call changed something");
      for (const role of HOST_ROLES.filter((r) => may.includes(r))) {
        const r = await call(role);
        assert.equal(r.status, 200, `${role}: ${r.text.slice(0, 200)}`);
        await rule.see?.(r.body, role);
      }
    });
