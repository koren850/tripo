// Who may do what, changing under open screens: a role given or taken away, a second press on Join, two tabs of which one
// signs out, waiting edits of someone who became an owner elsewhere or was removed and came back, a phone with a wrong
// clock.   test/local.sh access
import {
  BASE,
  device,
  done,
  get,
  invite,
  isOut,
  keyDevice,
  must,
  ok,
  open,
  press,
  sampleTrip,
  sleep,
  tab,
  until,
  waiting,
} from "./helpers.mjs";

const t = await sampleTrip();
const api = async (m, u, b) => must(await t.api(t.owner, m, u, b));
const role = (id, r) => api("PATCH", `people/${id}`, { role: r });
const people = async (d) => {
  await d.toList();
  await d.click("#menuPeople");
  await d.has(".people");
};
const kept = async (d) => (await waiting(d)).map(([k, v]) => `${k.slice(0, 3)}${v.error || v.kind}`).join();
const done_ = async (id) => !!(await get(t, "places", id)).data.done;

// 1. Join pressed twice while the answer is on its way. The browser then drops the first answer, with its sign-in.
const dora = await api("POST", "people", { name: "Dora", role: "member" });
const D = await device({ who: "Dora" });
let posts = 0;
await D.ctx.route("**/join/**", async (r) => {
  if (r.request().method() !== "POST") return r.continue();
  posts++;
  const answer = await r.fetch({ maxRedirects: 0 });
  await sleep(1000);
  await r.fulfill({ response: answer }).catch(() => {});
});
await D.p.goto(dora.join);
const box = await D.p.locator("form button").boundingBox();
for (const wait of [300, 0]) {
  await D.p.mouse.click(box.x + 20, box.y + 20);
  await sleep(wait);
}
ok(
  "a second press on Join opens the trip too",
  (await D.loaded(100, 30_000)) && posts === 2,
  `${posts} requests, ${await D.text("h1")}`,
);
ok(
  "a second press on Join uses no second device",
  (await api("GET", "people")).find((p) => p.name === "Dora").devices.length === 1,
);
await D.ctx.close();

// 2. A role changes while the app is open: the phone hears of it.
const B = await open(t, "ben");
await B.live();
await B.has("#addBtn");
await B.click("#tripBtn2");
await B.click("#briefEdit");
await B.p.fill("#bt", "Typed for ten minutes");
await role("ben", "viewer");
ok("a role taken away reaches the open app", await B.until(() => !document.querySelector("#addBtn")));
await B.clickText("#bf button", /^Save$/);
ok(
  "what was being typed when the role was taken away can't be saved, and stays to be copied",
  (await B.toasted("You can only view this map")) &&
    (await B.p.inputValue("#bt")) === "Typed for ten minutes" &&
    !(await B.toasts()).includes("Saved"),
);
await B.clickText("#bf button", /^Cancel$/);
await B.click("#leaveUnsaved");
await B.toList();
await role("ben", "editor");
ok("a role given reaches it too", await B.has("#addBtn"));

// 3. The phone didn't hear of it: the first refusal tells.
await B.ctx.setOffline(true);
const five = (await B.cards())
  .filter((id) => id !== "tasca" && id !== "pastelaria")
  .slice(20, 24)
  .concat("tasca");
for (const id of five) {
  await B.openPlace(id);
  await B.click("#tDone");
  if (id !== "tasca") await B.toList();
}
await until(async () => (await kept(B)).split(",").length === 5);
await role("ben", "viewer");
let asked = 0;
B.ctx.on("request", (r) => {
  if (/\/api\/docs\?/.test(r.url())) asked++;
});
await B.ctx.setOffline(false);
ok(
  "edits made before the role was taken away are kept as not saved",
  (await B.says("#notSaved", "5 changes")) && !(await done_("tasca")),
  await kept(B),
);
ok(
  "after the role was taken away the app asks what he may do now, not once for each edit",
  asked > 0 && asked < 5,
  `${asked} times`,
);
ok("the buttons to edit go with the role", await B.gone("#tDone"));
await role("ben", "editor");
await B.has("#tDone");
await B.click("#notSaved");
for (let left = 5; left; left--) {
  await B.clickText("#notSavedList button", /Try again/);
  await B.until((n) => document.querySelectorAll("#notSavedList section").length < n, left);
}
ok(
  "when the role is back, the edits that were kept can be sent again",
  await until(async () => (await Promise.all(five.map(done_))).every(Boolean)),
);

// 4. Offline with an edit, and meanwhile an owner, by a passkey made on another device: the edit waits for the passkey.
const K = await keyDevice("Ben's laptop", { model: "Desktop Chrome" });
await press(K, await invite(t, "ben"));
await K.loaded();
const C = await open(t, "ben");
await C.live();
await C.ctx.setOffline(true);
await C.openPlace("pastelaria");
await C.click("#tDone");
await until(async () => /op:/.test(await kept(C)));
await role("ben", "owner");
ok("the offer to become an owner reaches the open app", await K.has(".pdialog"));
await K.clickText(".pdialog button", /Create my passkey/);
ok(
  "with the passkey the new owner is one",
  await until(async () => (await api("GET", "people")).find((p) => p.id === "ben").role === "owner"),
);
ok("his other open phone asks for the passkey at once", await B.has(".pdialog"));
let answers = 0;
let late = () => {};
const until4 = new Promise((r) => {
  late = () => r(null);
}); // the refusal gets to the phone only after the next change of the role
await C.ctx.route("**/doc/places/pastelaria", async (r) => {
  if (answers++) return r.continue();
  const a = await r.fetch();
  await until4;
  await r.fulfill({ response: a });
});
await C.ctx.setOffline(false);
ok(
  "an edit that waited there is not refused, it waits for the passkey",
  (await C.has(".pdialog")) && (await kept(C)) === "op:patch" && !(await C.count("#notSaved")),
  await kept(C),
);
await role("ben", "editor");
await C.gone(".pdialog");
late();
ok(
  "no longer an owner: it is sent, also when the refusal from before arrives only now",
  (await until(() => done_("pastelaria"))) && (await C.gone(".pdialog")),
  await kept(C),
);

// 5. Two tabs: signing out in one ends both, signing in again in one opens both.
const M = await open(t, "mia");
const M2 = await tab(M);
await M2.p.goto(`${BASE}/${t.slug}/`);
await M2.loaded();
await M2.live();
await people(M);
await M.clickText(".people button", /^Sign out…/);
await M.clickText(".people .rollbox button", /^Sign out$/);
ok("signed out in one tab, both are out", (await isOut(M)) && (await isOut(M2)));
await press(M, await invite(t, "mia"));
await M.loaded();
await M2.p.evaluate(() => {
  dispatchEvent(new Event("focus"));
});
ok(
  "signed in again in one, the other opens too when one comes back to it",
  (await M2.loaded()) && !(await M2.count(".getin")),
);

// 6. A phone whose clock is an hour ahead still shows its code, for ten minutes.
await M.p.addInitScript(() => {
  const now = Date.now;
  Date.now = () => now() + 3_600_000;
});
await M.p.goto(`${BASE}/${t.slug}/`, { waitUntil: "commit" });
await M.loaded();
await people(M);
await M.clickText(".people button", /Show a code/);
await M.has(".pcode");
await sleep(1000);
ok("a code is shown also when the phone's clock is an hour ahead", (await M.count(".pcode")) === 1);

// 7. Removed while offline with an edit, then invited again: the edit is sent, under the same name.
await M2.ctx.setOffline(true);
await M2.openPlace("sample-1");
await M2.click("#tDone");
await until(async () => /op:/.test(await kept(M2)));
await api("DELETE", "people/mia");
await M2.ctx.setOffline(false);
ok(
  "removed while offline: out at once, the edit stays on the phone",
  (await isOut(M2)) && (await kept(M2)) === "op:patch" && !(await M2.count("#scroll .card")),
  await kept(M2),
);
await api("POST", "people/mia/restore", {});
await press(M2, await invite(t, "mia"));
await M2.loaded();
ok(
  "invited again, the edit of the removed person is sent as hers",
  (await until(() => done_("sample-1"))) && (await api("GET", "activity?doc=sample-1&limit=1"))[0].who === "Mia",
  await kept(M2),
);

// 8. The offer to become an owner is withdrawn while its question is open.
await role("mia", "owner");
await M2.has(".pdialog");
await role("mia", "member");
ok("the question for a passkey goes when it is no longer asked", await M2.gone(".pdialog"));

// 9. A tab sleeps in the background while another one signs in as someone else. It hears late that its own sign-in ended, and
// must not take the trip off the phone then: it is the other tab's by now. It fell asleep while it held the lock of the edits, so the
// other one can't wait for that.
const N = await open(t, "mia");
const N2 = await tab(N);
const stored = () =>
  N2.p.evaluate(
    async (id) =>
      [
        !!JSON.parse(localStorage.getItem("tm.trips") || "{}")[id],
        await new Promise((r) => {
          const q = indexedDB.open(`tm-${id}`);
          q.onsuccess = () => {
            const n = q.result.transaction("kv").objectStore("kv").count("copy");
            n.onsuccess = () => {
              q.result.close();
              r(n.result === 1);
            };
          };
        }),
      ].join(),
    t.id,
  );
await N.live();
await N.p.evaluate(() => {
  /** @type {any} */ (window).__slept = true;
});
await N.p.evaluate(
  (id) =>
    new Promise((held) => {
      navigator.locks.request(`tm-edits-${id}.edit`, () => {
        held(0);
        return new Promise((go) => {
          setTimeout(go, 1000);
        });
      });
    }),
  t.id,
);
const cdp = await N.ctx.newCDPSession(N.p);
await cdp.send("Debugger.enable");
await cdp.send("Debugger.pause");
N.p.evaluate(() => 1).catch(() => {});
await press(N2, await invite(t, "ben"));
await N2.loaded();
await N2.live();
ok(
  "the trip is stored for whoever signed in",
  await until(async () => (await stored()) === "true,true"),
  await stored(),
);
await cdp.send("Debugger.resume");
await cdp.send("Debugger.disable");
ok(
  "the tab that slept opens the trip again, as that person",
  await N.until(
    () =>
      !(/** @type {any} */ (window).__slept) &&
      document.querySelectorAll("#scroll .card").length >= 100 &&
      !document.querySelector(".getin"),
    undefined,
    60_000,
  ),
);
ok(
  "the trip is still stored after the tab that slept opened it again",
  (await stored()) === "true,true",
  await stored(),
);
await done();
