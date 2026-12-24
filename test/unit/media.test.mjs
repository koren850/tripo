// Sending a photo (web/src/data/media.ts), without a browser: an upload that gets no answer ends by itself.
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
const { uploadPhoto } = await import("../../web/src/data/media.ts");

test(
  "an upload that gets no answer fails after two minutes, so the form can be saved again",
  { timeout: 5000 },
  async (t) => {
    const G = /** @type {any} */ (globalThis);
    const waits = /** @type {number[]} */ ([]);
    const real = AbortSignal.timeout;
    t.mock.method(AbortSignal, "timeout", (ms) => {
      waits.push(ms);
      return real.call(AbortSignal, 20);
    });
    Object.defineProperty(G, "navigator", { value: { onLine: true }, configurable: true });
    G.createImageBitmap = async () => ({ width: 4, height: 3 });
    G.document = {
      createElement: () => ({
        getContext: () => ({ drawImage() {} }),
        toBlob: (done, type) => done(new Blob(["x"], { type })),
      }),
    };
    t.mock.method(
      G,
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
    await assert.rejects(uploadPhoto(new File(["x"], "a.jpg")));
    assert.deepEqual(waits, [120_000]);
  },
);
