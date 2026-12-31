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
export const GROUND = { light: "#f4f5f3", dark: "#24292b" };
type Layer = LayerSpecification & { layout?: Record<string, unknown>; paint?: Record<string, unknown> };
type Change = { paint?: Record<string, unknown>; layout?: Record<string, unknown>; minzoom?: number };

/* Both maps are quiet, so that the pins are the strongest thing on them: water is blue, parks are green, and the rest is grey.
   At night the ground is a neutral dark grey, and streets are lighter than it, the larger the lighter.
   Fiord (the dark one) gets other colours, layer by layer; its labels are also small and thin, and get larger. Labels can be
   read on the ground, on water and on parks, and these can be told apart (test/unit/map.test.mjs). */
const HALO = "#15171a";
const NIGHT = { water: "#1d486b", stream: "#2d6491", wood: "#234632", grass: "#294c37", casing: "#191d1f" };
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
  water: { paint: { "fill-color": NIGHT.water } },
  waterway: { paint: { "line-color": NIGHT.stream, "line-opacity": 1 } },
  landuse_residential: { paint: { "fill-color": "#293033", "fill-opacity": 0.6 } },
  landcover_wood: { paint: { "fill-color": NIGHT.wood, "fill-opacity": 1 } },
  park: { paint: { "fill-color": NIGHT.wood, "fill-opacity": 0.5 } },
  park_outline: { paint: { "line-color": "#3d6b4e" } },
  building: { paint: { "fill-color": "#31383b", "fill-opacity": 0.9 } },
  "aeroway-area": { paint: { "fill-color": "#31383b" } },
  "aeroway-taxiway": { paint: { "line-color": "#454b52" } },
  "aeroway-runway-casing": { paint: { "line-color": NIGHT.casing } },
  "aeroway-runway": { paint: { "line-color": "#5a6169" } },
  road_area_pier: { paint: { "fill-color": GROUND.dark } },
  road_pier: { paint: { "line-color": GROUND.dark } },
  highway_path: { paint: { "line-color": "#69727a" } },
  highway_minor: { paint: { "line-color": "#4d545c", "line-opacity": 1 } },
  highway_major_casing: { paint: { "line-color": NIGHT.casing } },
  highway_major_inner: { paint: { "line-color": "#6e7780" } },
  highway_major_subtle: { paint: { "line-color": "#59616a", "line-opacity": 1 } },
  highway_motorway_casing: { paint: { "line-color": NIGHT.casing } },
  highway_motorway_inner: { paint: { "line-color": "#87919a" } },
  highway_motorway_subtle: { paint: { "line-color": "#6e7780" } },
  tunnel_motorway_casing: { paint: { "line-color": NIGHT.casing } },
  tunnel_motorway_inner: { paint: { "line-color": "#4d545c" } },
  railway: { paint: { "line-color": NIGHT.casing } },
  railway_dashline: { paint: { "line-color": "#565d65" } },
  railway_service: { paint: { "line-color": NIGHT.casing } },
  railway_service_dashline: { paint: { "line-color": "#454b52" } },
  railway_transit: { paint: { "line-color": NIGHT.casing } },
  railway_transit_dashline: { paint: { "line-color": "#565d65" } },
  water_name: text("#a8d3f5", 12.5),
  highway_name_other: text("#d5dade", ["interpolate", ["linear"], ["zoom"], 13, 11, 17, 14], 1.6),
  highway_ref: text("#d5dade", 11),
  place_other: text("#c6cdd2", 12),
  place_suburb: text("#c6cdd2", 12.5),
  place_village: text("#dde2e5", 12.5),
  place_town: text("#eceff1", 14),
  place_city: text("#ffffff", 15),
  place_city_large: text("#ffffff", 17),
  place_state: text("#c6cdd2", 12),
  place_country_other: text("#dde2e5", 11),
  place_country_minor: text("#dde2e5", 12),
  place_country_major: text("#ffffff", 13),
};
/** What Fiord doesn't draw at all: the parks and lawns of a town, cemeteries and sports grounds. */
const nightGreen = (from: "landcover" | "landuse", classes: string[]) =>
  ({
    id: `tm-green-${from}`,
    type: "fill",
    source: "openmaptiles",
    "source-layer": from,
    filter: ["match", ["get", "class"], classes, true, false],
    paint: { "fill-color": NIGHT.grass, "fill-antialias": false },
  }) as Layer;
const only = (layer: Layer, rule: unknown[]) =>
  ({ ...layer, filter: "filter" in layer && layer.filter ? ["all", layer.filter, rule] : rule }) as Layer;
/** Water lies on top of the green, or a river through a nature reserve is green: Fiord has it the other way round. It also
 *  draws streams that run in pipes under the streets, and an old town that is protected as if it were a park. */
function nightAreas(layers: Layer[]): Layer[] {
  const isWater = (l: Layer) => l.id === "water" || l.id === "waterway";
  const water = layers
    .filter(isWater)
    .reverse() // (the thin line of a river, which is lighter, goes under its surface)
    .map((l) => only(l, ["!=", ["get", "brunnel"], "tunnel"]));
  const land = layers
    .filter((l) => !isWater(l))
    .map((l) => (/^park/.test(l.id) ? only(l, ["!=", ["get", "class"], "historic"]) : l));
  const at = land.findIndex((l) => l.id === "park_outline") + 1;
  const green = [nightGreen("landcover", ["grass"]), nightGreen("landuse", ["cemetery", "pitch", "track"])];
  return [...land.slice(0, at), ...green, ...water, ...land.slice(at)];
}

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
  if (dark) made.layers = nightAreas(made.layers as Layer[]);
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
