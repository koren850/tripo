// About: what the map and the search are made of, and under which terms (the map data's ask for it).
import { BRAND } from "../../../../lib/brand.js";
import { GEOCODER, TILE_HOST } from "../../../../lib/geo.js";
import { useT } from "../../i18n";

/** Where the code of this site is. The licence (AGPL-3.0) asks for it: whoever runs a changed copy puts the address of their
 *  own code here. */
const SOURCE = "https://github.com/koren850/tripopotamus";

const Out = ({ to, children }: { to: string; children: string }) => (
  <a href={to} target="_blank" rel="noopener noreferrer">
    <bdi>{children}</bdi>
  </a>
);
/** Names, not texts: never translated. */
const PARTS: [string, string, string][] = [
  ["React", "MIT", "https://github.com/react/react"],
  ["Zustand", "MIT", "https://github.com/pmndrs/zustand"],
  ["idb-keyval", "Apache-2.0", "https://github.com/jakearchibald/idb-keyval"],
  ["Leaflet", "BSD-2-Clause", "https://github.com/Leaflet/Leaflet"],
  ["MapLibre GL JS", "BSD-3-Clause", "https://github.com/maplibre/maplibre-gl-js"],
  ["MapLibre GL Leaflet", "ISC", "https://github.com/maplibre/maplibre-gl-leaflet"],
  ["fflate", "MIT", "https://github.com/101arrowz/fflate"],
  ["unzipit", "MIT", "https://github.com/greggman/unzipit"],
  ["SimpleWebAuthn", "MIT", "https://github.com/MasterKale/SimpleWebAuthn"],
  ["Inter", "OFL-1.1", "https://github.com/rsms/inter"],
  ["Bricolage Grotesque", "OFL-1.1", "https://github.com/ateliertriay/bricolage"],
  ["Lucide", "ISC", "https://github.com/lucide-icons/lucide"],
];
/** What the app is made of, and who hears what. heading: one level below that of the page it is on. */
export function About({ heading: Heading = "h3" }: { heading?: "h2" | "h3" }) {
  const t = useT();
  return (
    <div className="about">
      <p>
        {t("{app} is a shared map for a group’s trip. Its data stays on the site you opened it from.", {
          app: BRAND.name,
        })}
      </p>
      <p className="outs">
        <Out to={`${SOURCE}/blob/main/docs/GUIDE.md`}>{t("How to use it")}</Out>{" "}
        <Out to={SOURCE}>{t("Source code")}</Out>
      </p>
      <Heading>{t("The map")}</Heading>
      <p>
        {t(
          "Map data comes from OpenStreetMap’s contributors, under the Open Database License. OpenMapTiles shapes it and OpenFreeMap serves it.",
        )}
      </p>
      <p className="outs">
        <Out to="https://www.openstreetmap.org/copyright">OpenStreetMap</Out>{" "}
        <Out to="https://www.openmaptiles.org/">OpenMapTiles</Out>{" "}
        <Out to="https://openfreemap.org/tos/">OpenFreeMap</Out>
      </p>
      <Heading>{t("Searching for places")}</Heading>
      <p>
        {t("Photon, by komoot, answers searches, also from OpenStreetMap’s data.")}{" "}
        <Out to="https://photon.komoot.io/">Photon</Out>
      </p>
      <Heading>{t("Who hears what")}</Heading>
      <p>
        {t(
          "Your phone asks {map} for the map you look at, and {search} for what you search. They see that request and your internet address, never your trip.",
          { map: new URL(TILE_HOST).host, search: new URL(GEOCODER.url).host },
        )}{" "}
        {t("Whoever runs this site can open every trip on it.")}
      </p>
      <Heading>{t("Built with")}</Heading>
      <ul className="parts">
        {PARTS.map(([name, licence, url]) => (
          <li key={name}>
            <Out to={url}>{name}</Out> <span className="small">{licence}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
