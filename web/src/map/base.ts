// The drawn map under the pins: MapLibre, moved by Leaflet through its adapter. This file and MapLibre load on their own,
// after the list is on screen (drawnMap.ts imports it when the page is idle). If it fails, pins and list work without it.
import L from "leaflet";
import { addProtocol, setWorkerUrl, type Map as GLMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { MaplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { fadeIn } from "../lib/motion";
import { mapFile } from "./offline";
import { SOURCE } from "./source";

/** How the map is drawn: dark, outdoors (topo), and the language of its names. */
export type Look = { dark: boolean; topo: boolean; lang: string };

setWorkerUrl(workerUrl); // our own file: the security policy allows no other kind of worker
addProtocol("tm", async (params, abort) => {
  const buf = await mapFile(params.url.slice("tm://".length), abort.signal);
  return { data: params.type === "json" ? JSON.parse(new TextDecoder().decode(buf)) : buf };
});

// The adapter as it is moves its canvas at once but redraws it a frame later (at most every 32 ms while dragging), so the
// map trails the pins by up to 30 px in a pinch. Redrawing in the same frame keeps them together.
const Together = (MaplibreGL as any).extend({
  getEvents(this: any) {
    return { ...(MaplibreGL.prototype as any).getEvents.call(this), move: this._update };
  },
  _update(this: any, e: unknown) {
    (MaplibreGL.prototype as any)._update.call(this, e);
    if (this._map && !this._zooming) this._glMap.redraw();
  },
  _pinchZoom(this: any, e: unknown) {
    (MaplibreGL.prototype as any)._pinchZoom.call(this, e);
    this._glMap.redraw();
  },
});

/** So long nothing shows, until all of the first look is there. */
const PARTS_MS = 800;

/** Draws the map under everything else. Throws when this phone can't. */
export function addBaseMap(map: L.Map, first: Look) {
  const make = ({ dark, topo, lang }: Look) => SOURCE.style(dark, topo, lang);
  let look = first;
  const layer = new Together({
    style: make(look),
    pixelRatio: Math.min(devicePixelRatio || 1, 2),
    attributionControl: false,
  });
  try {
    layer.addTo(map);
  } catch (e) {
    // half added: Leaflet must not try to move or remove it later
    map.off(layer.getEvents(), layer);
    layer._container?.remove();
    delete (map as any)._layers[(L as any).stamp(layer)];
    throw e;
  }
  const gl: GLMap = layer.getMaplibreMap();

  // It comes softly, as a whole. (Its ground has the colour that is there already.) On a slow connection with what there is.
  const canvas = layer.getContainer() as HTMLElement;
  canvas.style.opacity = "0";
  const show = () => {
    if (!canvas.style.opacity) return;
    canvas.style.opacity = "";
    fadeIn(canvas);
  };
  gl.once("load", show);
  const showAnyway = setTimeout(show, PARTS_MS);

  // Tiles that didn't come (no network, and not saved) are asked for again: soon while the phone says it is online, and
  // when it comes back online. MapLibre alone would leave the gap until the map moves.
  let failed = false;
  let tries = 0;
  let timer = 0; // 0: none is running
  let stopped = false;
  const askAgain = () => {
    timer = 0;
    tries++;
    failed = false;
    gl.refreshTiles("openmaptiles");
  };
  gl.on("error", () => {
    failed = true;
    if (navigator.onLine && !timer && !stopped)
      timer = window.setTimeout(askAgain, Math.min(5000 * 2 ** tries, 120_000));
  });
  gl.on("idle", () => {
    if (!failed) tries = 0;
  });
  // Everything again, letters and icons too.
  const online = () => {
    if (failed) {
      failed = false;
      tries = 0;
      gl.setStyle(make(look), { diff: false });
    }
  };
  addEventListener("online", online);

  return {
    gl,
    setLook(next: Look) {
      if (JSON.stringify(next) !== JSON.stringify(look)) {
        look = next;
        gl.setStyle(make(look));
      }
    },
    /** Before map.remove() (which removes the layer itself). */
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(showAnyway);
      removeEventListener("online", online);
    },
  };
}
