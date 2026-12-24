// One of the trip's own quick filters in the category editor: its emoji and label, and what a place must have to match.
import type { FieldRule, TripField } from "../../../../lib/shared.js";
import { useT } from "../../i18n";
import type { Edit, Filter } from "./categoryDraft";
import { RemoveButton } from "./RemoveButton";
import { Typed } from "./Typed";

const MOST_WORDS = 12;
/** "sushi, view" as a list. */
const wordsIn = (text: string) =>
  text
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, MOST_WORDS);

/** A quick filter. subs: every sub-category of the trip, [key, name]. fields: the trip's own place fields. */
export function FilterRow({
  filter,
  subs,
  fields,
  onEdit,
  onRemove,
}: {
  filter: Filter;
  subs: [string, string][];
  fields: TripField[];
  onEdit: (edit: Edit<Filter>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="filtrow form">
      <div className="onerow">
        <input
          className="emojiin"
          value={filter.emoji}
          maxLength={8}
          aria-label={t("Emoji")}
          onChange={(e) =>
            onEdit((copy) => {
              copy.emoji = e.target.value;
            })
          }
        />
        <input
          value={filter.label}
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
        <RemoveButton name={filter.label} onRemove={onRemove} />
      </div>
      <Typed
        dir="auto"
        value={filter.tags || []}
        show={(tags) => tags.join(", ")}
        read={wordsIn}
        placeholder={t("keywords, comma separated")}
        aria-label={t("Keywords")}
        onValue={(tags) =>
          onEdit((copy) => {
            copy.tags = tags;
          })
        }
      />
      <select
        multiple
        value={filter.subs || []}
        aria-label={t("Sub-categories")}
        onChange={(e) =>
          onEdit((copy) => {
            copy.subs = [...e.target.selectedOptions].map((option) => option.value).slice(0, MOST_WORDS);
          })
        }
      >
        {subs.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      {fields.some((field) => field.type !== "text") && (
        <RuleFields
          rule={filter.field}
          fields={fields}
          onChange={(rule) =>
            onEdit((copy) => {
              copy.field = rule;
            })
          }
        />
      )}
    </div>
  );
}

/** The rule a filter starts with when a field is chosen for it. */
function firstRule(field?: TripField): FieldRule | undefined {
  if (!field) return undefined;
  if (field.type === "number") return { key: field.key, max: 10 };
  if (field.type === "yesno") return { key: field.key, eq: true };
  return { key: field.key, eq: field.options?.[0]?.[0] || "" };
}
const numberIn = (text: string) => {
  const number = Number(text.replace(",", "."));
  return text.trim() && Number.isFinite(number) ? number : undefined;
};
const numberText = (number?: number) => String(number ?? "");

/** A filter's rule on one of the trip's fields: a choice or yes/no value, or a number range. */
function RuleFields({
  rule,
  fields,
  onChange,
}: {
  rule?: FieldRule;
  fields: TripField[];
  onChange: (rule?: FieldRule) => void;
}) {
  const t = useT();
  const field = fields.find(({ key }) => key === rule?.key);
  return (
    <div className="row wrap rulerow">
      <select
        value={rule?.key || ""}
        aria-label={t("Field rule")}
        onChange={(e) => onChange(firstRule(fields.find(({ key }) => key === e.target.value)))}
      >
        <option value="">{t("No field rule")}</option>
        {fields
          .filter(({ type, label }) => type !== "text" && label.trim())
          .map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
      </select>
      {field?.type === "choice" && (
        <select
          value={String(rule?.eq ?? "")}
          aria-label={t("Value")}
          onChange={(e) => onChange({ key: field.key, eq: e.target.value })}
        >
          {(field.options || []).map(([key, label]) => (
            <option key={key} value={key}>
              {label || key}
            </option>
          ))}
        </select>
      )}
      {field?.type === "yesno" && (
        <select
          value={rule?.eq === false ? "no" : "yes"}
          aria-label={t("Value")}
          onChange={(e) => onChange({ key: field.key, eq: e.target.value === "yes" })}
        >
          <option value="yes">{t("Yes")}</option>
          <option value="no">{t("No")}</option>
        </select>
      )}
      {field?.type === "number" && (
        <>
          <label className="small">
            {t("from")}
            <Typed
              className="unitin"
              inputMode="decimal"
              value={rule?.min}
              show={numberText}
              read={numberIn}
              onValue={(min) => onChange({ key: field.key, min, max: rule?.max })}
            />
          </label>
          <label className="small">
            {t("to")}
            <Typed
              className="unitin"
              inputMode="decimal"
              value={rule?.max}
              show={numberText}
              read={numberIn}
              onValue={(max) => onChange({ key: field.key, min: rule?.min, max })}
            />
          </label>
          {field.unit && <bdi className="small">{field.unit}</bdi>}
        </>
      )}
    </div>
  );
}
