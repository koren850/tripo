// A trip as a file: "Export" (also in the trip's settings), "Bring in a trip" on the home screen, and "Copy".
import { useEffect, useRef, useState } from "react";
import type { Archive } from "../../../../lib/archive.js";
import { copyOf, exportTrip, fileName, importTrip, openArchive, saveFile, whyArchive } from "../../data/archive";
import { localWithout } from "../../lib/trip";
import { locale, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { Problem, call, tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";
import type { HomeTrip } from "./api";
import { Bar, Build, type Plan } from "./Build";
import { DateFields, Step } from "./NewTrip";

/** An error of the archive in our words, for useWork. */
export const said = (e: unknown): never => {
  const why = whyArchive(e);
  throw why ? new Problem("said", why) : e;
};
/** A size in megabytes, as a number to show. */
export const mb = (bytes: number) =>
  new Intl.NumberFormat(locale(), { maximumFractionDigits: bytes < 1e7 ? 1 : 0 }).format(Math.max(0.1, bytes / 1e6));

/** The whole trip as one file. For an owner; asks for the passkey. */
export function ExportTrip({ trip }: { trip: { id: string; slug: string | null } }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [photos, setPhotos] = useState<{ done: number; total: number } | null>(null);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);
  const go = async () => {
    setFile(null);
    const blob = await run(() => sure(tripKeys(trip.id), () => exportTrip(trip.id, setPhotos)).catch(said));
    setPhotos(null);
    if (!blob) return;
    const f = { blob, name: fileName(trip.slug, "zip") };
    setFile(f);
    saveFile(f.blob, f.name);
  };
  return (
    <div className="export">
      <p className="small">
        {t(
          "One file with everything: places, photos, notes, trip info, languages, history and people’s names. No invitations or passkeys. Keep it private.",
        )}
      </p>
      {busy && (
        <div role="status">
          <p>{photos?.total ? t("Photos: {done} of {total}", photos) : t("Collecting…")}</p>
          <Bar done={photos?.done || 0} total={photos?.total || 0} label={t("Photos")} />
        </div>
      )}
      {file && (
        <p role="status" className="good">
          <Icon n="check" size={18} /> {t("{file} · {size} MB", { file: file.name, size: mb(file.blob.size) })}
        </p>
      )}
      <Wrong text={problem} />
      <div className="row">
        {file && (
          <button type="button" className="btn primary" onClick={() => saveFile(file.blob, file.name)}>
            {t("Save the file again")}
          </button>
        )}
        <button type="button" className={`btn${file ? "" : " primary"}`} id="exportAll" disabled={busy} onClick={go}>
          {file ? t("Export again") : t("Export the whole trip")}
        </button>
      </div>
    </div>
  );
}

const count = (a: Archive, col: string) => a.docs.filter((d) => d.col === col && !d.deleted).length;
const settingsOf = (a: Archive) =>
  (a.docs.find((d) => d.col === "trip" && d.id === "config")?.data || {}) as {
    title?: string;
    city?: string;
    start?: string;
    end?: string;
    local?: unknown;
  };

/** What a file holds, in one line, and what of it can't come along. */
export function Inside({ file }: { file: Archive }) {
  const t = useT();
  const places = count(file, "places");
  const photos = file.media.filter((m) => !m.id.endsWith("-s")).length;
  const people = file.people.filter((p) => !p.removed && p.role !== "assistant").length;
  return (
    <div className="inside">
      <b>{settingsOf(file).title || t("A trip")}</b>
      <span>
        {[
          tn(places, "{n} place", "{n} places"),
          tn(photos, "{n} photo", "{n} photos"),
          tn(people, "{n} person", "{n} people"),
          t("{n} MB", { n: mb(file.bytes) }),
        ].join(" · ")}
      </span>
      {file.skipped.length > 0 && (
        <details>
          <summary>
            {tn(
              file.skipped.length,
              "{n} thing in the file can’t be brought in",
              "{n} things in the file can’t be brought in",
            )}
          </summary>
          <ul className="small">
            {file.skipped.slice(0, 50).map((s, i) => (
              <li key={i} dir="ltr">
                {s.col}/{s.id}: {s.why}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
/** Choose an exported file; it is opened and checked here, before anything is sent. */
export function ChooseFile({ onFile }: { onFile: (a: Archive | null) => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const read = async (f?: File) => {
    if (!f) return;
    setName(f.name);
    onFile(null);
    const a = await run(() => openArchive(f).catch(said));
    if (a) onFile(a);
    if (input.current) input.current.value = "";
  };
  const label = () => {
    if (busy) return t("Reading {file}…", { file: name });
    return name && !problem ? t("Choose another file") : t("Choose the exported file (.zip)");
  };
  return (
    <>
      <input
        ref={input}
        id="tripfile"
        className="vh"
        tabIndex={-1}
        aria-hidden="true"
        type="file"
        accept=".zip,application/zip"
        onChange={(e) => read(e.target.files?.[0])}
      />
      <button
        type="button"
        className="btn filebtn"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          read(e.dataTransfer.files[0]);
        }}
      >
        <Icon n="copy" size={20} />
        <span>{label()}</span>
      </button>
      <Wrong text={problem} />
    </>
  );
}

/** A new trip from an exported file. */
export function BringIn({ onHome }: { onHome: () => void }) {
  const t = useT();
  const [file, setFile] = useState<Archive | null>(null);
  const [title, setTitle] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  if (plan) return <Build plan={plan} onBack={() => setPlan(null)} onHome={onHome} />;
  const owner = file?.people.find((p) => p.role === "owner" && !p.removed)?.name;
  return (
    <Step
      title={t("Bring in a trip")}
      lead={t("From a file that was exported here or on another site. It becomes a new trip.")}
      onBack={onHome}
    >
      <ChooseFile
        onFile={(a) => {
          setFile(a);
          setTitle(a ? (settingsOf(a).title || "").slice(0, 60) : "");
        }}
      />
      {file && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const { city, start, end } = settingsOf(file);
            setPlan({
              trip: {
                name: title.trim(),
                owner: (owner || t("Owner")).slice(0, 40),
                config: { ...(city ? { city } : {}), ...(start && !(end && end < start) ? { start } : {}) },
              },
              fill: async (id, on) => {
                const r = await importTrip(id, file, on);
                // The file brought its own name along.
                if (title.trim() !== settingsOf(file).title)
                  await call("PATCH", `/t/${id}/api/doc/trip/config`, {
                    title: title.trim(),
                    local: localWithout(settingsOf(file).local, { title: true }),
                  });
                return r;
              },
            });
          }}
        >
          <Inside file={file} />
          {owner && (
            <p>
              {t("You continue as {name}, the owner in the file. The others need a new invitation from you.", {
                name: owner,
              })}
            </p>
          )}
          <label>
            {t("Trip name")}
            <input value={title} maxLength={60} required onChange={(e) => setTitle(e.target.value)} />
          </label>
          <button className="btn primary big" disabled={!title.trim()}>
            {t("Bring it in")}
          </button>
        </form>
      )}
    </Step>
  );
}

/** A new trip that is a copy of another. */
export function CopyTrip({ trip, onHome }: { trip: HomeTrip; onHome: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [places, setPlaces] = useState(true);
  const [days, setDays] = useState({ start: "", end: "" });
  const [plan, setPlan] = useState<Plan | null>(null);
  const [photos, setPhotos] = useState<{ done: number; total: number } | null>(null);
  const [title, setTitle] = useState(() => t("{title} again", { title: (trip.name || "").slice(0, 50) }));
  const wrong = !!days.start && !!days.end && days.end < days.start;
  if (plan) return <Build plan={plan} onBack={() => setPlan(null)} onHome={onHome} />;
  const go = async () => {
    const name = title.trim();
    const copy = await run(() =>
      sure(tripKeys(trip.id), async () =>
        copyOf(await openArchive(await exportTrip(trip.id, setPhotos)), { places, title: name, ...days }),
      ).catch(said),
    );
    setPhotos(null);
    if (copy)
      setPlan({
        copy: { id: trip.id, places, title: name, ...days },
        trip: {
          name,
          owner: trip.person || t("Owner"),
          config: { ...(trip.city ? { city: trip.city } : {}), ...(days.start ? { start: days.start } : {}) },
        },
        fill: (id, on) => importTrip(id, copy, on),
      });
  };
  return (
    <Step
      title={t("Copy “{title}”", { title: trip.name || "" })}
      lead={t("A new trip that starts from this one. People, stays, notes, bookings and the history stay behind.")}
      onBack={onHome}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <fieldset className="choices">
          <legend>{t("What to copy")}</legend>
          <label>
            <input type="radio" name="what" checked={places} onChange={() => setPlaces(true)} />
            <span>
              <b>{t("Settings and places")}</b>
              <small>{t("With their photos. Nothing is marked done or booked.")}</small>
            </span>
          </label>
          <label>
            <input type="radio" name="what" checked={!places} onChange={() => setPlaces(false)} />
            <span>
              <b>{t("Settings only")}</b>
              <small>{t("Map area, categories, filters and languages.")}</small>
            </span>
          </label>
        </fieldset>
        <label>
          {t("Name of the new trip")}
          <input value={title} maxLength={60} required onChange={(e) => setTitle(e.target.value)} />
        </label>
        <DateFields {...days} onChange={setDays} />
        {wrong && <p className="pwrong">{t("The last day is before the first.")}</p>}
        {busy && (
          <div role="status">
            <p>{photos?.total ? t("Photos: {done} of {total}", photos) : t("Collecting…")}</p>
            <Bar done={photos?.done || 0} total={photos?.total || 0} label={t("Photos")} />
          </div>
        )}
        <Wrong text={problem} />
        <button className="btn primary big" disabled={busy || wrong || !title.trim()}>
          {t("Copy the trip")}
        </button>
      </form>
    </Step>
  );
}

/** Deleting for good: export first, then the name typed by hand. onDelete asks for the passkey. */
export function DeleteTrip({
  trip,
  days,
  onDelete,
  onCancel,
}: {
  trip: { id: string; slug: string | null; name: string; mayExport: boolean };
  days: number;
  onDelete: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const plain = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <form
      className="deltrip"
      onSubmit={(e) => {
        e.preventDefault();
        if (plain(typed) === plain(trip.name)) run(onDelete);
      }}
    >
      <p>
        {t(
          "The trip closes on every phone, and their saved copies go too. Changes that were not sent yet wait on those phones in case you bring it back, which you can do for {n} days. After that it is erased.",
          { n: days },
        )}
      </p>
      {trip.mayExport && (
        <details>
          <summary>{t("Export it first")}</summary>
          <ExportTrip trip={trip} />
        </details>
      )}
      <label className="pfield">
        <span>
          {t("Type the trip’s name to delete it:")} <b>{trip.name}</b>
        </span>
        <input
          ref={box}
          id="delname"
          value={typed}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      <Wrong text={problem} />
      <div className="row">
        <button className="btn danger" disabled={busy || plain(typed) !== plain(trip.name)}>
          {t("Delete the trip")}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}
