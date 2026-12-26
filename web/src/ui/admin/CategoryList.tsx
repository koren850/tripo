// The categories in the category editor: a row for each, and the button that adds one.
import { useState } from "react";
import { useT } from "../../i18n";
import { useWide } from "../../lib/layout";
import { MOST, addTo, moveAt, newCategory, newSub, removeAt, type SectionProps, type UsedKeys } from "./categoryDraft";
import { CategoryRow } from "./CategoryRow";

/** places: how many places each category has. used: the keys that a new one must not get. */
export function CategoryList({
  draft,
  change,
  places,
  used,
}: SectionProps & { places: Record<string, number>; used: UsedKeys }) {
  const t = useT();
  const wide = useWide();
  const [open, setOpen] = useState<string | null>(null); // the category that is open
  const { cats } = draft;
  const add = () => {
    const category = newCategory(cats, used, t("New category"));
    change((copy) => addTo(copy.cats, category));
    setOpen(category.key);
  };
  return (
    <section>
      <h3>{t("Categories")}</h3>
      <p className="small">
        {wide
          ? t("Click one to change its name, icon, colour and sub-categories. The order here is the order on the map.")
          : t("Tap one to change its name, icon, colour and sub-categories. The order here is the order on the map.")}
      </p>
      {cats.map((category, i) => (
        <CategoryRow
          key={category.key}
          category={category}
          places={places[category.key] || 0}
          movesTo={cats[i === 0 ? 1 : 0]}
          isOpen={open === category.key}
          isFirst={i === 0}
          isLast={i === cats.length - 1}
          onToggle={() => setOpen(open === category.key ? null : category.key)}
          onMove={(by) => change((copy) => moveAt(copy.cats, i, by))}
          onEdit={(edit) => change((copy) => edit(copy.cats[i]))}
          onAddSub={() => change((copy) => addTo(copy.cats[i].subs, newSub(copy.cats, used)))}
          onRemove={() => {
            change((copy) => removeAt(copy.cats, i));
            setOpen(null);
          }}
        />
      ))}
      {cats.length < MOST.categories && (
        <button type="button" className="btn" id="catAdd" onClick={add}>
          + {t("Add a category")}
        </button>
      )}
    </section>
  );
}
