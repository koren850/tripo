// Uploaded photos are shown as images, and a place shows its gallery.   test/local.sh photo-blob
import { readFileSync } from "node:fs";
import { photoId } from "./fixtures/sample.mjs";
import { BASE, done, get, ok, open, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip();
const K = await open(t, "anna", { model: "iPhone 15" });
const photo = {
  name: "x.jpg",
  mimeType: "image/jpeg",
  buffer: readFileSync(new URL("./fixtures/photo-s.jpg", import.meta.url)),
};
const at = `${BASE}/t/${t.id}/api`;
const { id } = await (
  await K.ctx.request.post(`${at}/upload`, { headers: { Origin: BASE }, multipart: { full: photo } })
).json();
const shown = (name) =>
  K.p.evaluate(async (src) => {
    const im = new Image();
    im.src = src;
    try {
      await im.decode();
    } catch {
      return 0;
    }
    return im.naturalWidth;
  }, `/t/${t.id}/api/blob/${name}`);
ok("an uploaded photo is an image", (await shown(id)) > 0);
ok("without a small version, the photo itself is given", (await shown(`${id}-s`)) > 0);
ok("a photo that came with the trip loads", (await shown(`${photoId(0)}-s`)) === 192);
ok(
  "something that isn't a picture is refused",
  (
    await K.ctx.request.post(`${at}/upload`, {
      headers: { Origin: BASE },
      multipart: { full: { ...photo, buffer: Buffer.from("<svg onload=alert(1)>") } },
    })
  ).status() === 400,
);

// A gallery: the main photo plus more, swiped sideways on the place page; the form lists them.
const a = `asset:${id}`;
const st = `asset:${photoId(0)}`;
await K.api("PATCH", "doc/places/tasca", { img: st, imgs: [a, st, `asset:${photoId(5)}`] });
await K.openPlace("tasca");
ok(
  "a place shows its photos to swipe, with dots (main first, no repeats)",
  await K.until(
    () =>
      document.querySelectorAll(".gstrip img").length === 3 && document.querySelectorAll(".gdots button").length === 3,
  ),
  `${await K.count(".gstrip img")}`,
);
ok(
  "the photos to swipe load",
  await K.until(() => /** @type {any} */ (document.querySelector(".gstrip img")).naturalWidth > 0),
);
await K.click("#edit");
ok(
  "the form lists the gallery photos",
  await K.until(() => document.querySelectorAll("#f-gallery .galthumb").length >= 3),
);

// Another phone adds a photo while the form is open: saving something else doesn't lose it.
await t.api(t.owner, "PATCH", "doc/places/tasca", { $add: { imgs: [`asset:${photoId(7)}`] } });
await K.p.fill("#f-hours", "10-18");
await K.click("#f button[type=submit]");
let now = /** @type {any} */ ({});
ok(
  "the form is saved",
  await until(async () => {
    now = (await get(t, "places", "tasca")).data;
    return now.hours === "10-18";
  }),
);
ok(
  "saving the form keeps a photo added meanwhile on another phone",
  now.imgs.includes(`asset:${photoId(7)}`) && now.imgs.includes(a),
  JSON.stringify(now.imgs),
);
await done();
