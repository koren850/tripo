// The import as a whole: which of its three screens is open (choosing a file, Review.tsx, Added.tsx), reading the file, and
// adding what is ticked.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../../../data/store";
import { db, rawTripConfig } from "../../../data/sync";
import { t as tt, textLang, tk, useT } from "../../../i18n";
import { ImportError, readPlaces } from "../../../lib/importers";
import { categoryForFile } from "../formValues";
import { usePage, type Open } from "../page";
import { FieldWrong } from "../parts";
import { newImport, plan, toSave, type Cat } from "../plan";
import { Added } from "./Added";
import { EarlierImports } from "./EarlierImports";
import { Review } from "./Review";

const WRONG: Record<ImportError["code"], string> = {
  unknown: tk("That isn’t a file with places. It has to be GeoJSON, KML, KMZ, GPX or CSV."),
  broken: tk("That file is damaged or cut off. Export it again."),
  columns: tk("The first row has to name the columns: name, latitude and longitude, or name and address."),
  linked: tk("That file only points to a map online. Export it again without the option that keeps it up to date."),
  empty: tk("There are no places in that file."),
  too_large: tk("That file is too large (10 MB at most)."),
};

/** Which of the three screens is shown: choosing a file, looking at what is in it, or what was added. */
function stepOf(isDone: boolean, isOpen: boolean) {
  if (isDone) return "done";
  return isOpen ? "look" : "choose";
}

/** The first screen: a box to drop a file on, with a button to choose one. wrong: why the last one couldn't be used. */
function ChooseFile({
  busy,
  wrong,
  onFile,
  children,
}: {
  busy: boolean;
  wrong: string;
  onFile: (file?: File) => void;
  children: ReactNode;
}) {
  const t = useT();
  const [over, setOver] = useState(false); // a file is dragged over the box
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <p>
        {t("Bring in places from another map or a list. You see them first, and nothing is added before you say so.")}
      </p>
      <div
        className={`dropzone${over ? " over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          onFile(e.dataTransfer.files[0]);
        }}
      >
        <button
          type="button"
          className="btn primary"
          id="i-choose"
          aria-busy={busy} // (not disabled: that would take the focus away)
          onClick={() => {
            if (!busy) input.current?.click();
          }}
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
            onFile(file);
          }}
        />
      </div>
      {wrong && <FieldWrong id="i-wrong" text={wrong} />}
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
      {children}
    </>
  );
}

/** "Import places from a file", from choosing it to saving. */
export default function ImportPlaces() {
  const t = useT();
  const open = usePage((s) => s.open);
  const cats = usePage((s) => s.cats);
  const setOpen = (open: Open | null) => usePage.setState({ open });
  const setCats = (cats: Record<string, Cat>) => usePage.setState({ cats });
  const here = useRef(true); // this page is still open
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const [done, setDone] = useState<{ batch: string; n: number } | null>(null);
  const owner = useApp((s) => s.role === "owner");
  const top = useRef<HTMLDivElement>(null);
  const focusTop = () => top.current?.focus({ preventScroll: true });
  const step = stepOf(!!done, !!open);
  const seen = useRef(step);
  // Another step is another screen: start at its top, also for a screen reader.
  useEffect(() => {
    if (seen.current === step) return;
    seen.current = step;
    document.getElementById("scroll")?.scrollTo(0, 0);
    focusTop();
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
      const planned = plan(got.places, places, categoryForFile(cat));
      setCats(planned.cats);
      setOpen({ ...got, file: file.name, rows: planned.rows, count: planned.count });
    } catch (e) {
      setWrong(t(e instanceof ImportError ? WRONG[e.code] : WRONG.broken));
    }
    setBusy(false);
  };
  const add = () => {
    if (!open) return;
    const batch = newImport();
    const list = toSave(
      open.rows.filter((r) => r.on),
      cats,
      {
        batch,
        note: tt("Imported from a file, not verified yet."),
        lang: textLang(),
        config: rawTripConfig(),
        by: useApp.getState().meId,
      },
    );
    if (!list.length || !db.createPlaces(list)) return;
    setOpen(null);
    setDone({ batch, n: list.length });
  };

  return (
    <div className="form fill import" ref={top} tabIndex={-1}>
      {step === "choose" && (
        <ChooseFile busy={busy} wrong={wrong} onFile={read}>
          <EarlierImports owner={owner} onRemoved={focusTop} />
        </ChooseFile>
      )}
      {open && (
        <Review
          open={open}
          cats={cats}
          owner={owner}
          setCats={setCats}
          setRows={(rows) => setOpen({ ...open, rows })}
          onAdd={add}
          onOther={() => setOpen(null)}
        />
      )}
      {done && <Added {...done} owner={owner} onMore={() => setDone(null)} />}
    </div>
  );
}
