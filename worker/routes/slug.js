// PUT slug {slug} → {slug}: the trip's page address, /<slug>/ (an owner's). 409 "exists" when another trip has it now.
// The old address keeps leading here until another trip takes it. The Registry keeps the addresses.
import { fail, okSlug } from "../../lib/schema.js";
import { ownerCheck } from "../trip/people.js";
import { answer, readBody } from "./people.js";

/** @typedef {import("../../lib/schema.js").Ctx & {registry: {setSlug(tripId: string, slug: string): Promise<{slug: string} | import("../../lib/schema.js").Failure>}}} SlugCtx */

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "PUT slug": async (req, ctx) => {
    const { db, actor, now, params, registry } = /** @type {SlugCtx} */ (ctx);
    const slug = (await readBody(req))?.slug;
    // After the last wait before the change, so nobody changes it who was signed out meanwhile. Later only the Registry is asked.
    const no = ownerCheck(db, actor, now);
    if (no) return answer(no);
    if (!okSlug(slug))
      return answer(fail("invalid_argument", "slug: 3 to 40 of a-z, 0-9 and -, and not a word the app uses"));
    return answer(await registry.setSlug(params.tripId, slug));
  },
};
