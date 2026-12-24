// PUT slug {slug} → {slug}: the trip's page address, /<slug>/ (an owner's). 409 "exists" when another trip has it now.
// The old address keeps leading here until another trip takes it. The Registry keeps the addresses.
import { okSlug } from "../../lib/schema.js";
import { answer, readBody, refuse } from "../http.js";
import { ownerCheck } from "../trip/people.js";

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "PUT slug": async (req, { db, actor, now, params, registry }) => {
    const slug = (await readBody(req))?.slug;
    // After the last wait before the change, so nobody changes it who was signed out meanwhile. Later only the Registry is asked.
    const refused = ownerCheck(db, actor, now);
    if (refused) return answer(refused);
    if (!okSlug(slug))
      return refuse("invalid_argument", "slug: 3 to 40 of a-z, 0-9 and -, and not a word the app uses");
    return answer(await registry.setSlug(params.tripId, slug));
  },
};
