// What a screen asks the server directly (web/src/data/calls.ts), without a browser: no answer is an answer too.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s.endsWith("/i18n") ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { call } = await import("../../web/src/data/calls.ts");
const SAID = { message: "That didn’t work. Try again.", code: "unavailable" };

test(
  "a request that gets no answer ends by itself, and the button that waits for it works again",
  { timeout: 5000 },
  async (t) => {
    const waits = /** @type {number[]} */ ([]);
    const real = AbortSignal.timeout;
    t.mock.method(AbortSignal, "timeout", (ms) => {
      waits.push(ms);
      return real.call(AbortSignal, 20);
    });
    t.mock.method(
      globalThis,
      "fetch",
      (_url, { signal }) =>
        new Promise((_, no) => {
          const late = setTimeout(() => {}, 4000);
          signal?.addEventListener("abort", () => {
            clearTimeout(late);
            no(signal.reason);
          });
        }),
    );
    await assert.rejects(call("POST", "meet", {}), SAID);
    assert.deepEqual(waits, [60_000]);
  },
);
test("without a connection it is said in the app's words, not in the browser's", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(call("POST", "admin/strings", {}), SAID);
});
