// Asking many trips at once, for the host. A trip that breaks or takes too long must not hold up the others.
import { type Failure, fail } from "../../lib/schema.ts";

export const AT_ONCE = 100; // trips asked at the same time (one request may make 1,000 calls to other objects)
const PATIENCE_MS = 6000; // for one trip

/** A trip's answer, or `unavailable` when it breaks or takes too long. */
export async function soon<T>(asked: Promise<T>): Promise<T | Failure> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise((_, giveUp) => {
    timer = setTimeout(() => giveUp(new Error("a trip takes too long to answer")), PATIENCE_MS);
  });
  try {
    return await (Promise.race([asked, late]) as Promise<T>);
  } catch (e) {
    console.error(e);
    return fail("unavailable");
  } finally {
    clearTimeout(timer!);
  }
}
