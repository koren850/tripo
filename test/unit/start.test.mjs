// static/start.js: what the page does when the app doesn't start. It must never load itself again without end.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const CODE = readFileSync(new URL("../../static/start.js", import.meta.url), "utf8");
const element = () => ({ style: {}, setAttribute() {}, appendChild() {} });

/** Open the page this many times while the app never starts: how often it loaded itself again, and what it said last. */
function openings(times, sessionStorage) {
  let byItself = 0;
  let said = "";
  for (let i = 0; i < times; i++) {
    const listeners = {};
    const root = {
      firstChild: null,
      replaceChildren(text) {
        said = text.textContent;
      },
    };
    runInNewContext(CODE, {
      sessionStorage,
      location: { href: "/", reload: () => byItself++ },
      document: { getElementById: (id) => (id === "root" ? root : null), createElement: element, body: {} },
      addEventListener: (type, listener) => (listeners[type] = listener),
      setTimeout: (run) => run(),
    });
    listeners["tm:failed"]();
  }
  return { byItself, said };
}

test("it loads itself again a few times, and after that only when asked", () => {
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  const { byItself, said } = openings(10, storage);
  assert.equal(byItself, 4);
  assert.match(said, /didn’t load completely/);
});
test("it never does so by itself when nothing can be counted: storage that can't be written, or not even read", () => {
  const no = () => {
    throw new Error("no storage");
  };
  assert.equal(openings(10, { getItem: () => null, setItem: no }).byItself, 0);
  assert.equal(openings(10, { getItem: no, setItem: no }).byItself, 0);
});
