// The category as one tap instead of a long list: every category of the trip with its icon. Radio buttons underneath, so
// the arrow keys and screen readers work as in any form.
import { CATS, catName, col } from "../../lib/places";
import { useT } from "../../i18n";
import { CatIcon } from "../icons";

/** Choose a category. */
export function CatPick({ value, onChange }: { value: string; onChange: (cat: string) => void }) {
  const t = useT();
  return (
    <fieldset className="catpick" id="f-cats">
      <legend>{t("Category")}</legend>
      {Object.keys(CATS).map((k) => (
        <label key={k} style={{ ["--c" as string]: col(k) }}>
          <input type="radio" name="f-cat" value={k} checked={value === k} onChange={() => onChange(k)} />
          <CatIcon c={k} />
          <span>{catName(k)}</span>
        </label>
      ))}
    </fieldset>
  );
}
