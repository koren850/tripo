// After the build: list the app shell (precache.json: what the service worker keeps, so that the app opens without a
// connection), and stamp the service worker (sw.js) with a version made from the contents, so that phones update.
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Plugin } from "vite";
import { shortHash, walk } from "./files.ts";

/** The ready-made translations are left out: each phone keeps only its own, see web/src/i18n/packs.ts. */
const TRANSLATION = /^\/assets\/lang(s|-[\w-]+)\.json$/;
/** The 3D toy of the home page (web/src/ui/home/toy/), its code and its shape: decoration for someone who is in no trip
 *  yet. Without a connection the flat picture is there instead. */
const TOY = /^\/assets\/toy-[\w-]+\.(js|bin)$/;
/** The fonts once more, for the pages of the Worker (page-fonts.ts): those need a connection anyway. */
const PAGE_FONTS = "/assets/fonts.css";
/** What the page needs besides /assets/. (Photos and the map belong to the trips, not the code: web/src/data/media.ts and
 *  web/src/map/ keep those.) */
const PAGE_FILE =
  /^\/(start\.js|icon-[\w-]+\.png|favicon[\w.-]*|apple-touch-icon\.png|app\.webmanifest|(tripo|word)\.svg)$/;
/** Whether a file of the build belongs to the app shell. (Every browser that runs the app reads .woff2, not .woff.) */
export const inShell = (url: string) =>
  (url.startsWith("/assets/") &&
    !url.endsWith(".woff") &&
    !TRANSLATION.test(url) &&
    !TOY.test(url) &&
    url !== PAGE_FONTS) ||
  PAGE_FILE.test(url);

/** root: the folder of the repo. */
export function offlineManifest(root: string): Plugin {
  const dist = join(root, "dist");
  return {
    name: "offline-manifest",
    apply: "build",
    closeBundle() {
      const urls = walk(dist).map((file) => "/" + relative(dist, file).split("\\").join("/"));
      const shell = ["/", ...urls.filter(inShell)];
      // Of the page itself the content counts: its name never changes, while the names of the others say what is in them.
      const page = shortHash(readFileSync(join(dist, "index.html")), 16);
      const version = shortHash(JSON.stringify(shell.map((url) => (url === "/" ? page : url))), 12);
      writeFileSync(join(dist, "precache.json"), JSON.stringify({ version, shell }));
      const worker = readFileSync(join(root, "web/sw.template.js"), "utf8");
      writeFileSync(join(dist, "sw.js"), worker.replaceAll("__VERSION__", version));
      console.log(`offline manifest: ${shell.length} shell files, version ${version}`);
    },
  };
}
