// Where the map's files come from: OpenFreeMap (terms: https://openfreemap.org/tos/). Another provider means changing this
// file, the styles in source.ts and TILE_HOST in lib/geo.js (which the security policy follows), nothing else.
import { OFFLINE, TILE_HOST } from "../../../lib/geo.js";

/** Part of the names of saved files: another service must get another one, or old tiles would show. */
export const PROVIDER = "ofm";
/** Says where the tiles are now: their address changes with every new planet. */
export const TILE_JSON = `${TILE_HOST}/planet`;
/** What the service allows to be saved (lib/geo.js, OFFLINE). */
export const OFFLINE_RULES = {
  allowed: true,
  maxTiles: OFFLINE.maxTiles,
  maxBytes: OFFLINE.maxBytes,
  parallel: OFFLINE.parallel,
};
/** Who made the map: shown on it, always, with these links. */
export const CREDITS: { before: string; name: string; url: string }[] = [
  { before: "", name: "OpenFreeMap", url: "https://openfreemap.org" },
  { before: "© ", name: "OpenMapTiles", url: "https://www.openmaptiles.org/" },
  { before: "© ", name: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" },
];
/** The letters both styles use. */
export const FONTS = ["Noto Sans Regular", "Noto Sans Bold", "Noto Sans Italic"];
const SPRITE = "ofm_f384/ofm";
/** The address on the map host of a letter or icon file (tiles: offline.ts, from tileJson). */
export const fileUrl = (kind: "font" | "sprite", rest: string) =>
  kind === "font"
    ? `${TILE_HOST}/fonts/${rest
        .split("/")
        .map((s) => encodeURIComponent(decodeURIComponent(s)))
        .join("/")}.pbf`
    : `${TILE_HOST}/sprites/${SPRITE}${rest.slice("ofm".length)}`;
