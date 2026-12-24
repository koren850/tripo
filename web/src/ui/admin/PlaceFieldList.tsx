// The trip's own place fields in the category editor.
import { useT } from "../../i18n";
import { MOST, addTo, newField, newOption, removeAt, type SectionProps, type UsedKeys } from "./categoryDraft";
import { PlaceFieldRow } from "./PlaceFieldRow";

/** used: the keys that a new field or option must not get. */
export function PlaceFieldList({ draft, change, used }: SectionProps & { used: UsedKeys }) {
  const t = useT();
  return (
    <section>
      <h3>{t("Place fields")}</h3>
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
          onAddOption={() => change((copy) => addTo(copy.fields[i].options!, newOption(copy.fields[i], used)))}
          onRemove={() => change((copy) => removeAt(copy.fields, i))}
        />
      ))}
      {draft.fields.length < MOST.fields && (
        <button
          type="button"
          className="btn"
          id="fieldAdd"
          onClick={() => change((copy) => addTo(copy.fields, newField(copy.fields, used)))}
        >
          + {t("Field")}
        </button>
      )}
    </section>
  );
}
