// GET attention → what the trip's owner should look at (worker/trip/attention.js). For the top of the settings.
import { answer, refuse } from "../http.js";
import { attentionOf } from "../trip/attention.js";

/** @type {import("../../lib/schema.js").Handler} */
const get = (_req, { db, actor, now }) =>
  actor.role === "owner" ? answer(attentionOf(db, actor, now)) : refuse("owner_only");

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET attention": get };
