// Build: the app (web/) into dist/, plus steps of our own (scripts/build/): the offline app shell (precache.json, sw.js),
// the ready-made translations, and i18n-keys.json (every English text, for translating a trip into its languages).
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { BRAND } from "./lib/brand.ts";
import { i18nKeys } from "./scripts/build/i18n-keys.ts";
import { mapLink } from "./scripts/build/map-link.ts";
import { offlineManifest } from "./scripts/build/offline-manifest.ts";
import { pageFonts } from "./scripts/build/page-fonts.ts";
import { readyTranslations } from "./scripts/build/translations.ts";

const ROOT = import.meta.dirname;

/** The licences of what the app is made of ask to go with it: /licences.txt. */
const licences: Plugin = {
  name: "licences",
  apply: "build",
  closeBundle: () => copyFileSync(join(ROOT, "THIRD-PARTY-NOTICES.md"), join(ROOT, "dist/licences.txt")),
};

/** %BRAND% in index.html is the product's name (lib/brand.ts). */
const brand: Plugin = { name: "brand", transformIndexHtml: (html) => html.replaceAll("%BRAND%", BRAND.name) };

/** Leaflet and React in files of their own: they change rarely, so phones can keep them when the app changes. */
const chunkOf = (id: string) => {
  if (id.includes("node_modules/leaflet")) return "leaflet";
  if (id.includes("node_modules/react")) return "react";
};

export default defineConfig({
  root: "web",
  publicDir: "../static",
  plugins: [
    react(),
    brand,
    mapLink,
    readyTranslations(ROOT),
    pageFonts(ROOT),
    offlineManifest(ROOT),
    i18nKeys(ROOT),
    licences,
  ],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: chunkOf,
      },
    },
  },
  // `npm run dev` with the Worker beside it (npm run dev:worker). The page and its code come from Vite, the rest from there.
  server: {
    proxy: Object.fromEntries(
      ["^/api/", "^/t/", "^/join/", "^/setup$", "^/mcp(/|$)"].map((path) => [
        path,
        { target: "http://localhost:8787", ws: true },
      ]),
    ),
  },
});
