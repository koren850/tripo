// "Bring in a trip": a new trip from an exported file. Choosing the file and saying what is in it are also used in the
// settings of an empty trip (ui/admin/Files.tsx).
import { useRef, useState } from "react";
import type { Archive } from "../../../../lib/archive.js";
import { importTrip, openArchive } from "../../data/archive";
import { localWithout } from "../../lib/trip";
import { tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { call } from "../people/api";
import { Wrong, useWork, withNames } from "../people/ui";
import { Build, type Plan } from "./Build";
import { inOurWords, megabytes } from "./ExportTrip";
import { Step } from "./Step";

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
      <b>
        <bdi>{settingsOf(file).title || t("A trip")}</bdi>
      </b>
      <span>
        {tn(places, "{n} place", "{n} places")} · {tn(photos, "{n} photo", "{n} photos")} ·{" "}
        {tn(people, "{n} person", "{n} people")} · <bdi>{t("{n} MB", { n: megabytes(file.bytes) })}</bdi>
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
    const a = await run(() => openArchive(f).catch(inOurWords));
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
        className="sr"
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
              {withNames(
                t("You continue as {name}, the owner in the file. The others need a new invitation from you."),
                { name: owner },
              )}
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
