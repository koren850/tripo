// Which answers decide about an edit (isAnswer in web/src/data/send.ts). A wrong "yes" loses what somebody typed; a wrong
// "no" holds back every edit behind it.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// The app's imports have no file extension (Vite finds them).
registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s === "../i18n" ? "../i18n/index.ts" : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { isAnswer } = await import("../../web/src/data/send.ts");
const says = (status, body) => isAnswer({ ok: status < 300, status }, body);

test("saved, or refused for good: the edit leaves the outbox", () => {
  assert.ok(says(200, { ok: true }));
  for (const status of [400, 403, 404, 409, 413]) assert.ok(says(status, { error: "why" }), String(status));
  assert.ok(says(507, { error: "quota" }), "a full trip doesn't get emptier by waiting");
});
test("anything else is no answer: the edit waits and is sent again", () => {
  assert.ok(!says(200, null), "a page of a hotel's Wi-Fi");
  assert.ok(!says(200, {}), "somebody else's JSON");
  assert.ok(!says(404, null), "a proxy's error page");
  for (const status of [401, 410, 429, 500, 503]) assert.ok(!says(status, { error: "why" }), String(status));
});
