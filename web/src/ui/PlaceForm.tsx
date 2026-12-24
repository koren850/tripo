// Add or edit a place. A new one needs a point, a name and a category; the rest waits under "More details". Only changed
// fields are sent; editing in another language than the place's own saves a translation instead of changing the original.
// A member of the trip gets only what a member may change: notes and done. What is typed is kept until it is saved or
// thrown away (ui/add/drafts.ts). The parts of adding a place, and the import, are in ui/add/.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { TRIP, tripCity } from "../lib/trip";
import { useApp } from "../data/store";
import { closedNow, db, uploadPhoto } from "../data/sync";
import { mayEdit, useRoster } from "../lib/roster";
import { FIELDS, fieldsFor, fieldLabel, optLabel } from "../lib/places";
import {
  CATS,
  SUBS,
  catOf,
  STAY_TYPES,
  stayKind,
  galleryOf,
  blobUrl,
  MAX_GALLERY,
  catName,
  tagsOf,
  typedTags,
  forWho,
  listChanges,
  type Place,
} from "../lib/places";
import { field, fieldIn, lang, locale, t as tt, useT } from "../i18n";
import { useUnsaved } from "../lib/unsaved";
import { BackBtn } from "./views";
import { removePlace } from "./detail/remove";
import { goBack, useBackStep } from "../lib/nav";
import { CatPick } from "./add/CatPick";
import { usePinOnMap } from "./add/DropPin";
import { dateSlip, type Slip } from "./add/dates";
import { draftOf, keepDraft } from "./add/drafts";
import { finder } from "./add/dupes";
import { guessCat } from "./add/guess";
import { closePage, turnTo, usePage } from "./add/page";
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
  return (
    <>
      <BackBtn label={t("Back")} />
      <h2 style={{ textAlign: "end" }}>{id ? t("Edit place") : stay ? t("Where you stay") : t("New place")}</h2>
    </>
  );
}

/** asked: the category it was opened for, also a stay. open: that of the open list, which is never a stay. */
const blank = (asked: string, open: string): Place => ({
  cat:
    asked && Object.hasOwn(CATS, asked)
      ? asked
      : Object.hasOwn(CATS, open) && open !== "stay"
        ? open
        : Object.keys(CATS).find((k) => k !== "stay") || "stay",
  name: "",
  address: "",
  about: "",
  tips: "",
  hours: "",
  notes: "",
  must: false,
  book: false,
  booked: false,
  done: false,
});
// The form's text fields (all in TR_FIELDS). Editing them in another language than the place was written in saves a translation.
const TEXT = ["name", "about", "hours", "tips", "notes", "bookHow"] as const;

/** Only the fields the user actually changed are sent, so an edit never overwrites what the other person changed
 *  meanwhile. `before` is the form as it was opened, not the stored place; empty, absent and false are all the same. */
const norm = (v: unknown) =>
  v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && !v.length) ? null : v;
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
function changed(before: Record<string, unknown>, after: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(after)) if (!same(before[k], v)) out[k] = v;
  return out;
}

/** The form to add or change a place or stay. */
export default function FormBody() {
  const t = useT();
  const id = useApp((s) => s.formId);
  const importing = usePage((s) => s.importing);
  const [again, setAgain] = useState(0);
  useEffect(() => closePage, []);
  useBackStep(importing && !id, () => turnTo(false));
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
      }}
    />
  );
}

/** A booking link as it is saved: "example.com/table" gets its https://. null: it isn't a link. */
const linkOf = (typed: string) => {
  const s = typed.trim();
  return !s || /^https?:\/\//i.test(s)
    ? s
    : /^[^\s/:@?#]+\.[^\s/:.@?#]{2,}(:\d+)?([/?#]\S*)?$/.test(s)
      ? `https://${s}`
      : null;
};
/** A number as it is typed, also with a comma. NaN: it isn't one. */
const numberOf = (typed: string) => {
  const n = Number(typed.trim().replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

const formOf = (start: Place, id: string | null, L: string) => ({
  f: {
    name: fieldIn(start, "name", L),
    cat: start.cat === "trip" ? "stay" : start.cat,
    address: start.address || "",
    about: fieldIn(start, "about", L),
    tags: tagsOf(start).join(", "),
    hours: fieldIn(start, "hours", L),
    tips: fieldIn(start, "tips", L),
    notes: fieldIn(start, "notes", L),
    bookHow: fieldIn(start, "bookHow", L),
    bookUrl: start.bookUrl || "",
    must: !!start.must,
    book: !!start.book,
    booked: !!start.booked,
    done: !!start.done,
    stayType: start.stayType || "apartment",
    from: start.from || "",
    to: start.to || "",
    sub: start.sub || (id ? "" : useApp.getState().sub),
    veg: start.veg || "",
    crowd: start.crowd || "",
    day: start.day || "",
    time: start.time || "",
    bookRef: start.bookRef || "",
  },
  guests: Array.isArray(start.guests) ? start.guests : ([] as string[]),
  forList: forWho(start),
  ll: start.lat != null && start.lng != null ? { lat: start.lat, lng: start.lng } : null,
  img: start.img || "",
  // The gallery: more photos besides the main one (what the place offers), up to MAX_GALLERY.
  imgs: galleryOf(start),
  // the trip's own fields, as typed (numbers parsed on save; yes/no and choices by key)
  extra: Object.fromEntries(
    Object.entries(start.extra || {})
      .filter(([, v]) => v != null)
      .map(([k, v]) => [k, typeof v === "boolean" ? (v ? "yes" : "no") : String(v)]),
  ) as Record<string, string>,
});
type Values = ReturnType<typeof formOf>;
/** Whether there is something to keep. The category of a new place comes from the open list: alone it is nothing. */
const typed = (now: Values, opened: Values, id: string | null) => {
  const what = (v: Values) => JSON.stringify(id ? v : { ...v, f: { ...v.f, cat: "", sub: "" } });
  return what(now) !== what(opened);
};

/** By place (null: a new one), the last main photo that was chosen or taken away: an upload of an earlier one says nothing any
 *  more, also when the form was left and opened again since. */
const lastChoice = new Map<string | null, number>();
let choices = 0;
/** The form that is open now, for a photo that was still on its way when this same form was left before. */
let openNow: { id: string | null; change: (add: (v: Values) => Values) => void } | null = null;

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
      (id ? { ...useApp.getState().places.get(id)! } : blank(useApp.getState().formCat, useApp.getState().cat)),
  ).current;
  // The language of the texts in the form: that of its draft, or of the app when it was opened. Another one chosen since (also
  // on another device) must not turn what is here into a translation, or a translation into the original.
  const L = useRef(draft?.lang || lang()).current;
  const base = start.srcLang || "en";
  const inBase = !id || L === base;
  // What the form held when it was opened, and (from the first render) what it holds.
  const opened = useRef(formOf(start, id, L)).current;
  const first = useRef<Values>(
    draft ? { ...opened, ...draft.values, f: { ...opened.f, ...draft.values.f } } : opened,
  ).current;
  const [f, setF] = useState(first.f);
  const [guests, setGuests] = useState(first.guests);
  const [extra, setExtra] = useState(first.extra);
  const [forList, setFor] = useState(first.forList);
  const everyone = useRoster();
  const [ll, setLL] = useState(first.ll);
  const [img, setImg] = useState(first.img);
  const [photoMsg, setPhotoMsg] = useState(first.img ? t("Has a photo") : t("No photo"));
  const [confirmDel, setConfirmDel] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [imgs, setImgs] = useState(first.imgs);
  const [galMsg, setGalMsg] = useState("");
  const [uploading, setUploading] = useState(0);
  const stay = f.cat === "stay";
  const [spot, setSpot] = useState("");
  const [nameless, setNameless] = useState(false);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [wrong, setWrong] = useState(""); // the key of an own field, or "bookurl": what is typed there can't be saved
  const values: Values = { f, guests, forList, ll, img, imgs, extra };

  // Kept on this phone with every change, until it is saved or thrown away.
  const dirty = typed(values, opened, id);
  const settled = useRef(false);
  const left = useRef(dirty);
  left.current = dirty;
  useUnsaved(uploading > 0 || dirty); // Escape alone doesn't close it
  const now = JSON.stringify(values);
  useEffect(() => {
    if (!settled.current && (dirty || draftOf(id))) keepDraft(id, dirty ? { start, values, lang: L } : null);
  }, [now]);
  useEffect(
    () => () => {
      const { places, signedOut, deleted, toast } = useApp.getState();
      if (!left.current || settled.current || signedOut || deleted) return;
      toast(
        id && !places.has(id)
          ? tt("That place was deleted on another phone, so your change wasn’t saved.")
          : tt("Kept as a draft"),
      ); // (its draft can't be opened)
    },
    [],
  );
  /** A photo that has arrived after the form was left goes into its draft, or into the same form if that is open again.
   *  false: this form is still there. */
  const gone = useRef(false);
  const held = useRef(values);
  held.current = values;
  useEffect(() => {
    const me = (openNow = {
      id,
      change: (add) => {
        const v = add(held.current);
        setImgs(v.imgs);
        if (v.img !== held.current.img) {
          setImg(v.img);
          setPhotoMsg(tt("Photo uploaded ✓"));
        }
      },
    });
    return () => {
      gone.current = true;
      if (openNow === me) openNow = null;
    };
  }, []);
  const late = (add: ((v: Values) => Values) | null) => {
    if (!gone.current) return false;
    const { places, signedOut, deleted, toast } = useApp.getState();
    const place = id ? places.get(id) : start;
    const d = draftOf<Values>(id);
    if (settled.current || signedOut || deleted) return true; // thrown away, and the photo with it; or nothing of the trip may stay here
    if (!place) {
      toast(tt("That place was deleted on another phone, so your change wasn’t saved."));
      return true;
    }
    if (add && openNow?.id === id) {
      openNow.change(add);
      return true;
    }
    // No draft, though there was one: saved or thrown away since. Those words don't come back: an edit gets the photo alone.
    if (!add || (!id && !d && left.current)) {
      toast(tt("Upload failed"));
      return true;
    }
    keepDraft(id, {
      start: d?.start || place,
      values: add(d?.values || formOf(place, id, lang())),
      lang: d ? d.lang : lang(),
    });
    toast(tt("Kept as a draft"));
    return true;
  };
  /** Saved, deleted or thrown away: nothing to keep any more. */
  const settle = () => {
    settled.current = true;
    keepDraft(id, null);
  };

  // What a search result filled in gives way to the next result's; what the person typed or chose stays.
  const filled = useRef({ name: "", address: "", catChosen: !id && !!useApp.getState().formCat });
  const latest = useRef(f);
  latest.current = f;
  const choose = (c: Chosen) => {
    setLL({ lat: c.lat, lng: c.lng });
    setSpot(c.label);
    const was = filled.current;
    const o = latest.current;
    const n = { ...o };
    const g = id || was.catChosen ? null : guessCat(c.tag);
    if (c.name && (!o.name.trim() || o.name === was.name)) {
      n.name = was.name = c.name.slice(0, 120);
      setNameless(false);
    }
    // In an edit a result's address replaces the old one: it is the same place, found again. A bare point has none to give.
    if (c.address ? id || !o.address.trim() || o.address === was.address : was.address && o.address === was.address)
      n.address = was.address = (c.address || "").slice(0, 200);
    if (g) Object.assign(n, g);
    setF(n);
  };
  const nameIt = (name: string) => {
    if (!latest.current.name.trim()) {
      filled.current.name = name.slice(0, 120);
      setF((o) => ({ ...o, name: name.slice(0, 120) }));
    }
  };
  const setCat = (cat: string) => {
    filled.current.catChosen = true;
    setF((o) => ({ ...o, cat, sub: SUBS[cat]?.some(([k]) => k === o.sub) ? o.sub : "" }));
  };
  usePinOnMap(ll && !same(ll, opened.ll) && !picking ? ll : null, f.cat);
  const look = useMemo(() => finder(places), [places]);
  const twin = useMemo(
    () => (!id && (f.name.trim() || ll) ? look.find({ name: f.name, ...ll }) : null),
    [look, f.name, ll],
  );

  const up = (k: keyof typeof f) => (e: { target: { value: string; checked?: boolean; type?: string } }) =>
    setF((o) => ({ ...o, [k]: e.target.type === "checkbox" ? !!e.target.checked : e.target.value }));
  const toast = useApp.getState().toast;

  const chosen = () => {
    lastChoice.set(id, ++choices);
    return choices;
  };
  const onFile = async () => {
    const file = fileRef.current?.files?.[0];
    const my = chosen();
    if (fileRef.current) fileRef.current.value = ""; // so that the same photo can be chosen again
    if (!file) return;
    setPhotoMsg(t("Uploading…"));
    setUploading((n) => n + 1);
    try {
      const pid = await uploadPhoto(file);
      const img = "asset:" + pid;
      if (my !== lastChoice.get(id) || late((v) => ({ ...v, img }))) return;
      setImg(img);
      setPhotoMsg(t("Photo uploaded ✓"));
    } catch (e: any) {
      if (my !== lastChoice.get(id) || late(null)) return;
      setPhotoMsg(
        e?.code === "too_large"
          ? t("That photo is too large")
          : e?.code === "offline"
            ? t("You’re offline. Add the photo later.")
            : t("Upload failed"),
      );
    } finally {
      setUploading((n) => n - 1);
    }
  };

  const onGallery = async () => {
    const files = [...(galRef.current?.files || [])].slice(0, MAX_GALLERY - imgs.length);
    if (galRef.current) galRef.current.value = "";
    setUploading((n) => n + 1);
    try {
      for (const [i, file] of files.entries()) {
        setGalMsg(t("Uploading {n} of {total}…", { n: String(i + 1), total: String(files.length) }));
        try {
          const pid = await uploadPhoto(file);
          const more = (l: string[]) => [...l, "asset:" + pid].slice(0, MAX_GALLERY);
          if (!late((v) => ({ ...v, imgs: more(v.imgs) }))) setImgs(more);
        } catch (e: any) {
          if (late(null)) return;
          setGalMsg(e?.code === "offline" ? t("You’re offline. Add the photo later.") : t("Upload failed"));
          return;
        }
      }
      setGalMsg("");
    } finally {
      setUploading((n) => n - 1);
    }
  };

  /** What a set of form values stands for: to save, and (for the opened values) to compare with. */
  const toSave = ({ f, ll, img, extra }: typeof values) => {
    const stay = f.cat === "stay";
    const text: Record<string, string> = {
      name: f.name.trim(),
      about: f.about.trim(),
      hours: f.hours.trim(),
      tips: f.tips.trim(),
      notes: f.notes.trim(),
      bookHow: f.bookHow.trim(),
    };
    const body: Record<string, unknown> = {
      cat: id ? f.cat : catOf(f.cat),
      address: f.address.trim(), // (the settings may have changed while the form was open)
      must: stay ? false : f.must,
      book: stay ? false : f.book,
      booked: stay ? false : f.booked,
      done: stay ? false : f.done,
      bookUrl: linkOf(f.bookUrl) || "",
      lat: ll?.lat ?? null,
      lng: ll?.lng ?? null,
      img,
      ...(stay
        ? { stayType: f.stayType, from: f.from || null, to: f.from && f.to && f.to >= f.from ? f.to : null }
        : {
            sub: SUBS[f.cat]?.some(([k]) => k === f.sub) ? f.sub : null,
            veg: f.veg || null,
            crowd: f.crowd || null,
            day: f.day || null,
            time: f.time || null,
            bookRef: f.bookRef.trim() || null,
          }),
    };
    const own: Record<string, unknown> = {}; // the trip's own fields
    for (const fd of fieldsFor(f.cat)) {
      const raw = (extra[fd.key] ?? "").trim();
      const n = numberOf(raw);
      own[fd.key] = !raw
        ? null
        : fd.type === "number"
          ? Number.isNaN(n)
            ? null
            : n
          : fd.type === "yesno"
            ? raw === "yes"
              ? true
              : raw === "no"
                ? false
                : null
            : fd.type === "choice" && !fd.options!.some(([k]) => k === raw)
              ? null
              : raw.slice(0, 200);
    }
    return { text, body, own };
  };
  /** The lists, each [as stored, as wanted]. */
  const lists = () => {
    const was = tagsOf(start);
    return {
      tags: (f.tags === opened.f.tags ? [was, was] : [was, typedTags(f.tags, was)]) as [string[], string[]],
      imgs: [opened.imgs, imgs] as [string[], string[]],
      ...(stay
        ? { guests: [opened.guests, guests] as [string[], string[]] }
        : { for: [opened.forList, forList] as [string[], string[]] }),
    };
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (uploading) return; // a photo is still uploading: saving now would leave it out
    if (closedNow()) return;
    if (!f.name.trim()) {
      setNameless(true);
      document.getElementById("f-name")?.focus();
      return;
    }
    if (stay && mayEdit(role)) {
      // A date that is only half typed reads as empty: only the field itself knows.
      const half = (["from", "to"] as const).find(
        (k) => document.querySelector<HTMLInputElement>(`#f-${k}`)?.validity.badInput,
      );
      const wrong: Slip | null = half
        ? { at: half, why: "half" }
        : dateSlip(f, opened.f.cat === "stay" ? opened.f : { from: "", to: "" }, TRIP);
      if (wrong) {
        setSlip(wrong);
        document.getElementById(`f-${wrong.at}`)?.focus();
        return;
      }
    }
    // What would be left out is said instead. What was stored like that before doesn't stand in the way.
    const bad = !mayEdit(role)
      ? undefined
      : (fieldsFor(f.cat).find(
          (fd) =>
            fd.type === "number" &&
            extra[fd.key] !== opened.extra[fd.key] &&
            Number.isNaN(numberOf(extra[fd.key] ?? "")),
        )?.key ?? (!stay && f.bookUrl !== opened.f.bookUrl && linkOf(f.bookUrl) === null ? "bookurl" : undefined));
    if (bad) {
      setWrong(bad);
      setMoreOpen(true);
      setTimeout(() => document.getElementById(bad === "bookurl" ? "f-bookurl" : `f-x-${bad}`)?.focus());
      return;
    }
    const halfPlan = stay
      ? undefined
      : (["day", "time"] as const).find((k) => document.querySelector<HTMLInputElement>(`#f-${k}`)?.validity.badInput);
    if (halfPlan) {
      setSlip({ at: halfPlan, why: "half" });
      document.getElementById(`f-${halfPlan}`)?.focus();
      return;
    }
    const { text, body, own } = toSave(values);
    if (id) {
      const before = toSave(opened);
      const now = useApp.getState().places.get(id);
      // A place that isn't there: a new one that was refused takes the change along to "Not saved"; for one that was deleted, the form keeps it.
      const refused = !now && useApp.getState().rejected.some((r) => r.kind === "create" && r.id === id);
      if (!now && !refused) {
        toast(t("That place was deleted on another phone, so your change wasn’t saved."));
        return;
      }
      if (inBase) {
        Object.assign(body, text);
        Object.assign(before.body, before.text);
      }
      const diff = changed(before.body, body);
      // A pin is one thing: half of it could be put together with half of a pin someone else set meanwhile.
      if ("lat" in diff || "lng" in diff) {
        diff.lat = body.lat;
        diff.lng = body.lng;
      }
      // These two can be stored in a form that toSave drops (a link without http, a check-out without a check-in), so
      // "before" looks empty. What was typed decides, or clearing such a value would save nothing.
      if (f.bookUrl !== opened.f.bookUrl) diff.bookUrl = body.bookUrl;
      if (f.to !== opened.f.to && "to" in body) diff.to = body.to;
      // The stored map link was for the old name or address: without one the app searches for the new ones (gmapsUrl).
      if (now?.gmaps && ((inBase && text.name !== before.text.name) || body.address !== before.body.address))
        diff.gmaps = null;
      // Merged by the server per field, like the translations: only the ones changed here, null to remove one.
      const mineOwn = Object.fromEntries(
        Object.entries(own).filter(([k, v]) => !same(before.own[k], v) || (v === false) !== (before.own[k] === false)),
      );
      if (Object.keys(mineOwn).length) diff.extra = mineOwn;
      if (!inBase) {
        // Editing in another language: save what changed as this language's translation; the original stays.
        const mine: Record<string, string> = {};
        for (const k of TEXT) if (text[k] !== before.text[k]) mine[k] = text[k];
        if (Object.keys(mine).length) diff.tr = { [L]: mine };
      }
      Object.assign(diff, listChanges(lists()));
      if (Object.keys(diff).length && !db.patchPlace(id, diff, start)) return; // not allowed (any more), and said so: the form stays
      settle();
      if (refused) useApp.setState({ view: "list", sel: null, picking: null });
      else useApp.getState().closeForm(id);
      toast(!Object.keys(diff).length ? t("No changes") : refused ? t("A change couldn’t be saved.") : t("Saved"));
    } else {
      const nid = "u-" + crypto.randomUUID();
      const extras = Object.fromEntries(Object.entries(own).filter(([, v]) => v != null));
      const all: Record<string, unknown> = {
        ...body,
        ...text,
        ...Object.fromEntries(Object.entries(lists()).map(([k, [, v]]) => [k, v])),
        ...(Object.keys(extras).length ? { extra: extras } : {}),
        ...(L !== "en" ? { srcLang: L } : {}),
        order: Date.now(),
        status: stay ? "ok" : "check",
        note: stay ? "" : t("Added by us, not verified yet."),
      };
      if (!db.createPlace(nid, Object.fromEntries(Object.entries(all).filter(([, v]) => norm(v) !== null)))) return;
      settle();
      useApp.getState().closeForm(nid);
      toast(ll ? t("Saved") : t("Saved. Add a pin so it shows on the map"));
    }
  };

  // (Someone else's change of the notes meanwhile is noticed by db.patchPlace: "Not saved" then shows both texts.)
  const notesField = (
    <label>
      {t("Our notes")}
      <textarea
        id="f-notes"
        maxLength={3000}
        value={f.notes}
        onChange={up("notes")}
        placeholder={t("Anything for us: who wants it, what to order, booking ref…")}
      />
    </label>
  );
  const doneField = (
    <label>
      <input type="checkbox" id="f-done" checked={f.done} onChange={up("done")} /> {t("Done")}
    </label>
  );
  const kept =
    draft &&
    (restarting ? (
      <p className="hint draft" id="f-draft">
        <span role="alert">{t("Throw away what you typed?")}</span>
        <button type="button" className="btn" id="f-over-no" autoFocus onClick={() => setRestarting(false)}>
          {t("Keep")}
        </button>
        <button
          type="button"
          className="btn danger"
          id="f-over2"
          onClick={() => {
            settle();
            startOver();
          }}
        >
          {t("Start over")}
        </button>
      </p>
    ) : (
      <p className="hint draft" id="f-draft">
        <span>
          {t("This is your draft from {when}.", {
            when: new Intl.DateTimeFormat(locale(), {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }).format(draft.at),
          })}
        </span>{" "}
        <button type="button" className="btn" id="f-over" onClick={() => setRestarting(true)}>
          {t("Start over")}
        </button>
      </p>
    ));
  const saveBar: ReactNode = (
    <div className="formbar">
      {discarding ? (
        <>
          <span role="alert">{t("Throw away what you typed?")}</span>
          <button type="button" className="btn" autoFocus onClick={() => setDiscarding(false)}>
            {t("Keep")}
          </button>
          <button
            type="button"
            className="btn danger"
            id="f-discard2"
            onClick={() => {
              settle();
              goBack();
            }}
          >
            {t("Discard")}
          </button>
        </>
      ) : (
        <>
          {dirty && (
            <button type="button" className="btn" id="f-discard" onClick={() => setDiscarding(true)}>
              {t("Discard")}
            </button>
          )}
          <button
            className="btn primary"
            type="submit"
            disabled={uploading > 0}
            title={uploading ? t("Uploading…") : undefined}
          >
            {uploading ? t("Uploading…") : t("Save")}
          </button>
        </>
      )}
    </div>
  );
  const [moreOpen, setMoreOpen] = useState(
    !!draft &&
      !!(
        f.about ||
        f.tips ||
        f.notes ||
        f.hours ||
        f.tags ||
        f.bookHow ||
        f.bookUrl ||
        f.bookRef ||
        f.day ||
        f.time ||
        img ||
        imgs.length
      ),
  );
  const translating = !inBase && (
    <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>
  );
  if (id && !mayEdit(role))
    return (
      <form className="form" id="f" onSubmit={submit}>
        <h3>{f.name}</h3>
        {kept}
        {translating}
        {notesField}
        {!stay && <div className="checks">{doneField}</div>}
        {saveBar}
      </form>
    );

  const nameField = (
    <label>
      {t("Name")}
      <input
        id="f-name"
        maxLength={120}
        value={f.name}
        aria-required="true"
        aria-invalid={nameless}
        aria-describedby={nameless ? "f-name-msg" : undefined}
        onChange={(e) => {
          up("name")(e);
          setNameless(false);
        }}
      />
      {nameless && (
        <span className="say wrong" id="f-name-msg" role="alert">
          {t("Give it a name")}
        </span>
      )}
    </label>
  );
  const where = (
    <Where at={ll} label={spot} address={f.address} onPick={choose} onName={nameIt}>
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
  const staying = stay && (
    <>
      <p className="note" id="f-everyone">
        {t(
          "Everyone on the trip can read this, the address and the notes too. Leave door codes out if that’s not what you want.",
        )}
      </p>
      <div className="row">
        <label>
          {t("Check-in")}
          <input
            type="date"
            id="f-from"
            value={f.from}
            min={TRIP.start}
            max={TRIP.end}
            aria-invalid={slip?.at === "from"}
            aria-describedby={slip?.at === "from" ? "f-dates-msg" : undefined}
            onChange={(e) => {
              up("from")(e);
              setSlip(null);
            }}
          />
        </label>
        <label>
          {t("Check-out")}
          <input
            type="date"
            id="f-to"
            value={f.to}
            min={f.from || TRIP.start}
            aria-invalid={slip?.at === "to"}
            aria-describedby={slip?.at === "to" ? "f-dates-msg" : undefined}
            onChange={(e) => {
              up("to")(e);
              setSlip(null);
            }}
          />
        </label>
      </div>
      {slip && (
        <p className="say wrong" id="f-dates-msg" role="alert">
          {slip.why === "order"
            ? t("The check-out is before the check-in.")
            : slip.why === "alone"
              ? t("Add the check-in too, or clear the check-out.")
              : slip.why === "half"
                ? t("That date isn’t complete.")
                : t("That day is outside the trip: {dates}.", {
                    dates: [TRIP.start, TRIP.end]
                      .filter(Boolean)
                      .map((d) =>
                        new Intl.DateTimeFormat(locale(), {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          timeZone: "UTC",
                        }).format(new Date(d!)),
                      )
                      .join(" – "),
                  })}
        </p>
      )}
      <label>
        {t("Type")}
        <select id="f-staytype" value={f.stayType} onChange={up("stayType")}>
          {STAY_TYPES.map((k) => (
            <option key={k} value={k}>
              {stayKind(k)}
            </option>
          ))}
        </select>
      </label>
      <div className="lbl" role="group" aria-label={t("Who stays here")}>
        {t("Who stays here")}
        <div className="guests" id="f-guests">
          {everyone.map(({ id: who, name }) => (
            <label key={who}>
              <input
                type="checkbox"
                checked={guests.includes(who)}
                onChange={(e) => setGuests((g) => (e.target.checked ? [...g, who] : g.filter((x) => x !== who)))}
              />{" "}
              {name}
            </label>
          ))}
          {!everyone.length && <span className="small">{t("Loading…")}</span>}
        </div>
        <span className="small">{t("Their distances and home button use this place.")}</span>
      </div>
    </>
  );
  const more = (
    <>
      {!stay && (
        <div className="row" id="f-plan">
          <label>
            {t("Day")}
            <input
              type="date"
              id="f-day"
              value={f.day}
              min={TRIP.start}
              max={TRIP.end}
              aria-invalid={slip?.at === "day"}
              aria-describedby={slip?.at === "day" ? "f-plan-msg" : undefined}
              onChange={(e) => {
                up("day")(e);
                setSlip(null);
              }}
            />
          </label>
          <label>
            {t("Time")}
            <input
              type="time"
              id="f-time"
              value={f.time}
              aria-invalid={slip?.at === "time"}
              aria-describedby={slip?.at === "time" ? "f-plan-msg" : undefined}
              onChange={(e) => {
                up("time")(e);
                setSlip(null);
              }}
            />
          </label>
        </div>
      )}
      {!stay && slip && (
        <p className="say wrong" id="f-plan-msg" role="alert">
          {slip.at === "time" ? t("That time isn’t complete.") : t("That date isn’t complete.")}
        </p>
      )}
      {!stay && SUBS[f.cat] && (
        <label>
          {t("Sub-category")}
          <select id="f-sub" value={f.sub} onChange={up("sub")}>
            <option value="">—</option>
            {SUBS[f.cat].map(([k, n]) => (
              <option key={k} value={k}>
                {t(n)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!stay && everyone.length > 1 && (
        <div className="lbl" role="group" aria-label={t("Good for")}>
          {t("Good for")}
          <div className="guests" id="f-for">
            {everyone.map(({ id: who, name }) => (
              <label key={who}>
                <input
                  type="checkbox"
                  checked={forList.includes(who)}
                  onChange={(e) => setFor((g) => (e.target.checked ? [...g, who] : g.filter((x) => x !== who)))}
                />{" "}
                {name}
              </label>
            ))}
          </div>
        </div>
      )}
      {!stay && ["food", "sweets", "drinks"].includes(f.cat) && (
        <label>
          {t("For vegetarians")}
          <select id="f-veg" value={f.veg} onChange={up("veg")}>
            <option value="">—</option>
            <option value="great">{t("Great (mostly vegetarian)")}</option>
            <option value="ok">{t("Good options")}</option>
            <option value="limited">{t("Little choice")}</option>
            <option value="no">{t("Not really")}</option>
          </select>
        </label>
      )}
      {fieldsFor(f.cat).map((fd) => {
        const v = extra[fd.key] ?? "";
        const set = (x: string) => {
          setExtra((e) => ({ ...e, [fd.key]: x }));
          setWrong("");
        };
        const no = wrong === fd.key;
        return (
          <label key={fd.key}>
            {fieldLabel(fd)}
            {fd.unit ? <span className="small"> ({fd.unit})</span> : null}
            {fd.type === "choice" || fd.type === "yesno" ? (
              <select id={`f-x-${fd.key}`} value={v} onChange={(e) => set(e.target.value)}>
                <option value="">—</option>
                {fd.type === "yesno" ? (
                  <>
                    <option value="yes">{t("Yes")}</option>
                    <option value="no">{t("No")}</option>
                  </>
                ) : (
                  fd.options!.map(([k, n]) => (
                    <option key={k} value={k}>
                      {optLabel(fd, k) || n}
                    </option>
                  ))
                )}
              </select>
            ) : (
              <input
                id={`f-x-${fd.key}`}
                value={v}
                maxLength={fd.type === "number" ? 12 : 200}
                inputMode={fd.type === "number" ? "decimal" : undefined}
                aria-invalid={no}
                aria-describedby={no ? `f-x-${fd.key}-msg` : undefined}
                onChange={(e) => set(e.target.value)}
              />
            )}
            {no && (
              <span className="say wrong" id={`f-x-${fd.key}-msg`} role="alert">
                {t("That isn’t a number.")}
              </span>
            )}
          </label>
        );
      })}
      {!stay && (
        <label>
          {t("How crowded")}
          <select id="f-crowd" value={f.crowd} onChange={up("crowd")}>
            <option value="">—</option>
            {["quiet", "moderate", "busy", "packed"].map((k) => (
              <option key={k} value={k}>
                {t(k[0].toUpperCase() + k.slice(1))}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {t("Address")}
        <input
          id="f-addr"
          maxLength={200}
          value={f.address}
          onChange={up("address")}
          placeholder={TRIP.city ? t("Street and number, {city}", { city: tripCity() }) : t("Street and number, city")}
        />
      </label>
      <label>
        {stay ? t("About this place") : t("What is it")}
        <textarea id="f-about" maxLength={2000} value={f.about} onChange={up("about")} />
      </label>
      {!stay && (
        <label>
          {t("Keywords")}{" "}
          <span className="small">{t("(comma separated, for search: sushi, view, hot chocolate…)")}</span>
          <input id="f-tags" value={f.tags} onChange={up("tags")} />
        </label>
      )}
      <label>
        {stay ? t("Dates and check-in") : t("Hours")}
        <input id="f-hours" maxLength={500} value={f.hours} onChange={up("hours")} />
      </label>
      <label>
        {stay ? t("Good to know") : t("Tips")}
        <textarea id="f-tips" maxLength={3000} value={f.tips} onChange={up("tips")} />
      </label>
      {notesField}
      {!stay && (
        <label>
          {t("How to book")}
          <input
            id="f-bookhow"
            maxLength={500}
            value={f.bookHow}
            onChange={up("bookHow")}
            placeholder={t("Where and when to book")}
          />
        </label>
      )}
      {!stay && (
        <label>
          {t("Booking link")}
          <input
            id="f-bookurl"
            maxLength={2000}
            value={f.bookUrl}
            aria-invalid={wrong === "bookurl"}
            aria-describedby={wrong === "bookurl" ? "f-bookurl-msg" : undefined}
            onChange={(e) => {
              up("bookUrl")(e);
              setWrong("");
            }}
            placeholder="https://…"
            inputMode="url"
          />
          {wrong === "bookurl" && (
            <span className="say wrong" id="f-bookurl-msg" role="alert">
              {t("That isn’t a link. A link starts like this: https://example.com")}
            </span>
          )}
        </label>
      )}
      {!stay && (
        <label>
          {t("Booking reference")}
          <input id="f-bookref" maxLength={100} value={f.bookRef} onChange={up("bookRef")} autoComplete="off" />
        </label>
      )}
      <label>
        {t("Photo")}
        <div className="row" id="f-photo-row">
          <span className="small" id="f-photo">
            {photoMsg}
          </span>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            {t("Upload photo")}
          </button>
          {img && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                chosen();
                setImg("");
                setPhotoMsg(t("Photo removed (save to apply)"));
              }}
            >
              {t("Remove")}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        </div>
      </label>
      {!stay && (
        <div className="field" id="f-gallery">
          <span>
            {t("More photos")} <span className="small">{t("(what it offers: inside, a dish, the view)")}</span>
          </span>
          <div className="galedit">
            {imgs.map((a, i) => (
              <span key={a} className="galthumb">
                <img src={blobUrl(a, true)} alt="" loading="lazy" />
                <button
                  type="button"
                  aria-label={t("Remove")}
                  onClick={() => setImgs((l) => l.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </span>
            ))}
            {imgs.length < MAX_GALLERY && (
              <button type="button" className="btn" id="f-gal-add" onClick={() => galRef.current?.click()}>
                + {t("Add photos")}
              </button>
            )}
          </div>
          {galMsg && <span className="small">{galMsg}</span>}
          <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={onGallery} />
        </div>
      )}
      {!stay && (
        <div className="checks">
          <label>
            <input type="checkbox" id="f-must" checked={f.must} onChange={up("must")} /> ★ {t("Wishlist")}
          </label>
          <label>
            <input type="checkbox" id="f-book" checked={f.book} onChange={up("book")} /> {t("Book ahead")}
          </label>
          <label>
            <input type="checkbox" id="f-booked" checked={f.booked} onChange={up("booked")} /> {t("Booked")}
          </label>
          {doneField}
        </div>
      )}
      {id && isOwner && !confirmDel && (
        <button type="button" className="btn danger delplace" id="f-del" onClick={() => setConfirmDel(true)}>
          {t("Delete")}
        </button>
      )}
      {confirmDel && id && isOwner && (
        <div id="f-confirm" className="note">
          <b>{t("Delete “{name}”?", { name: field(start, "name") })}</b>{" "}
          {t("This removes it for everyone. You can bring it back from the history (Settings → History).")}
          <div className="row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn danger"
              id="f-del2"
              onClick={() => {
                if (removePlace(id, field(start, "name"))) settle();
              }}
            >
              {t("Delete")}
            </button>
            <button type="button" className="btn" id="f-keep" onClick={() => setConfirmDel(false)}>
              {t("Keep")}
            </button>
          </div>
        </div>
      )}
    </>
  );

  return (
    <form className="form" id="f" onSubmit={submit} noValidate>
      {kept}
      {id ? (
        <>
          {translating}
          {nameField}
          <label>
            {t("Category")}
            <select id="f-cat" value={f.cat} onChange={(e) => setCat(e.target.value)}>
              {Object.keys(CATS).map((k) => (
                <option key={k} value={k}>
                  {k === "stay" ? t("Stay (where someone sleeps)") : catName(k)}
                </option>
              ))}
            </select>
          </label>
          {where}
          {staying}
          {more}
        </>
      ) : (
        <>
          {where}
          {nameField}
          <CatPick value={id ? f.cat : catOf(f.cat)} onChange={setCat} />
          {staying}
          <details className="more" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
            <summary>
              {t("More details")} <span className="small">{t("address, notes, photos, booking…")}</span>
            </summary>
            {moreOpen && more}
          </details>
          <button type="button" className="linkbtn toimport" id="f-import" onClick={() => turnTo(true)}>
            {t("Import places from a file")}
          </button>
        </>
      )}
      {saveBar}
    </form>
  );
}
