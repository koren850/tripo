// Plus and minus above the location button, for a mouse without a wheel to zoom with, and for who can't pinch with two
// fingers. On a phone map.css shows them only while the drawer is down, so that they never crowd the little map above it.
import { useT } from "../i18n";
import { letGo } from "../lib/locate";
import { Icon, named } from "../ui/icons";
import { headedFor } from "./glide";
import type { MapParts } from "./parts";
import { middleAbove } from "./view";

/** The two buttons. */
export function ZoomButtons({ parts }: { parts: MapParts }) {
  const t = useT();
  const zoom = (by: 1 | -1) => {
    letGo(); // like the wheel: from now on the person moves the map
    parts.movedByHand = true;
    parts.moves++;
    const { map } = parts;
    const next = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), headedFor(map).zoom + by));
    map.setZoomAround(middleAbove(), next); // (what one sees in the middle stays there)
  };
  return (
    <div className="zoompair" role="group" aria-label={t("Zoom")}>
      <button type="button" id="zoomIn" {...named(t("Zoom in"))} onClick={() => zoom(1)}>
        <Icon n="plus" size={20} />
      </button>
      <button type="button" id="zoomOut" {...named(t("Zoom out"))} onClick={() => zoom(-1)}>
        <Icon n="minus" size={20} />
      </button>
    </div>
  );
}
