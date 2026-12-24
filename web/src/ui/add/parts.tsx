// Small fields that several parts of the place form use (ui/PlaceForm.tsx).
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useT } from "../../i18n";
import type { Member } from "../../lib/roster";
import { Wrong } from "../people/ui";
import type { Form } from "./formValues";

type FieldEvent = { target: { value: string; checked?: boolean; type?: string } };
/** The form's simple fields, and what to give a field's onChange: onField("name"). */
export type FieldProps = { form: Form; onField: (key: keyof Form) => (e: FieldEvent) => void };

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

/** The name of the place. missing: saving was tried without one. */
export function NameField({ form, onField, missing, onTyped }: FieldProps & { missing: boolean; onTyped: () => void }) {
  const t = useT();
  return (
    <label>
      {form.cat === "stay" ? t("Name of the stay") : t("Name of the place")}
      <input
        id="f-name"
        maxLength={120}
        value={form.name}
        aria-required="true"
        aria-invalid={missing}
        aria-describedby={missing ? "f-name-msg" : undefined}
        onChange={(e) => {
          onField("name")(e);
          onTyped();
        }}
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
        maxLength={3000}
        value={form.notes}
        onChange={onField("notes")}
        placeholder={t("Anything for us: who wants it, what to order, booking ref…")}
      />
    </label>
  );
}

/** The tick "Done". */
export function DoneBox({ form, onField }: FieldProps) {
  const t = useT();
  return (
    <label>
      <input type="checkbox" id="f-done" checked={form.done} onChange={onField("done")} /> {t("Done")}
    </label>
  );
}

/** A tick for each person on the trip. children: a line under them. */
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
  setChosen: Dispatch<SetStateAction<string[]>>;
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
