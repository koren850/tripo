// The place form without its looks: what it starts with (the place, or a draft of it), what it holds, checking and saving.
// NewPlaceForm.tsx, EditPlaceForm.tsx and NotesOnlyForm.tsx show it.
import { useMemo, useRef, useState, type FormEvent } from "react";
import { listAgain, useApp } from "../../data/store";
import { closedNow, db, saySaved } from "../../data/sync";
import { textLang, useT } from "../../i18n";
import { isDate, longDay } from "../../lib/days";
import { nightsLeft } from "../../lib/stays";
import { TRIP } from "../../lib/trip";
import type { Place } from "../../lib/places";
import { mayEdit, useRoster } from "../../lib/roster";
import { firstProblem, inputOf, type DateField, type Problem } from "./check";
import { usePinOnMap } from "./DropPin";
import { draftOf } from "./drafts";
import { finder } from "./dupes";
import {
  blankPlace,
  buildAgain,
  buildNewPlace,
  buildPatch,
  formValues,
  languageOf,
  same,
  type Values,
} from "./formValues";
import { useFilledIn } from "./useFilledIn";
import { useFormDraft } from "./useFormDraft";
import { usePhotoUploads } from "./usePhotoUploads";
import { usePlaceValues } from "./usePlaceValues";

/** The date and time fields that hold only a part of one. Their value then reads as empty: only the field itself knows. */
const halfTyped = () =>
  (["from", "to", "day", "time"] as DateField[]).filter(
    (field) => document.querySelector<HTMLInputElement>(`#f-${field}`)?.validity.badInput,
  );

/** At once if it is there: a phone opens its keyboard only then. Else "More details" is just opening. */
function focusOn(input: string) {
  const find = () => document.getElementById(input);
  if (find()) find()!.focus();
  else setTimeout(() => find()?.focus());
}

/** What the form starts with, worked out once: later changes of the place by others don't change an open form. */
function useStart(id: string | null) {
  // (sought: the name of a new place that a search didn't find. Then the open list says nothing about its category.)
  const start = useRef<{ draft: ReturnType<typeof draftOf<Values>>; place: Place; language: string; sought: string }>(
    null,
  );
  if (!start.current) {
    const { places, formCat, formName: sought, cat, filters, meId } = useApp.getState();
    const draft = draftOf<Values>(id);
    const place =
      draft?.start ||
      (id
        ? { ...places.get(id)! }
        : blankPlace(formCat, sought ? "" : cat, sought, filters.day, nightsLeft(places, TRIP, meId)));
    start.current = {
      draft,
      sought: draft || id ? "" : sought,
      place,
      // The language of the texts in the form: that of its draft, or of the app when it was opened. Another one chosen since
      // (also on another device) must not turn what is here into a translation, or a translation into the original.
      language: draft?.lang || textLang(languageOf(place)),
    };
  }
  return start.current;
}

/** id: the place that is changed, or null for a new one. */
export function usePlaceForm(id: string | null) {
  const t = useT();
  useApp((s) => s.trip); // its categories and fields may change while the form is open
  const role = useApp((s) => s.role);
  const places = useApp((s) => s.places);
  const picking = useApp((s) => !!s.picking);
  const everyone = useRoster();

  const { draft, place: start, language, sought } = useStart(id);
  const opened = useRef(formValues(start, id, language)).current; // what the form held when it was opened
  const { values, change, onField } = usePlaceValues(
    draft
      ? {
          ...opened,
          ...draft.values,
          f: { ...opened.f, ...draft.values.f, name: draft.values.f.name || opened.f.name },
        }
      : opened,
  );
  const { f: form, ll: position } = values;

  const [uploading, setUploading] = useState(0); // how many choices of photos are on their way
  const subject = { id, start, language };
  const { dirty, state, settle } = useFormDraft(subject, values, opened, uploading > 0);
  const photos = usePhotoUploads({ subject, values, draft: state, change, setUploading });

  const filledIn = useFilledIn(form, change, { id, hasCat: !!useApp.getState().formCat, sought });
  usePinOnMap(position && !same(position, opened.ll) && !picking ? position : null, form.cat);
  const known = useMemo(() => finder(places), [places]);
  const hasDay = !id && !!start.day; // it was begun from an open day of the plan
  /** The place on the map that a new one looks the same as. */
  const twin = useMemo(
    () => (!id && (form.name.trim() || position) ? known.find({ name: form.name, ...position }) : null),
    [known, form.name, position],
  );

  // What stood in the way when saving was tried, until its field is changed.
  const [problem, setProblem] = useState<Problem | null>(null);
  const clearProblem = (...fields: string[]) => setProblem((now) => (now && fields.includes(now.field) ? null : now));

  const { toast, closeForm } = useApp.getState();
  // Someone deleted the place meanwhile. (A new one that was refused isn't there either: it is under "Not saved".)
  const isRefused = useApp((s) => s.rejected.some((r) => r.kind === "create" && r.id === id));
  const isGone = !!id && !places.has(id) && !isRefused;
  const latest = useRef(start); // the place as it last was
  if (id) latest.current = places.get(id) ?? latest.current;
  /** Put a new place on the map, and open it. */
  const create = (place: Record<string, unknown>, said?: string) => {
    const newId = "u-" + crypto.randomUUID();
    if (!db.createPlace(newId, place)) return;
    settle();
    if (sought) useApp.getState().closeSearch(); // (it is found now: Back leads to the whole list)
    closeForm(newId);
    if (place.cat !== "stay") useApp.setState({ added: newId });
    saySaved(said);
  };
  /** The deleted place, with what the form holds. An owner takes the deletion back, so that marks, translations and history
   *  are there too; an editor can't, and adds it as a new one. */
  const addAgain = async (placeId: string) => {
    const stored = latest.current;
    const patch = buildPatch({ id: placeId, start, stored, opened, now: values, language });
    if (role === "owner") {
      if (!(await db.undoDelete(placeId, stored))) return;
      if (Object.keys(patch).length) db.patchPlace(placeId, patch, start);
      settle();
      closeForm(placeId);
      saySaved();
      return;
    }
    create(buildAgain(stored, patch, useApp.getState().meId));
  };
  const saveEdit = (placeId: string) => {
    const stored = useApp.getState().places.get(placeId);
    // A new place that was refused takes the change along to "Not saved".
    const refused = useApp.getState().rejected.some((r) => r.kind === "create" && r.id === placeId);
    // Deleted: "Add it again". (Deleted this very moment: the form says so first.)
    if (!stored && !refused) {
      if (isGone && mayEdit(role)) addAgain(placeId);
      return;
    }
    const patch = buildPatch({ id: placeId, start, stored, opened, now: values, language });
    const isEmpty = !Object.keys(patch).length;
    if (!isEmpty && !db.patchPlace(placeId, patch, start)) return; // not allowed (any more), and said so: the form stays
    settle();
    if (refused) useApp.setState(listAgain);
    else closeForm(placeId);
    if (isEmpty) toast(t("No changes"));
    else if (refused) toast(t("A change couldn’t be saved."));
    else saySaved();
  };
  const saveNew = () => {
    const by = useApp.getState().meId;
    create(
      buildNewPlace({ start, opened, now: values, language, by }),
      !position
        ? t("Saved. Add a pin so it shows on the map")
        : isDate(form.day) && form.cat !== "stay"
          ? t("Planned for {day}", { day: longDay(form.day) })
          : undefined,
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (uploading) return; // a photo is still uploading: saving now would leave it out
    if (closedNow()) return;
    const found = firstProblem(values, opened, role, halfTyped());
    setProblem(found);
    if (found) focusOn(inputOf(found));
    else if (id) saveEdit(id);
    else saveNew();
  };

  return {
    id,
    start,
    opened,
    draft,
    sought,
    hasDay,
    isTranslation: !!id && language !== languageOf(start),
    values,
    change,
    onField,
    everyone,
    filledIn,
    twin,
    photos,
    isUploading: uploading > 0,
    dirty,
    isGone,
    settle,
    problem,
    clearProblem,
    submit,
  };
}
/** What the forms show. */
export type PlaceForm = ReturnType<typeof usePlaceForm>;
