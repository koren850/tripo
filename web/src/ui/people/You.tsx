// "You", on top of People: who you are here and what you may do, your language, another phone, and signing out.
import { useRef, useState, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { chooseLang } from "../../data/sync";
import { browserLang, ownName, tk, useT, wishedLang } from "../../i18n";
import { READY_MADE } from "../../i18n/packs";
import type { Me, Role } from "./api";
import { ThisDevice } from "./ThisDevice";

const baseOf = (code: string) => code.split("-")[0]; // without its region

/** Your language: saved to the person, so all their devices follow. First those of the trip, and yours; behind a button all
 *  the others that come with the app. */
export function LangPicker() {
  const t = useT();
  const cur = useApp((s) => s.lang);
  const ofTrip = useApp((s) => s.langs);
  const [all, showAll] = useState(false);
  const list = useRef<HTMLElement>(null);
  const others = READY_MADE.filter((code) => !ofTrip.some((l) => baseOf(l.code) === baseOf(code)));
  const near = [cur, wishedLang(), browserLang()];
  const shown = [
    ...ofTrip,
    ...others
      .filter((code) => all || near.includes(code))
      .map((code) => ({ code, name: ownName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, "en")),
  ];
  const hidden = ofTrip.length + others.length - shown.length;
  return (
    <>
      <h3 className="langhead">{t("Language")}</h3>
      <nav className="langsel" aria-label={t("Language")} ref={list}>
        {shown.map((l) => (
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
        {hidden > 0 && (
          <button
            type="button"
            id="moreLangs"
            className="more"
            onClick={() => {
              showAll(true);
              // (the button goes: the keyboard is on the language in use then)
              requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus());
            }}
          >
            {t("More languages")}
          </button>
        )}
      </nav>
      {!ofTrip.some((l) => l.code === cur) && (
        <p className="small" id="langHint">
          {t("What people wrote stays in the language they wrote it in.")}
        </p>
      )}
    </>
  );
}

/** What you may do, in one line. (An owner reads it in their own row, and changes the name there.) */
const MAY: Partial<Record<Role, string>> = {
  editor: tk("You can add and change places and the trip info."),
  member: tk("You can mark places, write comments and share where to meet."),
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
