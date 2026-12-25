// The category as one tap instead of a long list: every category of the trip with its icon. Radio buttons underneath, so
// the arrow keys and screen readers work as in any form.
import { CATS, catName, categoryColor } from "../../lib/places";
import { useT } from "../../i18n";
import { CatIcon } from "../icons";
import { FieldWrong } from "./parts";

/** Choose a category. value "": none yet. missing: saving was tried without one. */
export function CatPick({
  value,
  onChange,
  missing,
}: {
  value: string;
  onChange: (cat: string) => void;
  missing: boolean;
}) {
  const t = useT();
  return (
    <fieldset className="catpick" id="f-cats" aria-describedby={missing ? "f-cat-msg" : undefined}>
      <legend>{t("Category")}</legend>
      {missing && <FieldWrong id="f-cat-msg" text={t("Choose a category")} />}
      {Object.keys(CATS).map((k, i) => (
        <label key={k} style={{ ["--c" as string]: categoryColor(k) }}>
          <input
            type="radio"
            id={i ? undefined : "f-cat" /* where the focus goes when none was chosen (check.ts) */}
            name="f-cat"
            value={k}
            checked={value === k}
            onChange={() => onChange(k)}
          />
          <CatIcon c={k} />
          <span>{catName(k)}</span>
        </label>
      ))}
    </fieldset>
  );
}
