// The category editor's first section: take the categories, filters and ideas of a ready-made template.
import { useEffect, useRef } from "react";
import { PRESETS } from "../../../../lib/presets.ts";
import { tripCategories } from "../../../../lib/shared.ts";
import { rawTripConfig } from "../../data/sync";
import { useT } from "../../i18n";
import type { Place } from "../../lib/places";
import { Icon } from "../icons";
import { Wrong } from "../people/ui";

/** How many places use a category that the template doesn't have. */
function placesWithout(name: string, places: Iterable<Place>) {
  const categories = name === "city" ? tripCategories({}) : PRESETS[name].categories || {};
  const there = new Set([...Object.keys(categories), "stay"]);
  return [...places].filter((p) => !there.has(p.cat === "trip" ? "stay" : p.cat)).length;
}

/** What a template would change, before it is applied. */
function Consequences({ name, places }: { name: string; places: Map<string, Place> }) {
  const t = useT();
  const isTopo = PRESETS[name].mapStyle === "topo";
  const mapChanges = isTopo !== (rawTripConfig().mapStyle === "topo") && name !== "city";
  const lost = placesWithout(name, places.values());
  return (
    <p className="small" id="tplMeans">
      {t("This replaces the categories, quick filters and search ideas with the template’s. Your places stay.")}{" "}
      {mapChanges &&
        t("It also switches the map to {style}, so phones download the map again.", {
          style: isTopo ? t("Outdoors") : t("Streets"),
        })}{" "}
      {lost > 0 &&
        t(
          "{n} places use a category the template doesn’t have: they’ll show under the first category until you change them.",
          { n: String(lost) },
        )}
    </p>
  );
}

/** What the chosen template would do, and the button that does it. It gets the focus, so that it is read out and the
 *  buttons are the next thing. */
function Chosen({
  name,
  places,
  problem,
  busy,
  onApply,
  onCancel,
}: {
  name: string;
  places: Map<string, Place>;
  problem: string | null;
  busy: boolean;
  onApply: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), [name]);
  return (
    <div
      className="rollbox"
      ref={box}
      tabIndex={-1}
      role="group"
      aria-label={t(PRESETS[name].name)}
      aria-describedby="tplMeans"
    >
      <Consequences name={name} places={places} />
      <Wrong text={problem} />
      <div className="row">
        <button type="button" className="btn small-btn primary" id="tplApply" disabled={busy} onClick={onApply}>
          {t("Use this template")}
        </button>
        <button type="button" className="btn small-btn" onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

/** The templates. chosen: the one that is looked at, or null. problem: why the last one wasn't applied. */
export function Templates({
  chosen,
  onChoose,
  onApply,
  problem,
  busy,
  places,
}: {
  chosen: string | null;
  onChoose: (name: string | null) => void;
  onApply: (name: string) => void;
  problem: string | null;
  busy: boolean;
  places: Map<string, Place>;
}) {
  const t = useT();
  return (
    <details className="srcs" open={!!chosen}>
      <summary>{t("Start from a template")}</summary>
      <div className="tpls">
        {Object.entries(PRESETS).map(([name, preset]) => (
          <button
            type="button"
            key={name}
            className="tpl"
            aria-pressed={chosen === name}
            onClick={() => onChoose(name)}
          >
            {chosen === name && (
              <span className="tick">
                <Icon n="check" size={16} sw={3} />
              </span>
            )}
            <b>
              {preset.emoji} {t(preset.name)}
            </b>
            <span className="small">{t(preset.about)}</span>
          </button>
        ))}
      </div>
      {chosen && (
        <Chosen
          name={chosen}
          places={places}
          problem={problem}
          busy={busy}
          onApply={() => onApply(chosen)}
          onCancel={() => onChoose(null)}
        />
      )}
    </details>
  );
}
