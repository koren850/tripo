// Add or edit a place. Only changed fields are sent; editing in another language than the place's own saves a
// translation instead of changing the original.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { TRIP, tripCity } from "../lib/trip";
import { useApp } from "../data/store";
import { db, uploadPhoto, people } from "../data/sync";
import { FIELDS, fieldsFor, fieldLabel, optLabel } from "../lib/places";
import { CATS, SUBS, STAY_TYPES, stayKind, galleryOf, blobUrl, MAX_GALLERY, catName, tagsOf, forWho, type Place } from "../lib/places";
import { field, lang, useT } from "../i18n";
import { BackBtn } from "./views";
import { pinFromLink, isLink } from "../../../lib/maplink.js";

export function FormHead() {
  const t = useT();
  const id = useApp((s) => s.formId);
  return <><BackBtn label={t("Cancel")} /><h2 style={{ textAlign: "right" }}>{id ? t("Edit place") : t("New place")}</h2></>;
}

const blank = (cat: string): Place => ({ cat: Object.hasOwn(CATS, cat) && cat !== "stay" ? cat : Object.keys(CATS).find((k) => k !== "stay") || "stay", name: "", address: "", about: "", tips: "", hours: "", notes: "", must: false, book: false, booked: false, done: false });
// The form's text fields (all in TR_FIELDS). Editing them in another language than the place was written in saves a translation.
const TEXT = ["name", "about", "hours", "tips", "notes", "bookHow"] as const;

/** Only the fields the user actually changed are sent, so an edit never overwrites what the other person changed
 *  meanwhile. `before` is the form as it was opened, not the stored place; empty, absent and false are all the same. */
const norm = (v: unknown) => (v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && !v.length) ? null : v);
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
function changed(before: Record<string, unknown>, after: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(after)) if (!same(before[k], v)) out[k] = v;
  return out;
}

export default function FormBody() {
  const t = useT();
  const id = useApp((s) => s.formId);
  const isOwner = useApp((s) => s.role === "owner");
  const start = useRef<Place>(id ? { ...useApp.getState().places.get(id)! } : blank(useApp.getState().cat)).current;
  const L = lang(), base = start.srcLang || "en", inBase = !id || L === base;
  const [f, setF] = useState(() => ({
    name: field(start, "name"), cat: start.cat === "trip" ? "stay" : start.cat, address: start.address || "", about: field(start, "about"), tags: tagsOf(start).join(", "),
    hours: field(start, "hours"), tips: field(start, "tips"), notes: field(start, "notes"), bookHow: field(start, "bookHow"), bookUrl: start.bookUrl || "",
    must: !!start.must, book: !!start.book, booked: !!start.booked, done: !!start.done, stayType: start.stayType || "apartment", from: start.from || "", to: start.to || "",
    sub: start.sub || (id ? "" : useApp.getState().sub), veg: start.veg || "", crowd: start.crowd || "",
  }));
  const [guests, setGuests] = useState<string[]>(Array.isArray(start.guests) ? start.guests : []);
  // the trip's own fields, as typed (numbers parsed on save; yes/no and choices by key)
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(start.extra || {}).filter(([, v]) => v != null).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "yes" : "no") : String(v)])));
  const [forList, setFor] = useState<string[]>(forWho(start));
  const [everyone, setEveryone] = useState<string[]>([]);
  const [ll, setLL] = useState<{ lat: number; lng: number } | null>(start.lat != null && start.lng != null ? { lat: start.lat, lng: start.lng } : null);
  const [img, setImg] = useState(start.img || "");
  const [photoMsg, setPhotoMsg] = useState(start.img ? t("Has a photo") : t("No photo"));
  const [confirmDel, setConfirmDel] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null), galRef = useRef<HTMLInputElement>(null);
  // The gallery: more photos besides the main one (what the place offers), up to MAX_GALLERY.
  const [imgs, setImgs] = useState<string[]>(galleryOf(start));
  const [galMsg, setGalMsg] = useState("");
  const [uploading, setUploading] = useState(0);
  const stay = f.cat === "stay";
  const [linkMsg, setLinkMsg] = useState("");
  // Everything the form holds, and (from the first render) what it held when it was opened.
  const values = { f, guests, forList, ll, img, imgs, extra };
  const opened = useRef(values).current;
  useEffect(() => { people.list().then((l) => setEveryone(l.filter((p) => !p.revoked_at && p.role !== "claude").map((p) => p.name))).catch(() => {}); }, []);
  const up = (k: keyof typeof f) => (e: { target: { value: string; checked?: boolean; type?: string } }) =>
    setF((o) => ({ ...o, [k]: e.target.type === "checkbox" ? !!e.target.checked : e.target.value }));
  const toast = useApp.getState().toast;

  const pick = () => {
    useApp.setState({ snap: 0, picking: (p) => { setLL({ lat: p.lat, lng: p.lng }); useApp.setState({ picking: null, snap: 2 }); toast(t("Pin set")); } });
  };
  const fromLink = (v: string) => {
    const pin = pinFromLink(v);
    if (pin) setLL(pin);
    setLinkMsg(!pin && isLink(v) ? t("No pin in that link. Open it in a browser and copy the long address, or tap on the map.") : "");
  };
  const onFile = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setPhotoMsg(t("Uploading…")); setUploading((n) => n + 1);
    try { const pid = await uploadPhoto(file); setImg("asset:" + pid); setPhotoMsg(t("Photo uploaded ✓")); }
    catch (e: any) { setPhotoMsg(e?.code === "too_large" ? t("That photo is too large") : e?.code === "offline" ? t("You’re offline. Add the photo later.") : t("Upload failed")); }
    finally { setUploading((n) => n - 1); }
  };

  const onGallery = async () => {
    const files = [...(galRef.current?.files || [])].slice(0, MAX_GALLERY - imgs.length);
    if (galRef.current) galRef.current.value = "";
    setUploading((n) => n + 1);
    try { for (const [i, file] of files.entries()) {
      setGalMsg(t("Uploading {n} of {total}…", { n: String(i + 1), total: String(files.length) }));
      try { const pid = await uploadPhoto(file); setImgs((l) => [...l, "asset:" + pid].slice(0, MAX_GALLERY)); }
      catch (e: any) { setGalMsg(e?.code === "offline" ? t("You’re offline. Add the photo later.") : t("Upload failed")); return; }
    }
    setGalMsg(""); } finally { setUploading((n) => n - 1); }
  };

  /** The place fields a set of form values stands for: what to save, and (for the opened values) what to compare with. */
  const toSave = ({ f, guests, forList, ll, img, imgs, extra }: typeof values) => {
    const url = f.bookUrl.trim(), stay = f.cat === "stay";
    const text: Record<string, string> = { name: f.name.trim(), about: f.about.trim(), hours: f.hours.trim(), tips: f.tips.trim(), notes: f.notes.trim(), bookHow: f.bookHow.trim() };
    const body: Record<string, unknown> = {
      cat: f.cat, address: f.address.trim(),
      tags: [...new Set(f.tags.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 40),
      must: stay ? false : f.must, book: stay ? false : f.book, booked: stay ? false : f.booked, done: stay ? false : f.done,
      bookUrl: /^https?:\/\//i.test(url) ? url : "", lat: ll?.lat ?? null, lng: ll?.lng ?? null, img, imgs: imgs.length ? imgs : null,
      ...(stay ? { guests, stayType: f.stayType, from: f.from || null, to: f.from && f.to && f.to >= f.from ? f.to : null } : { sub: SUBS[f.cat]?.some(([k]) => k === f.sub) ? f.sub : null, for: forList, veg: f.veg || null, crowd: f.crowd || null }),
    };
    if (FIELDS.length) {
      const ex: Record<string, unknown> = { ...(start.extra || {}) };
      for (const fd of fieldsFor(f.cat)) {
        const raw = (extra[fd.key] ?? "").trim();
        const n = Number(raw.replace(",", "."));
        ex[fd.key] = !raw ? null : fd.type === "number" ? (Number.isFinite(n) ? n : null) : fd.type === "yesno" ? raw === "yes" : raw.slice(0, 200);
      }
      const kept = Object.fromEntries(Object.entries(ex).filter(([, v]) => v != null));
      body.extra = Object.keys(kept).length ? kept : null;
    }
    return { text, body };
  };

  const submit = (e: FormEvent) => {
    if (uploading) { e.preventDefault(); return; } // a photo is still uploading: saving now would leave it out
    e.preventDefault();
    useApp.setState({ picking: null });
    const name = f.name.trim(), address = f.address.trim();
    if (!name) return toast(t("Give it a name"));
    const { text, body } = toSave(values);
    if (inBase) Object.assign(body, text);
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((start.name && !inBase ? start.name : name) + ", " + (address || TRIP.city))}`;
    if (id) {
      const before = toSave(opened);
      if (inBase) Object.assign(before.body, before.text);
      const diff = changed(before.body, body);
      // A pin is one thing: half of it could be put together with half of a pin someone else set meanwhile.
      if ("lat" in diff || "lng" in diff) { diff.lat = body.lat; diff.lng = body.lng; }
      // These two can be stored in a form that toSave drops (a link without http, a check-out without a check-in), so
      // "before" looks empty. What was typed decides, or clearing such a value would save nothing.
      if (f.bookUrl !== opened.f.bookUrl && "bookUrl" in body) diff.bookUrl = body.bookUrl;
      if (f.to !== opened.f.to && "to" in body) diff.to = body.to;
      // A new map search only for a new name (the original one) or address; otherwise the stored link stays.
      if ((inBase && name !== before.text.name) || address !== before.body.address) diff.gmaps = gmaps;
      // Custom fields travel as one object: put the ones changed here on top of the place as it is now.
      if ("extra" in diff) {
        const ex: Record<string, unknown> = { ...(useApp.getState().places.get(id)?.extra || {}) };
        const was = (before.body.extra || {}) as Record<string, unknown>, now = (body.extra || {}) as Record<string, unknown>;
        for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) if (was[k] !== now[k]) now[k] === undefined ? delete ex[k] : (ex[k] = now[k]);
        diff.extra = Object.keys(ex).length ? ex : null;
      }
      if (!inBase) {
        // Editing in another language: save what changed as this language's translation; the original stays.
        // The server merges tr per language and field, so only the changed translations are sent.
        const mine: Record<string, string> = {};
        for (const k of TEXT) if (text[k] !== before.text[k]) mine[k] = text[k];
        if (Object.keys(mine).length) diff.tr = { [L]: mine };
      }
      if (Object.keys(diff).length) db.patchPlace(id, diff);
      useApp.setState({ view: "detail", sel: id });
      toast(Object.keys(diff).length ? t("Saved") : t("No changes"));
    } else {
      const nid = "u-" + Date.now().toString(36);
      db.createPlace(nid, { ...body, gmaps, ...(L !== "en" ? { srcLang: L } : {}), order: Date.now(), status: stay ? "ok" : "check", note: stay ? "" : t("Added by us, not verified yet."), reels: [], fav: false });
      useApp.setState({ view: "detail", sel: nid });
      toast(ll ? t("Saved") : t("Saved. Add a pin so it shows on the map"));
    }
  };

  return (
    <form className="form" id="f" onSubmit={submit}>
      <label>{t("Name")}<input id="f-name" required maxLength={120} value={f.name} onChange={up("name")} /></label>
      <label>{t("Category")}<select id="f-cat" value={f.cat} onChange={up("cat")}>
        {Object.keys(CATS).map((k) => <option key={k} value={k}>{k === "stay" ? t("Stay (where someone sleeps)") : catName(k)}</option>)}
      </select></label>
      {!stay && SUBS[f.cat] && <label>{t("Sub-category")}<select id="f-sub" value={f.sub} onChange={up("sub")}>
        <option value="">—</option>{SUBS[f.cat].map(([k, n]) => <option key={k} value={k}>{t(n)}</option>)}
      </select></label>}
      {!stay && (
        <div className="lbl">{t("Good for")}
          <div className="guests" id="f-for">
            {[...new Set([...everyone, ...forList])].map((n) => (
              <label key={n}><input type="checkbox" checked={forList.includes(n)} onChange={(e) => setFor((g) => e.target.checked ? [...g, n] : g.filter((x) => x !== n))} /> {n}</label>
            ))}
          </div>
        </div>
      )}
      {!stay && ["food", "sweets", "drinks"].includes(f.cat) && <label>{t("For vegetarians")}<select id="f-veg" value={f.veg} onChange={up("veg")}>
        <option value="">—</option><option value="great">{t("Great (mostly vegetarian)")}</option><option value="ok">{t("Good options")}</option><option value="limited">{t("Little choice")}</option><option value="no">{t("Not really")}</option>
      </select></label>}
      {fieldsFor(f.cat).map((fd) => {
        const v = extra[fd.key] ?? "", set = (x: string) => setExtra((e) => ({ ...e, [fd.key]: x }));
        return <label key={fd.key}>{fieldLabel(fd)}{fd.unit ? <span className="small"> ({fd.unit})</span> : null}
          {fd.type === "choice" || fd.type === "yesno"
            ? <select id={`f-x-${fd.key}`} value={v} onChange={(e) => set(e.target.value)}><option value="">—</option>
                {fd.type === "yesno" ? <><option value="yes">{t("Yes")}</option><option value="no">{t("No")}</option></> : fd.options!.map(([k, n]) => <option key={k} value={k}>{optLabel(fd, k) || n}</option>)}</select>
            : <input id={`f-x-${fd.key}`} value={v} maxLength={fd.type === "number" ? 12 : 200} inputMode={fd.type === "number" ? "decimal" : undefined} onChange={(e) => set(e.target.value)} />}
        </label>;
      })}
      {!stay && <label>{t("How crowded")}<select id="f-crowd" value={f.crowd} onChange={up("crowd")}>
        <option value="">—</option>{["quiet", "moderate", "busy", "packed"].map((k) => <option key={k} value={k}>{t(k[0].toUpperCase() + k.slice(1))}</option>)}
      </select></label>}
      {stay && <div className="row">
        <label>{t("Check-in")}<input type="date" id="f-from" value={f.from} min={TRIP.start} max={TRIP.end} onChange={up("from")} /></label>
        <label>{t("Check-out")}<input type="date" id="f-to" value={f.to} min={f.from || TRIP.start} onChange={up("to")} /></label>
      </div>}
      {stay && (
        <>
          <label>{t("Type")}<select id="f-staytype" value={f.stayType} onChange={up("stayType")}>
            {STAY_TYPES.map((k) => <option key={k} value={k}>{stayKind(k)}</option>)}
          </select></label>
          <div className="lbl">{t("Who stays here")}
            <div className="guests" id="f-guests">
              {[...new Set([...everyone, ...guests])].map((n) => (
                <label key={n}><input type="checkbox" checked={guests.includes(n)} onChange={(e) => setGuests((g) => e.target.checked ? [...g, n] : g.filter((x) => x !== n))} /> {n}</label>
              ))}
              {!everyone.length && !guests.length && <span className="small">{t("Loading…")}</span>}
            </div>
            <span className="small">{t("Their distances and home button use this place.")}</span>
          </div>
        </>
      )}
      <label>{t("Address")}<input id="f-addr" maxLength={200} value={f.address} onChange={up("address")} placeholder={TRIP.city ? t("Street and number, {city}", { city: tripCity() }) : t("Street and number, city")} /></label>
      <label>{t("Location")}
        <div className="row">
          <button type="button" className="btn" id="f-pick" onClick={pick}>{t("Tap on map")}</button>
          <button type="button" className="btn" id="f-here" onClick={() => { const c = (window as any).__mapCenter; if (c) setLL(c); }}>{t("Use map centre")}</button>
        </div>
        <input id="f-gm" placeholder={t("…or paste a Google Maps link with coordinates")} onChange={(e) => fromLink(e.target.value)} />
        {linkMsg && <span className="small" id="f-gm-msg" role="status">{linkMsg}</span>}
        <span className="small" id="f-ll">{ll ? t("Pin at {ll}", { ll: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}` }) : t("No pin yet")}</span>
      </label>
      {!inBase && <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>}
      <label>{stay ? t("About this place") : t("What is it")}<textarea id="f-about" maxLength={2000} value={f.about} onChange={up("about")} /></label>
      {!stay && <label>{t("Keywords")} <span className="small">{t("(comma separated, for search: sushi, view, hot chocolate…)")}</span><input id="f-tags" value={f.tags} onChange={up("tags")} /></label>}
      <label>{stay ? t("Dates and check-in") : t("Hours")}<input id="f-hours" maxLength={500} value={f.hours} onChange={up("hours")} /></label>
      <label>{stay ? t("Good to know") : t("Tips")}<textarea id="f-tips" maxLength={3000} value={f.tips} onChange={up("tips")} /></label>
      <label>{t("Our notes")}<textarea id="f-notes" maxLength={3000} value={f.notes} onChange={up("notes")} placeholder={t("Anything for us: who wants it, what to order, booking ref…")} /></label>
      {!stay && <label>{t("How to book")}<input id="f-bookhow" maxLength={500} value={f.bookHow} onChange={up("bookHow")} placeholder={t("Where and when to book")} /></label>}
      {!stay && <label>{t("Booking link")}<input id="f-bookurl" value={f.bookUrl} onChange={up("bookUrl")} placeholder="https://…" inputMode="url" /></label>}
      <label>{t("Photo")}
        <div className="row" id="f-photo-row">
          <span className="small" id="f-photo">{photoMsg}</span>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>{t("Upload photo")}</button>
          {img && <button type="button" className="btn" onClick={() => { setImg(""); setPhotoMsg(t("Photo removed (save to apply)")); }}>{t("Remove")}</button>}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        </div>
      </label>
      {!stay && <div className="field" id="f-gallery">
        <span>{t("More photos")} <span className="small">{t("(what it offers: inside, a dish, the view)")}</span></span>
        <div className="galedit">
          {imgs.map((a, i) => <span key={a} className="galthumb"><img src={blobUrl(a, true)} alt="" loading="lazy" />
            <button type="button" aria-label={t("Remove")} onClick={() => setImgs((l) => l.filter((_, j) => j !== i))}>✕</button></span>)}
          {imgs.length < MAX_GALLERY && <button type="button" className="btn" id="f-gal-add" onClick={() => galRef.current?.click()}>+ {t("Add photos")}</button>}
        </div>
        {galMsg && <span className="small">{galMsg}</span>}
        <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={onGallery} />
      </div>}
      {!stay && (
        <div className="checks">
          <label><input type="checkbox" id="f-must" checked={f.must} onChange={up("must")} /> ★ {t("Wishlist")}</label>
          <label><input type="checkbox" id="f-book" checked={f.book} onChange={up("book")} /> {t("Book ahead")}</label>
          <label><input type="checkbox" id="f-booked" checked={f.booked} onChange={up("booked")} /> {t("Booked")}</label>
          <label><input type="checkbox" id="f-done" checked={f.done} onChange={up("done")} /> {t("Done")}</label>
        </div>
      )}
      <div className="row" style={{ justifyContent: "space-between", marginTop: 6 }}>
        {id && isOwner ? <button type="button" className="btn danger" id="f-del" onClick={() => setConfirmDel(true)}>{t("Delete")}</button> : <span />}
        <button className="btn primary" type="submit" disabled={uploading > 0} title={uploading ? t("Uploading…") : undefined}>{t("Save")}</button>
      </div>
      {confirmDel && id && isOwner && (
        <div id="f-confirm" className="note"><b>{t("Delete “{name}”?", { name: field(start, "name") })}</b> {t("This removes it for everyone. You can bring it back from Activity.")}
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn danger" id="f-del2" onClick={() => { db.deletePlace(id); useApp.setState({ view: "list", sel: null }); toast(t("Deleted")); }}>{t("Delete")}</button>
            <button type="button" className="btn" id="f-keep" onClick={() => setConfirmDel(false)}>{t("Keep")}</button>
          </div>
        </div>
      )}
    </form>
  );
}
