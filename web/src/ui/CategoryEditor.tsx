// Settings → Categories and filters: shape the map for this kind of trip without code. Start from a template (city, nature, road trip,
// beach & family, ski), then rename, reorder, recolour, change icons (a drawing or any emoji), add or remove categories and
// sub-categories, choose the quick filters and the search ideas. Saved into the trip's settings (trip/config, base
// "none": only these categories), checked by the server like every settings change.
// The sections are components in ui/admin/ (Templates, CategoryList, PlaceFieldList, FilterList, IdeaList); what the draft
// holds and what is saved from it is in ui/admin/categoryDraft.ts.
import { useMemo, useState } from "react";
import { presetConfig } from "../../../lib/presets.js";
import { useApp } from "../data/store";
import { useT } from "../i18n";
import type { Place } from "../lib/places";
import { changedConfig, fromConfig, usedKeys, type Draft, type Edit } from "./admin/categoryDraft";
import { CategoryList } from "./admin/CategoryList";
import { FilterList } from "./admin/FilterList";
import { IdeaList } from "./admin/IdeaList";
import type { Data } from "./admin/merge";
import { PlaceFieldList } from "./admin/PlaceFieldList";
import { Clash, useAskBeforeLeaving, useFields, useSave } from "./admin/save";
import { SaveBar } from "./admin/SaveBar";
import { Templates } from "./admin/Templates";

const differ = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
/** How many places each category has. */
function countPlaces(places: Iterable<Place>) {
  const counts: Record<string, number> = {};
  for (const place of places) {
    const key = place.cat === "trip" ? "stay" : place.cat;
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

/** Settings → Categories and filters. */
export default function CategoryEditor() {
  const t = useT();
  const places = useApp((s) => s.places);
  const saving = useSave();
  const { form: draft, setForm: setDraft, sent, answered } = useFields<Draft>(() => fromConfig(saving.data));
  const [dirty, setDirty] = useState(false);
  const [template, setTemplate] = useState<string | null>(null);
  const [triedTemplate, setTriedTemplate] = useState(false); // the last save was a template, so what went wrong is said there
  useAskBeforeLeaving(dirty);
  const counts = useMemo(() => countPlaces(places.values()), [places]);
  const used = useMemo(() => usedKeys(places.values()), [places]);

  const change = (edit: Edit<Draft>) => {
    setDraft((old) => {
      const copy = structuredClone(old);
      edit(copy);
      return copy;
    });
    setDirty(true);
  };
  const show = (data: Data) => {
    setDirty(false);
    setTemplate(null);
    setDraft(fromConfig(data));
  };
  /** Saved; what was changed here while that was on its way stays, still to be saved. */
  const stored = (data: Data) => {
    const answer = fromConfig(data);
    setDirty(differ(answered(answer), answer));
    setTemplate(null);
  };
  const save = async () => {
    setTriedTemplate(false);
    sent();
    const saved = await saving.save(changedConfig(draft, saving.data));
    if (saved) stored(saved);
  };
  const applyTemplate = async (name: string) => {
    setTriedTemplate(true);
    sent();
    const saved = await saving.save(presetConfig(name)!, { all: true });
    if (saved) show(saved);
  };
  const undoEdits = () => {
    show(saving.data);
    saving.setProblem(null);
  };
  const section = { draft, change };

  return (
    <div className="cated form fill">
      <Templates
        chosen={template}
        onChoose={setTemplate}
        onApply={applyTemplate}
        problem={triedTemplate ? saving.problem : null}
        busy={saving.busy}
        places={places}
      />
      <CategoryList {...section} places={counts} used={used} />
      <PlaceFieldList {...section} used={used} />
      <FilterList {...section} />
      <IdeaList {...section} />
      <Clash
        saving={saving}
        onData={(data, over) => {
          if (over) stored(data);
          else {
            show(data);
            setDirty(differ(data, saving.conflict?.theirs.data));
          }
        }}
      />
      {dirty && (
        <SaveBar
          id="catSave"
          label={t("Save categories")}
          problem={triedTemplate ? null : saving.problem}
          busy={saving.busy}
          onSave={save}
        >
          <button type="button" className="btn" onClick={undoEdits}>
            {t("Undo my edits")}
          </button>
        </SaveBar>
      )}
    </div>
  );
}
