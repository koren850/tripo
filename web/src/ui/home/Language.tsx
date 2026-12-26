// The language of the pages without a trip: chosen at the foot of the home page, also by someone who can't read the one
// it came up in. (In a trip it is chosen under People.)
import { useApp } from "../../data/store";
import { EN, ownName, setLang, useT } from "../../i18n";
import { READY_MADE } from "../../i18n/packs";
import { Icon } from "../icons";

/** English and the ready-made languages, each by its own name: English first, the others in the order of their names. */
export function Language() {
  const t = useT();
  const current = useApp((s) => s.lang);
  const codes = [...READY_MADE].sort((a, b) => ownName(a).localeCompare(ownName(b), "en"));
  codes.unshift(EN.code);
  if (!codes.includes(current)) codes.push(current); // that of a trip on this phone
  return (
    <label className="footlang">
      <Icon n="globe" size={18} />
      <span className="sr">{t("Language")}</span>
      <select value={current} onChange={(e) => setLang(e.target.value, true)}>
        {codes.map((code) => (
          <option key={code} value={code} lang={code}>
            {ownName(code)}
          </option>
        ))}
      </select>
    </label>
  );
}
