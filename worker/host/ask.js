// Asking many trips at once, for the host. A trip that breaks or takes too long must not hold up the others.
import { fail } from "../../lib/schema.js";

export const AT_ONCE = 40; // trips asked in one request
const PATIENCE_MS = 6000; // for one trip

/**
 * A trip's answer, or `unavailable` when it breaks or takes too long.
 * @template T @param {Promise<T>} asked @returns {Promise<T | import("../../lib/schema.js").Failure>}
 */
export async function soon(asked) {
  let timer;
  const late = new Promise((_, giveUp) => {
    timer = setTimeout(() => giveUp(new Error("a trip takes too long to answer")), PATIENCE_MS);
  });
  try {
    return await /** @type {Promise<T>} */ (Promise.race([asked, late]));
  } catch (e) {
    console.error(e);
    return fail("unavailable");
  } finally {
    clearTimeout(timer);
  }
}
