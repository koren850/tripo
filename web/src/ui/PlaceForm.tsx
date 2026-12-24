// Add or edit a place. A new one needs a point, a name and a category; the rest waits under "More details". Only changed
// fields are sent; editing in another language than the place's own saves a translation instead of changing the original.
// A member of the trip gets only what a member may change: notes and done. What is typed is kept until it is saved or
// thrown away (ui/add/drafts.ts).
// This file holds the form together: its state, what a search result fills in, checking and saving. Its fields, what is saved
// from them (formValues.ts), the photos and the import are in ui/add/.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { TRIP } from "../lib/trip";
import { useApp } from "../data/store";
import { closedNow, db } from "../data/sync";
import { mayEdit, useRoster } from "../lib/roster";
import { CATS, SUBS, catName, catOf, type Place } from "../lib/places";
import { field, lang, useT } from "../i18n";
import { BackBtn } from "./detail/BackBtn";
import { removePlace } from "./detail/remove";
import { goBack, useBackStep } from "../lib/nav";
import { CatPick } from "./add/CatPick";
import { usePinOnMap } from "./add/DropPin";
import { dateSlip, type Slip } from "./add/dates";
import { draftOf, keepDraft } from "./add/drafts";
import { finder } from "./add/dupes";
import { DeletePlace, DraftNotice, SaveBar } from "./add/FormBar";
import {
  blankPlace,
  buildNewPlace,
  buildPatch,
  formValues,
  languageOf,
  same,
  unreadable,
  type Values,
} from "./add/formValues";
import { guessCat } from "./add/guess";
import { MoreFields } from "./add/MoreFields";
import { closePage, turnTo, usePage } from "./add/page";
import { DoneBox, NameField, NotesField, type FieldProps } from "./add/parts";
import { StayFields } from "./add/StayFields";
import { useFieldInView } from "./add/useFieldInView";
import { useFormDraft } from "./add/useFormDraft";
import { usePhotoUploads } from "./add/usePhotoUploads";
import { Where, type Chosen } from "./add/Where";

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

/** Whether a date or time field holds only a part of one. Its value then reads as empty: only the field itself knows. */
const halfTyped = <K extends "from" | "to" | "day" | "time">(fields: K[]) =>
  fields.find((key) => document.querySelector<HTMLInputElement>(`#f-${key}`)?.validity.badInput);

/** Whether a draft holds anything that is shown under "More details". */
const hasDetails = ({ f: form, img, imgs }: Values) =>
  !!(
    form.about ||
    form.tips ||
    form.notes ||
    form.hours ||
    form.tags ||
    form.bookHow ||
    form.bookUrl ||
    form.bookRef ||
    form.day ||
    form.time ||
    img ||
    imgs.length
  );

function Editor({ id, startOver }: { id: string | null; startOver: () => void }) {
  const t = useT();
  useApp((s) => s.trip); // its categories and fields may change while the form is open
  const role = useApp((s) => s.role);
  const isOwner = role === "owner";
  const places = useApp((s) => s.places);
  const picking = useApp((s) => !!s.picking);
  const draft = useRef(draftOf<Values>(id)).current;
  const start = useRef<Place>(
    draft?.start ||
      (id ? { ...useApp.getState().places.get(id)! } : blankPlace(useApp.getState().formCat, useApp.getState().cat)),
  ).current;
  // The language of the texts in the form: that of its draft, or of the app when it was opened. Another one chosen since (also
  // on another device) must not turn what is here into a translation, or a translation into the original.
  const language = useRef(draft?.lang || lang()).current;
  const isTranslation = !!id && language !== languageOf(start);
  // What the form held when it was opened, and (from the first render) what it holds.
  const opened = useRef(formValues(start, id, language)).current;
  const first = useRef<Values>(
    draft ? { ...opened, ...draft.values, f: { ...opened.f, ...draft.values.f } } : opened,
  ).current;
  const [form, setForm] = useState(first.f);
  const [guests, setGuests] = useState(first.guests);
  const [extra, setExtra] = useState(first.extra);
  const [goodFor, setGoodFor] = useState(first.forList);
  const everyone = useRoster();
  const [position, setPosition] = useState(first.ll);
  const [img, setImg] = useState(first.img);
  const [imgs, setImgs] = useState(first.imgs);
  const [uploading, setUploading] = useState(0); // how many choices of photos are on their way
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [spot, setSpot] = useState(""); // how the position was found, when it has no name of its own
  const [nameless, setNameless] = useState(false);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [wrong, setWrong] = useState(""); // the key of an own field, or "bookurl": what is typed there can't be saved
  const [moreOpen, setMoreOpen] = useState(!!draft && hasDetails(first));
  const isStay = form.cat === "stay";
  const values: Values = { f: form, guests, forList: goodFor, ll: position, img, imgs, extra };
  const subject = { id, start, language };
  const { dirty, state, settle } = useFormDraft(subject, values, opened, uploading > 0);
  const photos = usePhotoUploads({ subject, values, draft: state, setImg, setImgs, setUploading });

  // What a search result filled in gives way to the next result's; what the person typed or chose stays.
  const filled = useRef({ name: "", address: "", catChosen: !id && !!useApp.getState().formCat });
  const latest = useRef(form);
  latest.current = form;
  /** A search result, a link, "Here" or a point on the map was chosen. */
  const choose = (chosen: Chosen) => {
    setPosition({ lat: chosen.lat, lng: chosen.lng });
    setSpot(chosen.label);
    const was = filled.current;
    const old = latest.current;
    const next = { ...old };
    const guess = id || was.catChosen ? null : guessCat(chosen.tag);
    if (chosen.name && (!old.name.trim() || old.name === was.name)) {
      next.name = was.name = chosen.name.slice(0, 120);
      setNameless(false);
    }
    // In an edit a result's address replaces the old one: it is the same place, found again. A bare point has none to give.
    const wasFilled = !!was.address && old.address === was.address;
    const replaceAddress = chosen.address ? id || !old.address.trim() || old.address === was.address : wasFilled;
    if (replaceAddress) next.address = was.address = (chosen.address || "").slice(0, 200);
    if (guess) Object.assign(next, guess);
    setForm(next);
  };
  /** A link gave a name, but no position. */
  const nameIt = (name: string) => {
    if (!latest.current.name.trim()) {
      filled.current.name = name.slice(0, 120);
      setForm((old) => ({ ...old, name: name.slice(0, 120) }));
    }
  };
  const setCategory = (cat: string) => {
    filled.current.catChosen = true;
    setForm((old) => ({ ...old, cat, sub: SUBS[cat]?.some(([key]) => key === old.sub) ? old.sub : "" }));
  };
  usePinOnMap(position && !same(position, opened.ll) && !picking ? position : null, form.cat);
  const known = useMemo(() => finder(places), [places]);
  const twin = useMemo(
    () => (!id && (form.name.trim() || position) ? known.find({ name: form.name, ...position }) : null),
    [known, form.name, position],
  );

  const onField: FieldProps["onField"] = (key) => (e) => {
    const { type, checked, value } = e.target;
    setForm((old) => ({ ...old, [key]: type === "checkbox" ? !!checked : value }));
  };
  const toast = useApp.getState().toast;

  /** What stands in the way of saving is said and gets the focus, one thing at a time. true: there was something. */
  const saidWhatIsWrong = () => {
    const focus = (input: string) => document.getElementById(`f-${input}`)?.focus();
    const sayDate = (found: Slip) => {
      setSlip(found);
      focus(found.at);
      return true;
    };
    if (!form.name.trim()) {
      setNameless(true);
      focus("name");
      return true;
    }
    if (isStay && mayEdit(role)) {
      const half = halfTyped(["from", "to"]);
      if (half) return sayDate({ at: half, why: "half" });
      const badDates = dateSlip(form, opened.f.cat === "stay" ? opened.f : { from: "", to: "" }, TRIP);
      if (badDates) return sayDate(badDates);
    }
    // What would be left out is said instead.
    const bad = mayEdit(role) ? unreadable(values, opened) : undefined;
    if (bad) {
      setWrong(bad);
      setMoreOpen(true);
      setTimeout(() => focus(bad === "bookurl" ? "bookurl" : `x-${bad}`));
      return true;
    }
    const halfPlan = isStay ? undefined : halfTyped(["day", "time"]);
    return halfPlan ? sayDate({ at: halfPlan, why: "half" }) : false;
  };

  const saveEdit = (placeId: string) => {
    const stored = useApp.getState().places.get(placeId);
    // A place that isn't there: a new one that was refused takes the change along to "Not saved"; for one that was deleted, the form keeps it.
    const refused = useApp.getState().rejected.some((r) => r.kind === "create" && r.id === placeId);
    if (!stored && !refused) {
      toast(t("That place was deleted on another phone, so your change wasn’t saved."));
      return;
    }
    const patch = buildPatch({ id: placeId, start, stored, opened, now: values, language });
    const isEmpty = !Object.keys(patch).length;
    if (!isEmpty && !db.patchPlace(placeId, patch, start)) return; // not allowed (any more), and said so: the form stays
    settle();
    if (refused) useApp.setState({ view: "list", sel: null, picking: null });
    else useApp.getState().closeForm(placeId);
    if (isEmpty) toast(t("No changes"));
    else toast(refused ? t("A change couldn’t be saved.") : t("Saved"));
  };

  const saveNew = () => {
    const newId = "u-" + crypto.randomUUID();
    const note = t("Added by us, not verified yet.");
    if (!db.createPlace(newId, buildNewPlace({ start, opened, now: values, language, note }))) return;
    settle();
    useApp.getState().closeForm(newId);
    toast(position ? t("Saved") : t("Saved. Add a pin so it shows on the map"));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (uploading) return; // a photo is still uploading: saving now would leave it out
    if (closedNow() || saidWhatIsWrong()) return;
    if (id) saveEdit(id);
    else saveNew();
  };

  const fields: FieldProps = { form, onField };
  const draftNotice = draft && (
    <DraftNotice
      at={draft.at}
      asking={restarting}
      ask={setRestarting}
      onStartOver={() => {
        settle();
        startOver();
      }}
    />
  );
  const saveBar = (
    <SaveBar
      dirty={dirty}
      uploading={uploading > 0}
      asking={discarding}
      ask={setDiscarding}
      onDiscard={() => {
        settle();
        goBack();
      }}
    />
  );
  const translating = isTranslation && (
    <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>
  );
  if (id && !mayEdit(role))
    return (
      <form className="form fill" id="f" onSubmit={submit}>
        <h3>{form.name}</h3>
        {draftNotice}
        {translating}
        <NotesField {...fields} />
        {!isStay && (
          <div className="checks">
            <DoneBox {...fields} />
          </div>
        )}
        {saveBar}
      </form>
    );

  const name = <NameField {...fields} missing={nameless} onTyped={() => setNameless(false)} />;
  const where = (
    <Where at={position} label={spot} address={form.address} onPick={choose} onName={nameIt}>
      {twin && (
        <p className="twin">
          <span>{t("“{name}” is already on the map.", { name: twin.name })}</span>{" "}
          <button type="button" className="btn" id="f-twin" onClick={() => useApp.getState().openDetail(twin.id)}>
            {t("Open it")}
          </button>
        </p>
      )}
    </Where>
  );
  const clearSlip = () => setSlip(null);
  const stay = isStay && (
    <StayFields
      {...fields}
      slip={slip}
      clearSlip={clearSlip}
      everyone={everyone}
      guests={guests}
      setGuests={setGuests}
    />
  );
  const more = (
    <MoreFields
      {...fields}
      slip={slip}
      clearSlip={clearSlip}
      wrong={wrong}
      clearWrong={() => setWrong("")}
      everyone={everyone}
      goodFor={goodFor}
      setGoodFor={setGoodFor}
      extra={extra}
      setExtra={setExtra}
      img={img}
      imgs={imgs}
      setImgs={setImgs}
      photos={photos}
    />
  );
  if (!id)
    return (
      <form className="form fill" id="f" onSubmit={submit} noValidate>
        {draftNotice}
        {where}
        {name}
        <CatPick value={catOf(form.cat)} onChange={setCategory} />
        {stay}
        <details className="more" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
          <summary>
            {t("More details")} <span className="small">{t("address, notes, photos, booking…")}</span>
          </summary>
          {/* (in a box of its own: browsers put what is in <details> into one of theirs, so a gap between the fields can't be set there) */}
          {moreOpen && <div className="morefields">{more}</div>}
        </details>
        <button type="button" className="linkbtn toimport" id="f-import" onClick={() => turnTo(true)}>
          {t("Import places from a file")}
        </button>
        {saveBar}
      </form>
    );
  return (
    <form className="form fill" id="f" onSubmit={submit} noValidate>
      {draftNotice}
      {translating}
      {name}
      <label>
        {t("Category")}
        <select id="f-cat" value={form.cat} onChange={(e) => setCategory(e.target.value)}>
          {Object.keys(CATS).map((key) => (
            <option key={key} value={key}>
              {key === "stay" ? t("Stay (where someone sleeps)") : catName(key)}
            </option>
          ))}
        </select>
      </label>
      {where}
      {stay}
      {more}
      {isOwner && (
        <DeletePlace
          name={field(start, "name")}
          asking={confirmDelete}
          ask={setConfirmDelete}
          onDelete={() => {
            if (removePlace(id, field(start, "name"))) settle();
          }}
        />
      )}
      {saveBar}
    </form>
  );
}
