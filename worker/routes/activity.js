// GET activity?limit&who&doc&before&imports=1&kind=access|deleted|places|settings&q → the trip's history, newest first.
// Rows about people, invitations and sign-ins are the owner's: the others get the rest, and kind=access is refused.
import { answer, refuse } from "../http.js";
import { activity } from "../trip/store.js";

const KINDS = ["access", "deleted", "places", "settings"];

/** @type {import("../../lib/schema.js").Handler} */
function get(req, { db, actor }) {
  const query = new URL(req.url).searchParams;
  const kind = /** @type {any} */ (query.get("kind")) || undefined;
  const isOwner = actor.role === "owner";
  if (kind && !KINDS.includes(kind)) return refuse("invalid_argument", `kind: one of ${KINDS.join(", ")}`);
  if (kind === "access" && !isOwner) return refuse("owner_only");
  const text = (name) => query.get(name) || undefined;
  const number = (name) => (/^\d{1,15}$/.test(query.get(name) || "") ? Number(query.get(name)) : undefined);
  return answer(
    activity(db, {
      limit: number("limit"),
      before: number("before"),
      who: text("who"),
      doc: text("doc"),
      withImports: query.get("imports") === "1",
      kind,
      q: text("q"),
      withAccess: isOwner,
    }),
  );
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET activity": get };
