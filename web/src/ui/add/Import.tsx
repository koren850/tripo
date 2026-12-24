// Importing places from a file (lib/importers.ts reads it on this phone): choose the file, look at what is in it, take what
// fits, and take the whole import back if it was wrong. Nothing is added before the person says so.
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { NO_FILTERS, useApp } from "../../data/store";
import { db, rawTripConfig } from "../../data/sync";
import { ImportError, MAX_PLACES, readPlaces } from "../../lib/importers";
import { CATS, SUBS, catName, hasPos, subName, type Place } from "../../lib/places";
import { inArea } from "../../lib/trip";
import { lang, locale, t as tt, tk, tn, useT } from "../../i18n";
import { showAll } from "./DropPin";
import { firstCategory } from "./formValues";
import { usePage, type Open } from "./page";
import { groupOf, imports, newImport, plan, toSave, type Cat, type Row } from "./plan";

const WRONG: Record<ImportError["code"], string> = {
  unknown: tk("That isn’t a file with places. It has to be GeoJSON, KML, KMZ, GPX or CSV."),
  broken: tk("That file is damaged or cut off. Export it again."),
  columns: tk("The first row has to name the columns: name, latitude and longitude, or name and address."),
  linked: tk("That file only points to a map online. Export it again without the option that keeps it up to date."),
  empty: tk("There are no places in that file."),
  too_large: tk("That file is too large (10 MB at most)."),
};
/** "1 place", "12 places" */
const places = (n: number) => tn(n, "{n} place", "{n} places");
/** "Azul, Verde and 12 more" */
function some(names: string[]) {
  const first = names.slice(0, 2).join(", ");
  const rest = names.length - 2;
  return rest > 0 ? tn(rest, "{names} and {n} more", "{names} and {n} more", { names: first }) : first;
}

/** Which of the three screens is shown: choosing a file, looking at what is in it, or what was added. */
function stepOf(isDone: boolean, isOpen: boolean) {
  if (isDone) return "done";
  return isOpen ? "look" : "choose";
}

/** "Import places from a file", from choosing it to saving. */
export default function Import() {
  const t = useT();
  const open = usePage((s) => s.open);
  const cats = usePage((s) => s.cats);
  const here = useRef(true); // this page is still open
  const setOpen = (open: Open | null) => usePage.setState({ open });
  const setCats = (cats: Record<string, Cat>) => usePage.setState({ cats });
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const [over, setOver] = useState(false); // a file is dragged over the box
  const [done, setDone] = useState<{ batch: string; n: number } | null>(null);
  const owner = useApp((s) => s.role === "owner");
  const input = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const step = stepOf(!!done, !!open);
  const seen = useRef(step);
  // Another step is another screen: start at its top, also for a screen reader.
  useEffect(() => {
    if (seen.current === step) return;
    seen.current = step;
    document.getElementById("scroll")?.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
  }, [step]);

  const read = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setWrong("");
    try {
      const got = readPlaces(new Uint8Array(await file.arrayBuffer()));
      const { cat, places } = useApp.getState();
      if (!here.current) return; // left meanwhile
      if (!got.places.length) throw new ImportError("empty");
      const planned = plan(got.places, places, firstCategory("", cat));
      setCats(planned.cats);
      setOpen({ ...got, file: file.name, rows: planned.rows, count: planned.count });
    } catch (e) {
      setWrong(t(e instanceof ImportError ? WRONG[e.code] : WRONG.broken));
    }
    setBusy(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    read(e.dataTransfer.files[0]);
  };
  const add = () => {
    if (!open) return;
    const batch = newImport();
    const list = toSave(
      open.rows.filter((r) => r.on),
      cats,
      { batch, note: tt("Imported from a file, not verified yet."), lang: lang(), config: rawTripConfig() },
    );
    if (!list.length || !db.createPlaces(list)) return;
    setOpen(null);
    setDone({ batch, n: list.length });
  };

  return (
    <div className="form import" ref={top} tabIndex={-1}>
      {step === "choose" && (
        <>
          <p>
            {t(
              "Bring in places from another map or a list. You see them first, and nothing is added before you say so.",
            )}
          </p>
          <div
            className={`dropzone${over ? " over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <button
              type="button"
              className="btn primary"
              id="i-choose"
              aria-busy={busy}
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              {busy ? t("Reading…") : t("Choose a file")}
            </button>
            <span className="small">{t("GeoJSON, KML, KMZ, GPX or CSV")}</span>
            {/* No "accept": phones grey out the file types they don't know, and these are such types. */}
            <input
              ref={input}
              id="i-file"
              type="file"
              hidden
              aria-label={t("Choose a file")}
              onChange={(e) => {
                const [file] = e.target.files || [];
                e.target.value = "";
                read(file);
              }}
            />
          </div>
          {wrong && (
            <p className="say wrong" id="i-wrong" role="alert">
              {wrong}
            </p>
          )}
          <details className="more">
            <summary>{t("Where do I get such a file?")}</summary>
            <ul className="small tips">
              <li>{t("Google My Maps: the map’s menu, “Export to KML/KMZ”.")}</li>
              <li>{t("Hiking apps and GPS devices: export as GPX. Waypoints come in, tracks don’t.")}</li>
              <li>
                {t(
                  "A spreadsheet: save it as CSV. The first row names the columns: name, latitude, longitude, address, category, notes.",
                )}
              </li>
            </ul>
          </details>
          <Earlier owner={owner} />
        </>
      )}
      {open && (
        <Look
          open={open}
          cats={cats}
          owner={owner}
          setCats={setCats}
          setRows={(rows) => setOpen({ ...open, rows })}
          onAdd={add}
          onOther={() => setOpen(null)}
        />
      )}
      {done && <Done {...done} owner={owner} onMore={() => setDone(null)} />}
    </div>
  );
}

/** What is in the file, before it is added. */
function Look({
  open,
  cats,
  owner,
  setCats,
  setRows,
  onAdd,
  onOther,
}: {
  open: Open;
  cats: Record<string, Cat>;
  owner: boolean;
  setCats: (c: Record<string, Cat>) => void;
  setRows: (r: Row[]) => void;
  onAdd: () => void;
  onOther: () => void;
}) {
  const t = useT();
  const { rows, count } = open;
  const ticked = rows.filter((r) => r.on).length;
  const twins = rows.filter((r) => r.twin).length;
  const again = rows.filter((r) => r.again).length;
  const withoutPin = rows.filter((r) => !hasPos(r.p as Place)).length;
  const groups = Object.keys(cats).filter(Boolean);
  const rest = rows.filter((r) => !groupOf(r.p, cats)).length;
  const tick = (which: (r: Row) => boolean) => setRows(rows.map((r) => ({ ...r, on: which(r) })));
  return (
    <>
      <div className="fileline">
        <b>{open.file}</b>
        <button type="button" className="btn" id="i-other" onClick={onOther}>
          {t("Another file")}
        </button>
      </div>
      <ul className="sums" id="i-sums">
        <li>{t("{places} in the file", { places: places(rows.length) })}</li>
        {twins > 0 && (
          <li>
            {tn(
              twins,
              "{n} is already on the map, so it isn’t ticked",
              "{n} are already on the map, so they aren’t ticked",
            )}
          </li>
        )}
        {again > 0 && (
          <li>
            {tn(
              again,
              "{n} is in the file twice, so the second isn’t ticked",
              "{n} are in the file twice, so the second ones aren’t ticked",
            )}
          </li>
        )}
        {withoutPin > 0 && (
          <li>
            {tn(
              withoutPin,
              "{n} has no position: it comes into the list without a pin",
              "{n} have no position: they come into the list without a pin",
            )}
          </li>
        )}
        {open.lines > 0 && (
          <li>
            {tn(
              open.lines,
              "{n} line or area is left out: only points can come in",
              "{n} lines and areas are left out: only points can come in",
            )}
          </li>
        )}
        {open.more > 0 && (
          <li>{t("Only the first {n} are shown. Split the file to bring in the rest.", { n: MAX_PLACES })}</li>
        )}
      </ul>
      <fieldset className="groups">
        <legend>{t("Category")}</legend>
        {groups.map((group) => (
          <Group
            key={group}
            label={group}
            n={count.get(group) || 0}
            value={cats[group]}
            onChange={(c) => setCats({ ...cats, [group]: c })}
          />
        ))}
        {rest > 0 && (
          <Group
            label={groups.length ? t("The others") : t("All of them")}
            n={rest}
            value={cats[""]}
            onChange={(c) => setCats({ ...cats, "": c })}
          />
        )}
      </fieldset>
      <div className="listhead">
        <h3>{t("Places")}</h3>
        <button type="button" className="btn" id="i-all" onClick={() => tick((r) => !r.twin && !r.again)}>
          {t("All new ones")}
        </button>
        <button type="button" className="btn" id="i-none" onClick={() => tick(() => false)}>
          {t("None")}
        </button>
      </div>
      <ul className="incoming" id="i-rows">
        {rows.map((r) => (
          <Line key={r.n} r={r} onChange={(yes) => setRows(rows.map((x) => (x.n === r.n ? { ...x, on: yes } : x)))} />
        ))}
      </ul>
      {!owner && (
        <p className="note" id="i-owner">
          {t("Only the trip’s owner can take an import back, so check the list first.")}
        </p>
      )}
      <div className="formbar">
        <span className="small" role="status">
          {ticked ? "" : t("Nothing is ticked.")}
        </span>
        <button type="button" className="btn primary" id="i-add" disabled={!ticked} onClick={onAdd}>
          {tn(ticked, "Add {n} place", "Add {n} places")}
        </button>
      </div>
    </>
  );
}

/** One place of the file, with a tick and what is odd about it. */
function Line({ r: { p, twin, again, beside, on }, onChange }: { r: Row; onChange: (on: boolean) => void }) {
  const t = useT();
  const at = hasPos(p as Place);
  return (
    <li>
      <label>
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span className="what">
          <b>{p.name}</b>
          {(p.address || p.about || p.notes) && <span className="sub">{p.address || p.about || p.notes}</span>}
          <span className="marks">
            {twin && (
              <span className="badge b-check">
                {twin.name === p.name
                  ? t("Already on the map")
                  : t("Already on the map as “{name}”", { name: twin.name })}
              </span>
            )}
            {again && <span className="badge b-check">{t("Twice in this file")}</span>}
            {beside && !again && <span className="badge b-check">{t("Same spot as “{name}”", { name: beside })}</span>}
            {!at && <span className="badge b-check">{t("No pin")}</span>}
            {at && !inArea(p.lat!, p.lng!) && <span className="badge b-check">{t("Outside the trip’s map")}</span>}
          </span>
        </span>
      </label>
    </li>
  );
}

/** A folder or type of the file, and the category its places get. */
function Group({ label, n, value, onChange }: { label: string; n: number; value: Cat; onChange: (c: Cat) => void }) {
  return (
    <label className="group">
      <span>
        <b>{label}</b> <span className="small">{places(n)}</span>
      </span>
      <select
        value={`${value.cat}/${value.sub}`}
        onChange={(e) => {
          const [cat, sub] = e.target.value.split("/");
          onChange({ cat, sub });
        }}
      >
        {Object.keys(CATS).map((cat) => [
          <option key={cat} value={`${cat}/`}>
            {catName(cat)}
          </option>,
          ...(SUBS[cat] || []).map(([sub]) => (
            <option key={sub} value={`${cat}/${sub}`}>
              {subName(cat, sub)} ({catName(cat)})
            </option>
          )),
        ])}
      </select>
    </label>
  );
}

/** Added: look at them, or take them all back. */
function Done({ batch, n, owner, onMore }: { batch: string; n: number; owner: boolean; onMore: () => void }) {
  const t = useT();
  const all = useApp((s) => s.places);
  const left = useMemo(() => imports(all).find((b) => b.batch === batch)?.ids || [], [all, batch]);
  const [undone, setUndone] = useState(false);
  return (
    <>
      <h3 id="i-done" role="status">
        {undone ? t("The import is taken back.") : tn(n, "{n} place added", "{n} places added")}
      </h3>
      {!undone && (
        <p>
          {navigator.onLine
            ? t("Everyone on the trip sees them now or in a moment.")
            : t("They are on this phone. Everyone else gets them when you’re back online.")}
        </p>
      )}
      <div className="row">
        {!undone && (
          <button
            type="button"
            className="btn primary"
            id="i-show"
            onClick={() => {
              useApp.setState({ view: "list", sel: null, cat: "all", sub: "", q: "", filters: NO_FILTERS, snap: 1 });
              showAll(left.map((id) => all.get(id)!).filter(hasPos));
            }}
          >
            {t("Show them on the map")}
          </button>
        )}
        {!undone && owner && (
          <button
            type="button"
            className="btn danger"
            id="i-undo"
            disabled={!left.length}
            onClick={() => {
              if (db.deletePlaces(left)) setUndone(true);
            }}
          >
            {t("Undo the import")}
          </button>
        )}
        <button type="button" className="btn" id="i-more" onClick={onMore}>
          {t("Import another file")}
        </button>
      </div>
    </>
  );
}

/** Imports whose places are still here. The owner can take each back, whoever made it and on whichever phone. */
function Earlier({ owner }: { owner: boolean }) {
  const t = useT();
  const all = useApp((s) => s.places);
  const list = useMemo(() => imports(all), [all]);
  const [sure, setSure] = useState(""); // the import that "Undo" was pressed for
  if (!list.length) return null;
  /** When it was made. Unknown for places that have lost their order. */
  const when = (at: number) =>
    Number.isFinite(at)
      ? new Intl.DateTimeFormat(locale(), {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }).format(at)
      : "";
  return (
    <section className="earlier" aria-label={t("Earlier imports")}>
      <h3>{t("Earlier imports")}</h3>
      <ul>
        {list.map((b) => (
          <li key={b.batch}>
            <span className="what">
              <b>
                {b.ids.length < b.of
                  ? t("{n} of {places}", { n: b.ids.length, places: places(b.of) })
                  : places(b.ids.length)}
              </b>{" "}
              <span className="small">{when(b.at)}</span>
              <span className="sub">{some(b.names)}</span>
            </span>
            {owner && sure !== b.batch && (
              <button type="button" className="btn danger" onClick={() => setSure(b.batch)}>
                {t("Undo")}
              </button>
            )}
            {sure === b.batch && (
              <div className="note" role="alert">
                {tn(
                  b.ids.length,
                  "Remove this place for everyone, with what was written on it since?",
                  "Remove these {n} places for everyone, with what was written on them since?",
                )}
                {b.ids.length < b.of && (
                  <p className="small" id="i-partly">
                    {t(
                      "Not all of its places are here. If another phone is still sending some, they come after this, and you can undo again.",
                    )}
                  </p>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="btn danger"
                    id="i-undo2"
                    onClick={() => {
                      if (db.deletePlaces(b.ids)) useApp.getState().toast(t("The import is taken back."));
                      setSure("");
                    }}
                  >
                    {t("Remove them")}
                  </button>
                  <button type="button" className="btn" autoFocus onClick={() => setSure("")}>
                    {t("Keep")}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!owner && <p className="small">{t("Only the trip’s owner can take an import back.")}</p>}
    </section>
  );
}
