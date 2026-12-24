// One of the trip's own place fields in the category editor ("Distance, a number in km, for hikes").
import type { TripField } from "../../../../lib/shared.js";
import { tk, useT } from "../../i18n";
import { removeAt, type Category, type Edit } from "./categoryDraft";
import { RemoveButton } from "./RemoveButton";
import { Typed } from "./Typed";

const TYPE_NAMES: Record<TripField["type"], string> = {
  number: tk("Number"),
  text: tk("Text"),
  choice: tk("Choice"),
  yesno: tk("Yes / no"),
};
const MOST_OPTIONS = 12;

/** What can be chosen in a choice field; at least two. */
function Options({
  options,
  onEdit,
  onAdd,
}: {
  options: [string, string][];
  onEdit: (edit: Edit<TripField>) => void;
  onAdd: () => void;
}) {
  const t = useT();
  return (
    <>
      {options.map(([key, label], i) => (
        <div key={key} className="onerow">
          <input
            value={label}
            dir="auto"
            maxLength={30}
            placeholder={t("Option")}
            aria-label={t("Option")}
            onChange={(e) =>
              onEdit((copy) => {
                copy.options![i][1] = e.target.value;
              })
            }
          />
          <RemoveButton
            name={label}
            disabled={options.length <= 2}
            onRemove={() => onEdit((copy) => removeAt(copy.options!, i))}
          />
        </div>
      ))}
      {options.length < MOST_OPTIONS && (
        <button type="button" className="btn" onClick={onAdd}>
          + {t("Option")}
        </button>
      )}
    </>
  );
}

/** A place field. onEdit: change a copy of it. categories: those it can be limited to. */
export function PlaceFieldRow({
  field,
  categories,
  onEdit,
  onAddOption,
  onRemove,
}: {
  field: TripField;
  categories: Category[];
  onEdit: (edit: Edit<TripField>) => void;
  onAddOption: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="filtrow form fieldrow">
      <div className="onerow">
        <input
          value={field.label}
          dir="auto"
          maxLength={30}
          placeholder={t("Label")}
          aria-label={t("Label")}
          onChange={(e) =>
            onEdit((copy) => {
              copy.label = e.target.value;
            })
          }
        />
        <RemoveButton name={field.label} onRemove={onRemove} />
      </div>
      <div className="onerow">
        <select
          value={field.type}
          aria-label={t("Type")}
          onChange={(e) =>
            onEdit((copy) => {
              copy.type = e.target.value as TripField["type"];
              if (copy.type === "choice" && !copy.options?.length)
                copy.options = [
                  ["a", ""],
                  ["b", ""],
                ];
            })
          }
        >
          {Object.entries(TYPE_NAMES).map(([type, name]) => (
            <option key={type} value={type}>
              {t(name)}
            </option>
          ))}
        </select>
        {field.type === "number" && (
          <Typed
            className="unitin"
            value={field.unit}
            show={(unit) => unit || ""}
            read={(text) => text.trim() || undefined}
            maxLength={8}
            placeholder={t("unit")}
            aria-label={t("Unit")}
            onValue={(unit) =>
              onEdit((copy) => {
                copy.unit = unit;
              })
            }
          />
        )}
      </div>
      {field.type === "choice" && <Options options={field.options || []} onEdit={onEdit} onAdd={onAddOption} />}
      <select
        multiple
        value={field.cats || []}
        aria-label={t("For categories")}
        title={t("For categories (none: all)")}
        onChange={(e) =>
          onEdit((copy) => {
            copy.cats = [...e.target.selectedOptions].map((option) => option.value);
          })
        }
      >
        {categories.map(({ key, name }) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
        <option value="stay">{t("Stays")}</option>
      </select>
      <span className="small">{t("For categories (none selected: all but stays)")}</span>
    </div>
  );
}
