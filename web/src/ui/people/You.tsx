// "You", on top of People: who you are here and what you may do, your language, another phone, and signing out.
import type { ReactNode } from "react";
import { useApp } from "../../data/store";
import { chooseLang } from "../../data/sync";
import { tk, useT } from "../../i18n";
import type { Me, Role } from "./api";
import { ThisDevice } from "./ThisDevice";

/** Your language: saved to the person, so all their devices follow. Nothing in a trip that has only one. */
export function LangPicker() {
  const t = useT();
  const cur = useApp((s) => s.lang);
  const langs = useApp((s) => s.langs);
  if (langs.length < 2) return null;
  return (
    <>
      <h3 className="langhead">{t("Language")}</h3>
      <nav className="langsel" aria-label={t("Language")}>
        {langs.map((l) => (
          <button
            key={l.code}
            type="button"
            lang={l.code}
            aria-pressed={cur === l.code}
            onClick={() => chooseLang(l.code)}
          >
            {l.name}
          </button>
        ))}
      </nav>
    </>
  );
}

/** What you may do, in one line. (An owner reads it in their own row, and changes the name there.) */
const MAY: Partial<Record<Role, string>> = {
  editor: tk("You can add and change places and the trip info."),
  member: tk("You can mark places, write notes and share where to meet."),
  viewer: tk("You can look at everything, but not change it."),
};

/** role: as the list says it, which also knows an owner who hasn't used the passkey yet. children: the row with the name. */
export function You({
  tripId,
  me,
  role,
  onLeft,
  children,
}: {
  tripId: string;
  me: Me;
  role: Role;
  onLeft: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section className="you" aria-labelledby="youTitle">
      <h3 id="youTitle">{t("You")}</h3>
      {children}
      {MAY[role] && (
        <p className="small">
          {t(MAY[role])} {t("To change your name, ask an owner.")}
        </p>
      )}
      <LangPicker />
      <ThisDevice tripId={tripId} me={me} onLeft={onLeft} />
    </section>
  );
}
