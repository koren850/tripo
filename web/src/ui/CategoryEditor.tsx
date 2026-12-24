// Settings → Categories and filters: shape the map for this kind of trip without code. Start from a template (city, nature, road trip,
// beach & family, ski), then rename, reorder, recolour, change icons (a drawing or any emoji), add or remove categories and
// sub-categories, choose the quick filters and the search ideas. Saved into the trip's settings (trip/config, base
// "none": only these categories), checked by the server like every settings change.
// The sections are components in ui/admin/; what the draft holds and what is saved from it is in ui/admin/categoryDraft.ts.
import { useMemo, useState } from "react";
import { presetConfig } from "../../../lib/presets.js";
import { BUILT_IN_QUICK } from "../../../lib/shared.js";
import { useApp } from "../data/store";
import { tk, useT } from "../i18n";
import type { Place } from "../lib/places";
import {
  fromConfig,
  newCategory,
  newField,
  newFilter,
  newOption,
  newSub,
  toConfig,
  usedKeys,
  type Draft,
  type Edit,
  type Idea,
} from "./admin/categoryDraft";
import { CategoryRow } from "./admin/CategoryRow";
import { FilterRow } from "./admin/FilterRow";
import type { Data } from "./admin/merge";
import { PlaceFieldRow } from "./admin/PlaceFieldRow";
import { Trouble, useFields, useSave, useUnsaved } from "./admin/save";
import { Templates } from "./admin/Templates";

const QUICK_NAMES: Record<string, string> = {
  veg: tk("🌱 Vegetarian"),
  indoor: tk("☔ Indoor"),
  free: tk("🆓 Free"),
  calm: tk("🤫 Not crowded"),
};
/** As many as the server takes. */
const MOST = { categories: 24, fields: 12, filters: 12, ideas: 16 };

const differ = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
/** Exchange two items of a list. */
function swap<T>(list: T[], a: number, b: number) {
  [list[a], list[b]] = [list[b], list[a]];
}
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
  const { f: draft, setF: setDraft, sent, answered } = useFields<Draft>(() => fromConfig(saving.data));
  const [open, setOpen] = useState<string | null>(null); // the category that is open
  const [dirty, setDirty] = useState(false);
  const [template, setTemplate] = useState<string | null>(null);
  useUnsaved(dirty);
  const counts = useMemo(() => countPlaces(places.values()), [places]);
  const used = useMemo(() => usedKeys(places.values()), [places]);
  const subs = draft.cats.flatMap((category) =>
    category.subs.map(([key, name]) => [key, `${name} · ${category.name}`] as [string, string]),
  );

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
    sent();
    const saved = await saving.save(toConfig(draft, saving.data));
    if (saved) stored(saved);
  };
  const applyTemplate = async (name: string) => {
    sent();
    const saved = await saving.save(presetConfig(name)!, { all: true });
    if (saved) show(saved);
  };

  return (
    <div className="cated">
      <Templates chosen={template} onChoose={setTemplate} onApply={applyTemplate} busy={saving.busy} places={places} />

      <h4>{t("Categories")}</h4>
      <p className="small">
        {t("Tap one to change its name, icon, colour and sub-categories. The order here is the order on the map.")}
      </p>
      {draft.cats.map((category, i) => (
        <CategoryRow
          key={category.key}
          category={category}
          places={counts[category.key] || 0}
          isOpen={open === category.key}
          isFirst={i === 0}
          isLast={i === draft.cats.length - 1}
          onToggle={() => setOpen(open === category.key ? null : category.key)}
          onMove={(by) => change((copy) => swap(copy.cats, i + by, i))}
          onEdit={(edit) => change((copy) => edit(copy.cats[i]))}
          onAddSub={() =>
            change((copy) => {
              copy.cats[i].subs.push(newSub(copy.cats, used));
            })
          }
          onRemove={() =>
            change((copy) => {
              copy.cats.splice(i, 1);
              setOpen(null);
            })
          }
        />
      ))}
      {draft.cats.length < MOST.categories && (
        <button
          className="btn"
          id="catAdd"
          onClick={() =>
            change((copy) => {
              const category = newCategory(copy.cats, used, t("New category"));
              copy.cats.push(category);
              setOpen(category.key);
            })
          }
        >
          + {t("Add a category")}
        </button>
      )}

      <h4>{t("Place fields")}</h4>
      <p className="small">
        {t(
          "Extra details a place can have, e.g. a hike’s distance, ascent or difficulty. Shown on the card and the place page, and usable in filters.",
        )}
      </p>
      {draft.fields.map((field, i) => (
        <PlaceFieldRow
          key={field.key}
          field={field}
          categories={draft.cats}
          onEdit={(edit) => change((copy) => edit(copy.fields[i]))}
          onAddOption={() =>
            change((copy) => {
              copy.fields[i].options!.push(newOption(copy.fields[i], used));
            })
          }
          onRemove={() =>
            change((copy) => {
              copy.fields.splice(i, 1);
            })
          }
        />
      ))}
      {draft.fields.length < MOST.fields && (
        <button
          className="btn small-btn"
          id="fieldAdd"
          onClick={() =>
            change((copy) => {
              copy.fields.push(newField(copy.fields, used));
            })
          }
        >
          + {t("Field")}
        </button>
      )}

      <h4>{t("Quick filters")}</h4>
      <div className="row wrap">
        {BUILT_IN_QUICK.map((key) => (
          <label key={key} className="small chk">
            <input
              type="checkbox"
              checked={draft.quick.includes(key)}
              onChange={(e) =>
                change((copy) => {
                  copy.quick = e.target.checked ? [...copy.quick, key] : copy.quick.filter((other) => other !== key);
                })
              }
            />{" "}
            {t(QUICK_NAMES[key])}
          </label>
        ))}
      </div>
      <p className="small">
        {t("Your own filters: a place matches if it has one of the keywords, or one of the sub-categories.")}
      </p>
      {draft.filters.map((filter, i) => (
        <FilterRow
          key={filter.key}
          filter={filter}
          subs={subs}
          fields={draft.fields}
          onEdit={(edit) => change((copy) => edit(copy.filters[i]))}
          onRemove={() =>
            change((copy) => {
              copy.filters.splice(i, 1);
            })
          }
        />
      ))}
      {draft.filters.length < MOST.filters && (
        <button
          className="btn small-btn"
          onClick={() =>
            change((copy) => {
              copy.filters.push(newFilter(copy.filters));
            })
          }
        >
          + {t("Filter")}
        </button>
      )}

      <h4>{t("Search ideas")}</h4>
      <p className="small">{t("Shown under an empty search box (only those that find something).")}</p>
      {draft.ideas.map((idea, i) => (
        <IdeaRow
          key={i}
          idea={idea}
          onEdit={(edit) => change((copy) => edit(copy.ideas[i]))}
          onRemove={() =>
            change((copy) => {
              copy.ideas.splice(i, 1);
            })
          }
        />
      ))}
      {draft.ideas.length < MOST.ideas && (
        <button
          className="btn small-btn"
          onClick={() =>
            change((copy) => {
              copy.ideas.push(["🔎", ""]);
            })
          }
        >
          + {t("Idea")}
        </button>
      )}

      <Trouble
        s={saving}
        onData={(data, over) => {
          if (over) stored(data);
          else {
            show(data);
            setDirty(differ(data, saving.conflict?.theirs.data));
          }
        }}
      />
      <div className="savebar">
        <button className="btn primary" id="catSave" disabled={!dirty || saving.busy} onClick={save}>
          {t("Save categories")}
        </button>
        {dirty && (
          <button
            className="btn"
            onClick={() => {
              show(saving.data);
              saving.setProblem(null);
            }}
          >
            {t("Undo my edits")}
          </button>
        )}
      </div>
    </div>
  );
}

/** One search idea: an emoji and a word. */
function IdeaRow({
  idea: [emoji, word],
  onEdit,
  onRemove,
}: {
  idea: Idea;
  onEdit: (edit: Edit<Idea>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="row subrow">
      <input
        className="emojiin"
        value={emoji}
        maxLength={8}
        aria-label={t("Emoji")}
        onChange={(e) =>
          onEdit((copy) => {
            copy[0] = e.target.value;
          })
        }
      />
      <input
        value={word}
        maxLength={30}
        aria-label={t("Word")}
        onChange={(e) =>
          onEdit((copy) => {
            copy[1] = e.target.value;
          })
        }
      />
      <button className="btn small-btn danger" aria-label={t("Remove")} onClick={onRemove}>
        ✕
      </button>
    </div>
  );
}
