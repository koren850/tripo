// The quick filters in the category editor: which of the app's own are on, and the trip's own.
import { BUILT_IN_QUICK } from "../../../../lib/shared.js";
import { tk, useT } from "../../i18n";
import { MOST, addTo, newFilter, removeAt, type SectionProps } from "./categoryDraft";
import { FilterRow } from "./FilterRow";

const QUICK_NAMES: Record<string, string> = {
  veg: tk("🌱 Vegetarian"),
  indoor: tk("☔ Indoor"),
  free: tk("🆓 Free"),
  calm: tk("🤫 Not crowded"),
};

/** Settings → Categories and filters → Quick filters: which built-in ones show, and the trip's own. */
export function FilterList({ draft, change }: SectionProps) {
  const t = useT();
  const subs = draft.cats.flatMap((category) =>
    category.subs.map(([key, name]) => [key, `${name} · ${category.name}`] as [string, string]),
  );
  const turn = (key: string, on: boolean) =>
    change((copy) => {
      copy.quick = on ? [...copy.quick, key] : copy.quick.filter((other) => other !== key);
    });
  return (
    <section>
      <h3>{t("Quick filters")}</h3>
      <div className="quicks">
        {BUILT_IN_QUICK.map((key) => (
          <label key={key} className="check">
            <input type="checkbox" checked={draft.quick.includes(key)} onChange={(e) => turn(key, e.target.checked)} />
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
          onRemove={() => change((copy) => removeAt(copy.filters, i))}
        />
      ))}
      {draft.filters.length < MOST.filters && (
        <button
          type="button"
          className="btn"
          onClick={() => change((copy) => addTo(copy.filters, newFilter(copy.filters)))}
        >
          + {t("Filter")}
        </button>
      )}
    </section>
  );
}
