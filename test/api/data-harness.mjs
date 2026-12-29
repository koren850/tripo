// What test/api/data.mjs runs the data routes in: a trip whose caller is named in a header instead of a cookie, with an
// invented Google behind the short links. FOR TESTS ONLY, never part of the site. The same code runs in Node (open())
// and as a small Worker with a real Durable Object (the default export).
import { doDb } from "../../worker/trip/db.ts";
import { createTrip } from "../../worker/trip/migrations.ts";
import * as activity from "../../worker/routes/activity.ts";
import * as admin from "../../worker/routes/admin.ts";
import * as doc from "../../worker/routes/doc.ts";
import * as docs from "../../worker/routes/docs.ts";
import * as media from "../../worker/routes/media.ts";
import * as meet from "../../worker/routes/meet.ts";
import * as people from "../../worker/routes/people.ts";
import * as restore from "../../worker/routes/restore.ts";
import * as undo from "../../worker/routes/undo.ts";

const ROUTES = [activity, admin, doc, docs, media, meet, people, restore, undo].flatMap((m) =>
  Object.entries(m.routes),
);
const PURGES = { uploads: media.purgeUploads, meet: meet.purgeMeet };

/** Where the invented short links lead. Every address asked for is noted. */
const LINKS = {
  "https://maps.app.goo.gl/good": "https://www.google.com/maps/place/Cafe/@38.71,-9.13,17z/data=!3d38.7101!4d-9.1301",
  "https://maps.app.goo.gl/twice": "https://goo.gl/maps/second",
  "https://goo.gl/maps/second": "https://maps.google.co.uk/?q=38.7,-9.1",
  "https://maps.app.goo.gl/away": "https://evil.example/maps/",
  "https://maps.app.goo.gl/looks": "https://www.google.com.evil.example/maps/",
  "https://maps.app.goo.gl/plain": "http://www.google.com/maps/place/x",
  "https://maps.app.goo.gl/search": "https://www.google.com/search?q=x",
  "https://maps.app.goo.gl/loop": "https://maps.app.goo.gl/loop",
};
let asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const to = LINKS[String(url)];
  return to ? new Response("a page", { status: 302, headers: { Location: to } }) : new Response("no", { status: 404 });
};

/** @param {import("../../lib/schema.ts").DB} db */
export function open(db) {
  createTrip(db);
  let sent = [];
  /** @param {Request} req */
  return async (req) => {
    const { pathname } = new URL(req.url);
    const json = (v) => Response.json(v ?? null);
    if (pathname === "/test/sql") {
      const { sql, args } = await req.json();
      return json(db.all(sql, ...args));
    }
    if (pathname === "/test/purge") {
      const { what, now } = await req.json();
      PURGES[what](db, now);
      return json({});
    }
    if (pathname === "/test/seen") {
      const r = { sent, asked };
      sent = [];
      asked = [];
      return json(r);
    }
    const path = pathname
      .replace(/^\/api\//, "")
      .split("/")
      .map(decodeURIComponent);
    for (const [key, handler] of ROUTES) {
      const [method, pattern] = key.split(" ");
      const parts = pattern.split("/");
      if (
        method !== req.method ||
        parts.length !== path.length ||
        !parts.every((p, i) => p[0] === ":" || p === path[i])
      )
        continue;
      const params = Object.fromEntries(parts.flatMap((p, i) => (p[0] === ":" ? [[p.slice(1), path[i]]] : [])));
      return handler(req, {
        db,
        actor: JSON.parse(req.headers.get("x-test-actor")),
        params: { ...params, tripId: "sampletrip" },
        now: Number(req.headers.get("x-test-now")) || Date.now(),
        broadcast: (m) => sent.push(m),
      });
    }
    return new Response("no such route", { status: 404 });
  };
}

export class Trip {
  constructor(state) {
    this.handle = open(doDb(state.storage));
  }
  fetch(req) {
    return this.handle(req);
  }
}
export default { fetch: (req, env) => env.TRIP.get(env.TRIP.idFromName("sampletrip")).fetch(req) };
