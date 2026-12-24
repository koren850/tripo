// How the map is drawn, and SOURCE, the whole description of where it comes from (docs/APP.md). Loads with MapLibre
// (base.ts): the styles are big. What the list screen needs before that is in provider.ts.
//
// styles/liberty.json and styles/fiord.json are OpenFreeMap's own styles, unchanged (https://tiles.openfreemap.org/styles/…,
// December 2026; code BSD 3-Clause, design CC BY 4.0). They are part of the app, so the map needs no request for its style.
// Everything we change is below. Every address in them becomes tm://…, which offline.ts answers from the saved map or the net.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { OFFLINE } from "../../../lib/geo.js";
import { CREDITS, OFFLINE_RULES, PROVIDER, TILE_JSON } from "./provider";
import liberty from "./styles/liberty.json" with { type: "json" };
import fiord from "./styles/fiord.json" with { type: "json" };

/** What the app needs to know about a map service. */
export type MapSource = {
  id: string;
  style(dark: boolean, topo: boolean, lang?: string): StyleSpecification;
  tileJson: string;
  attribution: string;
  offline: { allowed: boolean; maxTiles: 3000; maxBytes: 50_000_000; parallel: 4 };
};

/** Behind the map while it loads, and wherever there is none (map.css has the same two in #map). */
export const GROUND = { light: "#f8f4f0", dark: "#2c3a52" };
type Layer = LayerSpecification & { layout?: Record<string, unknown>; paint?: Record<string, unknown> };
type Change = { paint?: Record<string, unknown>; layout?: Record<string, unknown>; minzoom?: number };

/* The dark map: Fiord's blue, a little deeper, with roads that stand out from the ground and labels that can be read
   (Fiord's own are small, thin and close to the ground colour; test/unit/map.test.mjs checks the contrast). */
const HALO = "#1b2536";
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
  water: { paint: { "fill-color": "#18263e" } },
  waterway: { paint: { "line-color": "#18263e", "line-opacity": 1 } },
  landuse_residential: { paint: { "fill-color": "#34435d", "fill-opacity": 0.6 } },
  landcover_wood: { paint: { "fill-color": "#28423f", "fill-opacity": 0.7 } },
  park: { paint: { "fill-color": "#2d4c46", "fill-opacity": 0.7 } },
  park_outline: { paint: { "line-color": "#3d625a" } },
  building: { paint: { "fill-color": "#3a4965", "fill-opacity": 0.9 } },
  road_area_pier: { paint: { "fill-color": GROUND.dark } },
  road_pier: { paint: { "line-color": GROUND.dark } },
  highway_path: { paint: { "line-color": "#6d7fa3" } },
  highway_minor: { paint: { "line-color": "#506083", "line-opacity": 1 } },
  highway_major_casing: { paint: { "line-color": "#222e44" } },
  highway_major_inner: { paint: { "line-color": "#6b7da2" } },
  highway_major_subtle: { paint: { "line-color": "#5c6d90", "line-opacity": 1 } },
  highway_motorway_casing: { paint: { "line-color": "#222e44" } },
  highway_motorway_inner: { paint: { "line-color": "#8494b8" } },
  highway_motorway_subtle: { paint: { "line-color": "#6b7da2" } },
  tunnel_motorway_casing: { paint: { "line-color": "#222e44" } },
  tunnel_motorway_inner: { paint: { "line-color": "#55658a" } },
  railway: { paint: { "line-color": "#1f2a3e" } },
  railway_dashline: { paint: { "line-color": "#6b7894" } },
  water_name: text("#9cc0ee", 12),
  highway_name_other: text("#d3dcec", ["interpolate", ["linear"], ["zoom"], 13, 11, 17, 14], 1.6),
  highway_ref: text("#d3e2ff", 11),
  place_other: text("#c3d0e6", 12),
  place_suburb: text("#c3d0e6", 12.5),
  place_village: text("#dbe4f2", 12.5),
  place_town: text("#e8eef8", 14),
  place_city: text("#ffffff", 15),
  place_city_large: text("#ffffff", 17),
  place_state: text("#b4c1d8", 12),
  place_country_other: text("#dbe4f2", 11),
  place_country_minor: text("#dbe4f2", 12),
  place_country_major: text("#ffffff", 13),
};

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
const nameIn = (lang: string) => ["coalesce", ["get", `name:${lang}`], ["get", "name:latin"], ["get", "name"]];

/** What of the stock styles isn't drawn: the world's relief picture (only below zoom 7), and 3D buildings: this map never
 *  tilts, and drawing every house in 3D costs a phone a lot for nothing. */
const isDrawn = (layer: LayerSpecification) =>
  !("source" in layer && layer.source === "ne2_shaded") && layer.type !== "fill-extrusion";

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
  if (!dark) return;
  const change = DARK[layer.id];
  if (change?.paint) layer.paint = { ...layer.paint, ...change.paint };
  if (change?.layout) layer.layout = { ...layer.layout, ...change.layout };
  if (layer.layout?.["text-transform"]) delete layer.layout["text-transform"]; // capitals are harder to read
}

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
  id: PROVIDER,
  style,
  tileJson: TILE_JSON,
  attribution: CREDITS.map((c) => `${c.before}<a href="${c.url}" target="_blank" rel="noopener">${c.name}</a>`).join(
    " ",
  ),
  offline: OFFLINE_RULES,
};
