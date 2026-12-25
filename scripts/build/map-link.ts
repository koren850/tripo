// Puts the names of the drawn map's code files into the page: <link rel="tm-map" href="/assets/base-….js">. Browsers don't
// know that word and do nothing with it. A trip's page (web/src/main.tsx) fetches these files early, while it waits for the
// trip; the home page doesn't.
import type { Plugin } from "vite";

const MAP = "/web/src/map/base.ts";

export const mapLink: Plugin = {
  name: "map-link",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(html, { bundle }) {
      const chunks = Object.values(bundle || {}).flatMap((file) => (file.type === "chunk" ? [file] : []));
      const base = chunks.find((chunk) => chunk.facadeModuleId?.endsWith(MAP));
      if (!base) throw new Error(`no file for ${MAP}`);
      return [base.fileName, ...base.imports]
        .filter((file) => !html.includes(file))
        .map((file) => ({ tag: "link", attrs: { rel: "tm-map", href: `/${file}` }, injectTo: "head" as const }));
    },
  },
};
