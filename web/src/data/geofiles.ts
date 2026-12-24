// The places as files other map apps open: GeoJSON and KML. Only what describes a place goes in: no notes, bookings or
// names of people. A place without a position can't be on a map, so it is left out.
export type Pin = {
  name: string;
  lat?: number | null;
  lng?: number | null;
  cat: string;
  color?: string;
  about?: string;
  tips?: string;
  hours?: string;
  address?: string;
  url?: string;
  must?: boolean;
  rating?: number | null;
};
type Placed = Pin & { lat: number; lng: number };
const placed = (pins: Pin[]) => pins.filter((p): p is Placed => Number.isFinite(p.lat) && Number.isFinite(p.lng));
const web = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);

/** The pins as a GeoJSON file. */
export function geoJson(pins: Pin[]): string {
  return JSON.stringify(
    {
      type: "FeatureCollection",
      features: placed(pins).map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        // marker-color: read by geojson.io, GitHub and others
        properties: Object.fromEntries(
          Object.entries({
            name: p.name,
            category: p.cat,
            address: p.address,
            description: p.about,
            tips: p.tips,
            hours: p.hours,
            url: web(p.url),
            wishlist: p.must || undefined,
            rating: p.rating ?? undefined,
            "marker-color": p.color,
          }).filter(([, v]) => v !== undefined && v !== ""),
        ),
      })),
    },
    null,
    1,
  );
}

/** A text inside XML, without the characters that XML can't hold, not even written as a number. */
const esc = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** "#rrggbb" as KML writes it: opacity, blue, green, red. */
const kmlColor = (c?: string) => {
  const m = /^#(..)(..)(..)$/.exec(c || "");
  return m ? `ff${m[3]}${m[2]}${m[1]}`.toLowerCase() : null;
};
/** One folder for each category. title: the trip's name. */
export function kml(pins: Pin[], title: string): string {
  const folders = new Map<string, Placed[]>();
  for (const p of placed(pins)) folders.set(p.cat, [...(folders.get(p.cat) || []), p]);
  const styles = [
    ...new Set(
      placed(pins)
        .map((p) => kmlColor(p.color))
        .filter((c) => c !== null),
    ),
  ];
  const mark = (p: Placed) => {
    const text = [p.about, p.tips, p.hours, p.address, web(p.url)].filter(Boolean).join("\n\n");
    const color = kmlColor(p.color);
    return `<Placemark><name>${esc(p.name)}</name>${text ? `<description>${esc(text)}</description>` : ""}${color ? `<styleUrl>#c${color}</styleUrl>` : ""}<Point><coordinates>${p.lng},${p.lat}</coordinates></Point></Placemark>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(title)}</name>
${styles.map((c) => `<Style id="c${c}"><IconStyle><color>${c}</color></IconStyle></Style>`).join("\n")}
${[...folders].map(([cat, list]) => `<Folder><name>${esc(cat)}</name>\n${list.map(mark).join("\n")}\n</Folder>`).join("\n")}
</Document></kml>
`;
}
