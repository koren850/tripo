// How the map is drawn (docs/APP.md). Loads with MapLibre (base.ts): the styles are big. Where the map's files come from,
// which the list screen needs before that, is in provider.ts.
//
// styles/liberty.json and styles/fiord.json are OpenFreeMap's own styles, unchanged (https://tiles.openfreemap.org/styles/…,
// December 2026; code BSD 3-Clause, design CC BY 4.0). They are part of the app, so the map needs no request for its style.
// Everything we change is below. Every address in them becomes tm://…, which offline.ts answers from the saved map or the net.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { OFFLINE } from "../../../lib/geo.ts";
import { CREDITS } from "./provider";
import { nameKey } from "./tileLetters";
import liberty from "./styles/liberty.json" with { type: "json" };
import fiord from "./styles/fiord.json" with { type: "json" };

/** What the drawn map needs to know about a map service. */
export type MapSource = {
  style(dark: boolean, topo: boolean, lang?: string): StyleSpecification;
  attribution: string;
};

/** Behind the map while it loads, and wherever there is none (map.css has the same two in #map). */
export const GROUND = { light: "#f4f5f3", dark: "#1d2d32" };
type Layer = LayerSpecification & { layout?: Record<string, unknown>; paint?: Record<string, unknown> };
type Change = { paint?: Record<string, unknown>; layout?: Record<string, unknown>; minzoom?: number };

/* Both maps are quiet: pale land, soft water, roads without colours, so that the pins are the only strong colour on them.
   Fiord (the dark one) gets other colours, layer by layer; its labels are also small and thin, and get larger. Labels can be
   read on the ground (test/unit/map.test.mjs). */
const HALO = "#142227";
const text = (color: string, size: unknown, width = 1.4): Change => ({
  paint: {
    "text-color": color,
    "text-halo-color": HALO,
    "text-halo-width": width,
    "text-halo-blur": 0,
    "text-opacity": 1,
  },
  layout: { "text-size": size },
});
const DARK: Record<string, Change> = {
  background: { paint: { "background-color": GROUND.dark } },
  water: { paint: { "fill-color": "#0f1e25" } },
  waterway: { paint: { "line-color": "#0f1e25", "line-opacity": 1 } },
  landuse_residential: { paint: { "fill-color": "#22343a", "fill-opacity": 0.6 } },
  landcover_wood: { paint: { "fill-color": "#203d36", "fill-opacity": 0.7 } },
  park: { paint: { "fill-color": "#234239", "fill-opacity": 0.7 } },
  park_outline: { paint: { "line-color": "#2f5247" } },
  building: { paint: { "fill-color": "#283b41", "fill-opacity": 0.9 } },
  road_area_pier: { paint: { "fill-color": GROUND.dark } },
  road_pier: { paint: { "line-color": GROUND.dark } },
  highway_path: { paint: { "line-color": "#4c6167" } },
  highway_minor: { paint: { "line-color": "#374b51", "line-opacity": 1 } },
  highway_major_casing: { paint: { "line-color": "#17262b" } },
  highway_major_inner: { paint: { "line-color": "#4a6067" } },
  highway_major_subtle: { paint: { "line-color": "#40555b", "line-opacity": 1 } },
  highway_motorway_casing: { paint: { "line-color": "#17262b" } },
  highway_motorway_inner: { paint: { "line-color": "#5b7279" } },
  highway_motorway_subtle: { paint: { "line-color": "#4a6067" } },
  tunnel_motorway_casing: { paint: { "line-color": "#17262b" } },
  tunnel_motorway_inner: { paint: { "line-color": "#3d5259" } },
  railway: { paint: { "line-color": "#17262b" } },
  railway_dashline: { paint: { "line-color": "#4a5d63" } },
  water_name: text("#83b4c0", 12),
  highway_name_other: text("#b4c4c7", ["interpolate", ["linear"], ["zoom"], 13, 11, 17, 14], 1.6),
  highway_ref: text("#b4c4c7", 11),
  place_other: text("#a9bbbe", 12),
  place_suburb: text("#a9bbbe", 12.5),
  place_village: text("#c9d6d8", 12.5),
  place_town: text("#dde7e8", 14),
  place_city: text("#ffffff", 15),
  place_city_large: text("#ffffff", 17),
  place_state: text("#a9bbbe", 12),
  place_country_other: text("#c9d6d8", 11),
  place_country_minor: text("#c9d6d8", 12),
  place_country_major: text("#ffffff", 13),
};

/** The light map: what each kind of layer of Liberty looks like, by its name. The first that fits. Areas and lines: a colour. */
const LIGHT_AREAS: [RegExp, string][] = [
  [/^water/, "#c3dde2"],
  [/park|wood|grass|cemetery|pitch|track/, "#dbe8d6"],
  [/sand/, "#f3eedd"],
  [/ice/, "#ffffff"],
  [/^building/, "#e9ebe8"],
  [/./, GROUND.light],
];
const LIGHT_LINES: [RegExp, string][] = [
  [/^waterway/, "#c3dde2"],
  [/^park/, "#cfdfc9"],
  [/^boundary/, "#b9c2c1"],
  [/rail/, "#d3d7d5"],
  [/(motorway|trunk).*casing/, "#d2d2c6"],
  [/casing/, "#dfe2df"],
  [/motorway|trunk/, "#fffcf0"],
  [/./, "#ffffff"],
];
const LIGHT_LABELS: [RegExp, string][] = [
  [/^water/, "#2f6672"],
  [/city|town|state|country/, "#2b3739"],
  [/^(highway|road)/, "#66716f"],
  [/./, "#56625f"],
];
/** Shops and stops only from close up, and pale: the places of the trip are what one looks for. */
const POI_ZOOM = 15.5;
const pick = (from: [RegExp, string][], id: string) => from.find(([name]) => name.test(id))![1];
function lightLayer(layer: Layer) {
  const { id } = layer;
  const set = (paint: Record<string, unknown>) => (layer.paint = { ...layer.paint, ...paint });
  if (layer.type === "background") set({ "background-color": GROUND.light });
  if (layer.type === "fill") {
    set({ "fill-color": pick(LIGHT_AREAS, id), "fill-opacity": 1 });
    delete layer.paint!["fill-outline-color"];
    // (houses come softly, or a whole city is grey)
    if (id === "building") set({ "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15.5, 1] });
  }
  if (layer.type === "line") set({ "line-color": pick(LIGHT_LINES, id) });
  if (layer.type !== "symbol" || /arrow|shield/.test(id)) return;
  const water = /^water/.test(id);
  set({
    "text-color": pick(LIGHT_LABELS, id),
    "text-halo-color": water ? "#d5e7eb" : "#ffffff",
    "text-halo-width": 1.3,
    "text-halo-blur": 0,
  });
  // (each pond of a park has a name)
  if (water) layer.layout = { ...layer.layout, "text-size": 12, "text-letter-spacing": 0.05 };
  if (!id.startsWith("poi")) return;
  layer.minzoom = Math.max(layer.minzoom ?? 0, POI_ZOOM);
  set({ "icon-opacity": 0.6 });
}
/** Not drawn: patterns, sleepers of the rails, and the numbers of the roads. */
const LOUD = /pattern|wetland|hatching|shield/;

/* What the stock styles lack for a nature trip: paths you can see, and peaks with their heights. There are no contour
   lines and no hill shading, because these tiles carry no elevation: the setting's name says so. */
const outdoors = (dark: boolean, name: unknown): Layer[] => [
  {
    id: "tm-paths",
    type: "line",
    source: "openmaptiles",
    "source-layer": "transportation",
    minzoom: 11,
    filter: ["match", ["get", "class"], ["path", "track"], true, false],
    paint: {
      "line-color": dark ? "#e0ab74" : "#a4501c",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 16, 2.2],
      "line-dasharray": [3, 1.5],
    },
  } as Layer,
  {
    id: "tm-peaks",
    type: "symbol",
    source: "openmaptiles",
    "source-layer": "mountain_peak",
    minzoom: 9,
    layout: {
      "text-field": [
        "concat",
        "▲ ",
        name,
        ["case", ["has", "ele"], ["concat", "\n", ["to-string", ["get", "ele"]], " m"], ""],
      ],
      "text-font": ["Noto Sans Regular"],
      "text-size": 11.5,
    },
    paint: {
      "text-color": dark ? "#f0dcc6" : "#5b3a1e",
      "text-halo-color": dark ? HALO : "#fff",
      "text-halo-width": 1.4,
    },
  } as Layer,
];

/** Names in the reader's language, else in Latin letters, else as written there: one line, not two languages at once. */
const nameIn = (lang: string) => ["coalesce", ["get", nameKey(lang)], ["get", "name:latin"], ["get", "name"]];

/** What of the stock styles isn't drawn: the world's relief picture (only below zoom 7), and 3D buildings: this map never
 *  tilts, and drawing every house in 3D costs a phone a lot for nothing. */
const isDrawn = (layer: LayerSpecification) =>
  !("source" in layer && layer.source === "ne2_shaded") && layer.type !== "fill-extrusion" && !LOUD.test(layer.id);

/** Our changes to one layer of a stock style. name: how names are written. */
function changeLayer(layer: Layer, dark: boolean, name: unknown) {
  if (layer.id === "building") delete layer.maxzoom; // Liberty's flat ones stop where its 3D ones start
  const label = layer.layout?.["text-field"];
  if (label && JSON.stringify(label).includes("name")) layer.layout!["text-field"] = name;
  // Liberty compares this number without checking that it is there, and MapLibre warns about each road without one.
  if ("filter" in layer && layer.filter)
    layer.filter = JSON.parse(
      JSON.stringify(layer.filter).replaceAll('["get","ref_length"]', '["coalesce",["get","ref_length"],99]'),
    );
  const change = dark ? DARK[layer.id] : undefined;
  if (change?.paint) layer.paint = { ...layer.paint, ...change.paint };
  if (change?.layout) layer.layout = { ...layer.layout, ...change.layout };
  if (!dark) lightLayer(layer);
  if (layer.layout?.["text-transform"]) delete layer.layout["text-transform"]; // capitals are harder to read
}

/** The map's style as MapLibre wants it: a ready-made one, with our addresses, less in it, and names in this language. */
function style(dark: boolean, topo: boolean, lang = "en"): StyleSpecification {
  const made = structuredClone(dark ? fiord : liberty) as unknown as StyleSpecification;
  const name = nameIn(lang);
  made.glyphs = "tm://font/{fontstack}/{range}";
  made.sprite = "tm://sprite/ofm";
  made.sources = {
    openmaptiles: {
      type: "vector",
      tiles: ["tm://t/{z}/{x}/{y}"],
      maxzoom: OFFLINE.maxZoom,
      attribution: SOURCE.attribution,
    },
  };
  made.layers = made.layers.filter(isDrawn);
  for (const layer of made.layers as Layer[]) changeLayer(layer, dark, name);
  if (topo) made.layers.push(...outdoors(dark, name));
  return made;
}

/** The one in use: OpenFreeMap. */
export const SOURCE: MapSource = {
  style,
  attribution: CREDITS.map((c) => `${c.before}<a href="${c.url}" target="_blank" rel="noopener">${c.name}</a>`).join(
    " ",
  ),
};
