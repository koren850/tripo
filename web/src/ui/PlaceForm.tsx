// Add or edit a place. A new one needs a point, a name and a category; the rest waits under "More details". Only changed
// fields are sent; editing in another language than the place's own saves a translation instead of changing the original.
// A member of the trip gets only what a member may change: notes and done. What is typed is kept until it is saved or
// thrown away (ui/add/drafts.ts).
// This file is the way in: the heading, and which page is open (a form, or the import). The rest is in ui/add/: what a form
// holds and how it is saved (usePlaceForm.ts), the three forms, their fields, the photos and the import.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useApp } from "../data/store";
import { useT } from "../i18n";
import { useBackStep } from "../lib/nav";
import { mayEdit } from "../lib/roster";
import { keepDraft } from "./add/drafts";
import { EditPlaceForm } from "./add/EditPlaceForm";
import { NewPlaceForm } from "./add/NewPlaceForm";
import { NotesOnlyForm } from "./add/NotesOnlyForm";
import { closePage, turnTo, usePage } from "./add/page";
import { useFieldInView } from "./add/useFieldInView";
import { usePlaceForm } from "./add/usePlaceForm";
import { BackBtn } from "./detail/BackBtn";

const Import = lazy(() => import("./add/Import"));

/** The heading of the form. */
export function FormHead() {
  const t = useT();
  const id = useApp((s) => s.formId);
  const stay = useApp((s) => s.formCat === "stay");
  const importing = usePage((s) => s.importing);
  if (importing && !id)
    return (
      <>
        <BackBtn label={t("New place")} onClick={() => turnTo(false)} />
        <h2 style={{ textAlign: "end" }}>{t("Import places")}</h2>
      </>
    );
  const newTitle = stay ? t("Where you stay") : t("New place");
  return (
    <>
      <BackBtn label={t("Back")} />
      <h2 style={{ textAlign: "end" }}>{id ? t("Edit place") : newTitle}</h2>
    </>
  );
}

/** The heading of the form: there the focus goes when the form around it has become another one. */
const focusHeading = () => {
  const heading = document.querySelector<HTMLElement>("#sheethead h2");
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
};
/** The import is a page of its own: its heading gets the focus, and on the way back the button that opened it. */
function useFocusOnImport(isImport: boolean) {
  const was = useRef(isImport);
  useEffect(() => {
    if (was.current === isImport) return;
    was.current = isImport;
    if (isImport) focusHeading();
    else document.getElementById("f-import")?.focus();
  }, [isImport]);
}

/** The form to add or change a place or stay. */
export default function FormBody() {
  const t = useT();
  const id = useApp((s) => s.formId);
  const importing = usePage((s) => s.importing);
  const [again, setAgain] = useState(0);
  useEffect(() => closePage, []);
  useBackStep(importing && !id, () => turnTo(false));
  useFocusOnImport(importing && !id);
  useFieldInView();
  if (importing && !id)
    return (
      <Suspense fallback={<div className="status">{t("Loading…")}</div>}>
        <Import />
      </Suspense>
    );
  return (
    <Editor
      key={again}
      id={id}
      startOver={() => {
        keepDraft(id, null);
        setAgain((n) => n + 1);
        focusHeading();
      }}
    />
  );
}

/** The form for what this person may change. (When their role changes while it is open, what they typed stays.) */
function Editor({ id, startOver }: { id: string | null; startOver: () => void }) {
  const role = useApp((s) => s.role);
  const form = usePlaceForm(id);
  if (!id) return <NewPlaceForm form={form} startOver={startOver} />;
  if (!mayEdit(role)) return <NotesOnlyForm form={form} startOver={startOver} />;
  return <EditPlaceForm id={id} form={form} startOver={startOver} />;
}
