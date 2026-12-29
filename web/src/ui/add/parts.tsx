// Small fields that several parts of the place form use (ui/PlaceForm.tsx).
import type { ReactNode } from "react";
import { textDir, useT } from "../../i18n";
import { beenName } from "../../lib/picks";
import type { Member } from "../../lib/roster";
import { Wrong } from "../people/ui";
import { longest, type Form } from "./formValues";
import type { PlaceForm } from "./usePlaceForm";
import type { OnField } from "./usePlaceValues";

/** For a field of the form's simple ones. */
export type FieldProps = { form: Form; onField: OnField };

/** What is not accepted in a field, said under it. id: for the field's aria-describedby. */
export const FieldWrong = ({ id, text }: { id: string; text: string }) => (
  <div id={id}>
    <Wrong text={text} />
  </div>
);

/** How something goes that takes a moment (a search, an upload), or that it failed. */
export const Progress = ({ id, text, failed }: { id: string; text: string; failed?: boolean }) => (
  <div className="progress" id={id}>
    <Wrong text={failed ? text : null} />
    <p className="say" role="status">
      {failed ? "" : text}
    </p>
  </div>
);

/** The name of the place. */
export function NameField({ form: { values, onField, problem } }: { form: PlaceForm }) {
  const t = useT();
  const form = values.f;
  const missing = problem?.field === "name" && !form.name.trim(); // (it is also filled in by a search result)
  return (
    <label>
      {form.cat === "stay" ? t("Name of the stay") : t("Name of the place")}
      <input
        id="f-name"
        dir={textDir(form.name)}
        maxLength={longest("name")}
        value={form.name}
        aria-required="true"
        aria-invalid={missing}
        aria-describedby={missing ? "f-name-msg" : undefined}
        onChange={onField("name")}
      />
      {missing && <FieldWrong id="f-name-msg" text={t("Give it a name")} />}
    </label>
  );
}

/** The trip's own notes on the place. (Someone else's change of them meanwhile is noticed by db.patchPlace: "Not saved" then
 *  shows both texts.) */
export function NotesField({ form, onField }: FieldProps) {
  const t = useT();
  return (
    <label>
      {t("Our notes")}
      <textarea
        id="f-notes"
        dir={textDir(form.notes)}
        maxLength={longest("notes")}
        value={form.notes}
        onChange={onField("notes")}
        placeholder={t("Anything for us: who wants it, what to order, booking ref…")}
      />
    </label>
  );
}

/** The tick "Done". */
export function DoneBox({ form, onField }: FieldProps) {
  useT();
  return (
    <label>
      <input type="checkbox" id="f-done" checked={form.done} onChange={onField("done")} /> {beenName()}
    </label>
  );
}

/** A tick for each person on the trip. chosen: their ids. children: a line under them. */
export function PeopleTicks({
  id,
  title,
  everyone,
  chosen,
  setChosen,
  children,
}: {
  id: string;
  title: string;
  everyone: Member[];
  chosen: string[];
  setChosen: (change: (ids: string[]) => string[]) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const tick = (person: string, on: boolean) =>
    setChosen((ids) => (on ? [...ids, person] : ids.filter((other) => other !== person)));
  return (
    <div className="lbl" role="group" aria-label={title}>
      {title}
      <div className="guests" id={id}>
        {everyone.map((person) => (
          <label key={person.id}>
            <input
              type="checkbox"
              checked={chosen.includes(person.id)}
              onChange={(e) => tick(person.id, e.target.checked)}
            />{" "}
            {person.name}
          </label>
        ))}
        {!everyone.length && <span className="small">{t("Loading…")}</span>}
      </div>
      {children}
    </div>
  );
}
