// Before the app: static/start.js (what the page does when the app doesn't start, or the browser is too old for it; it must
// never load itself again without end), and web/src/lib/old-browsers.ts (what older browsers lack).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const CODE = readFileSync(new URL("../../static/start.js", import.meta.url), "utf8");
const element = () => ({ style: {}, setAttribute() {}, appendChild() {} });
/** What the app can't do without: the names in isTooOld(). */
const MODERN = { structuredClone() {}, HTMLDialogElement: { prototype: { showModal() {} } } };
/** Runs start.js in a page. browser: what stands on its window. */
const run = (page, browser = MODERN) => runInNewContext(`window = globalThis; ${CODE}`, { ...browser, ...page });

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
    run({
      sessionStorage,
      location: { href: "/", pathname: "/", reload: () => byItself++ },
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

/** Open the page in a browser that has only these things. words: the home page's, which came with the page. */
function openedIn(browser, words) {
  const said = [];
  const part = { firstChild: words, insertBefore: (text, before) => said.push([text.textContent, before]) };
  const heard = {};
  const page = {
    location: { pathname: "/" },
    document: {
      getElementById: (id) => (id === "root" || (words && id === "before-app") ? part : null),
      createElement: element,
      addEventListener: (type, listener) => (heard[type] = listener),
    },
    addEventListener: (type) => assert.equal(browser, MODERN, `nothing loads again: ${type}`),
  };
  run(page, browser);
  heard.readystatechange?.();
  heard.readystatechange?.();
  return { said };
}
test("a browser that is too old is told so, once, and never loads the page again", () => {
  assert.deepEqual(openedIn(MODERN).said, []);
  for (const missing of Object.keys(MODERN)) {
    const { said } = openedIn({ ...MODERN, [missing]: undefined });
    assert.equal(said.length, 1, missing);
    assert.match(said[0][0], /too old.*iOS 15\.4, Chrome 98 or Firefox 98/);
  }
});
test("the home page's words stay: the line stands above them", () => {
  const words = {};
  const { said } = openedIn({}, words);
  assert.equal(said[0][1], words);
});

test("what older browsers lack: a time limit for requests, and whether something shows", async (t) => {
  const real = Object.getOwnPropertyDescriptor(AbortSignal, "timeout");
  const box = (/** @type {any} */ style, parentElement = null, rects = 1) =>
    Object.assign(new Element(), { style, parentElement, isConnected: true, getClientRects: () => Array(rects) });
  class Element {}
  Object.assign(globalThis, {
    Element,
    getComputedStyle: (el) => ({ visibility: "visible", opacity: "1", ...el.style }),
  });
  delete (/** @type {any} */ (AbortSignal).timeout);
  t.after(() => Object.defineProperty(AbortSignal, "timeout", /** @type {PropertyDescriptor} */ (real)));
  const throwing = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "throwIfAborted");
  delete (/** @type {any} */ (AbortSignal.prototype).throwIfAborted);
  t.after(() =>
    Object.defineProperty(AbortSignal.prototype, "throwIfAborted", /** @type {PropertyDescriptor} */ (throwing)),
  );
  await import("../../web/src/lib/old-browsers.ts");

  const stopped = new AbortController();
  stopped.signal.throwIfAborted(); // nothing yet
  stopped.abort(new Error("stopped by hand"));
  assert.throws(() => stopped.signal.throwIfAborted(), /stopped by hand/);

  const signal = AbortSignal.timeout(5);
  assert.equal(signal.aborted, false);
  await new Promise((over) => signal.addEventListener("abort", over));
  assert.equal(signal.reason.name, "TimeoutError"); // (data/media.ts asks for this name)

  const ALL = { visibilityProperty: true, opacityProperty: true };
  const shows = (el, options = ALL) => el.checkVisibility(options);
  assert.equal(shows(box({})), true);
  assert.equal(shows(box({}, null, 0)), false, "display: none");
  assert.equal(shows(Object.assign(box({}), { isConnected: false })), false);
  assert.equal(shows(box({ visibility: "hidden" })), false);
  assert.equal(shows(box({}, box({}, box({ opacity: "0" })))), false, "inside something that is faded out");
  assert.equal(shows(box({}, box({ opacity: "0.5" }))), true);
  assert.equal(shows(box({ opacity: "0" }), {}), true, "only what is asked for");
});

test("a trip's page is marked from the start, for the colours of its map and list, and the home page is not", () => {
  const marks = (pathname) => {
    const classes = [];
    const document = { documentElement: { classList: { add: (name) => classes.push(name) } } };
    run({ location: { pathname }, document, addEventListener() {} });
    return classes;
  };
  assert.deepEqual(marks("/lisbon/"), ["trip-page"]);
  assert.deepEqual(marks("/"), []);
});
