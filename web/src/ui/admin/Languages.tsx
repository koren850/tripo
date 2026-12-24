// Settings → Languages.
import { useEffect, useRef, useState } from "react";
import { isRtl } from "../../../../lib/shared.js";
import { useApp } from "../../data/store";
import { people } from "../../data/sync";
import { tn, useT } from "../../i18n";
import { packTexts } from "../../i18n/packs";
import { own } from "../../lib/own";
import { Wrong } from "../people/ui";
import { count } from "./numbers";
import { useAskBeforeLeaving } from "./save";
import { SaveBar } from "./SaveBar";

/** The most texts that are shown at once. (The line under them says this number too.) */
const SHOWN = 200;

/** The form for a language the trip doesn't have yet. onCancel: only when there is another one to go back to. */
function AddLanguage({
  code,
  name,
  setCode,
  setName,
  problem,
  busy,
  onAdd,
  onCancel,
}: {
  code: string;
  name: string;
  setCode: (code: string) => void;
  setName: (name: string) => void;
  problem: string | null;
  busy: boolean;
  onAdd: () => void;
  onCancel?: () => void;
}) {
  const t = useT();
  return (
    <form
      className="form langs"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd();
      }}
    >
      <p className="small">
        {t(
          "Add a language: its code (like de, fr or pt-BR) and its name in that language. Then translate its texts here.",
        )}
      </p>
      <label>
        {t("Code")}
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t("e.g. {example}", { example: "de" })}
          autoCapitalize="off"
          maxLength={10}
        />
      </label>
      <label>
        {t("Name of the language")}
        <input
          value={name}
          dir="auto"
          onChange={(e) => setName(e.target.value)}
          placeholder={t("e.g. {example}", { example: "Deutsch" })}
          maxLength={40}
        />
      </label>

      <Wrong text={problem} />
      <div className="row">
        <button className="btn primary" disabled={busy || !code.trim() || !name.trim()}>
          {t("Add language")}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t("Cancel")}
          </button>
        )}
      </div>
    </form>
  );
}

/** The interface in other languages: translate missing texts, fix any, or add a language. Texts of the app's ready-made
 *  translation (ready) aren't missing: they are shown in the empty field, and what is typed there goes before them. */
export function Languages() {
  const t = useT();
  const langs = useApp((s) => s.langs).filter((l) => l.code !== "en");
  const [lang, setLang] = useState(langs[0]?.code || "");
  const [adding, setAdding] = useState(langs.length === 0);
  const [code, setCode] = useState(""); // of the language to add
  const [name, setName] = useState("");
  const [data, setData] = useState<{ strings: Record<string, string>; keys: string[] } | null>(null);
  const [ready, setReady] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useApp.getState().toast;
  useAskBeforeLeaving(adding ? !!(code || name) : Object.keys(edits).length > 0);
  useEffect(() => {
    if (!lang || adding) return;
    let live = true;
    setData(null);
    setEdits({});
    setErr(null);
    Promise.all([people.strings(lang), packTexts(lang)])
      .then(([d, texts]) => {
        if (live) {
          setReady(texts);
          setData(d);
        }
      })
      .catch(() => {
        if (live) setErr(t("That didn’t work. Try again."));
      });
    return () => {
      live = false;
    };
  }, [lang, adding]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useRef(lang);
  shown.current = lang;
  /** Another language, or a new one: what is typed and not saved would be lost, so it asks first (AdminView.tsx). */
  const leave = (go: () => void) => {
    if (Object.keys(edits).length) useApp.setState({ leaving: go });
    else go();
  };
  const save = async () => {
    const sent = edits;
    const at = lang;
    setBusy(true);
    setErr(null);
    try {
      await people.saveStrings(lang, sent);
      toast(t("Saved"));
      if (shown.current !== at) return;
      setData((d) => d && { ...d, strings: { ...d.strings, ...sent } });
      setEdits((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== sent[k])));
    } catch (e: any) {
      setErr(e.message || t("That didn’t work. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    const newCode = code.trim();
    const newName = name.trim();
    if (!newCode || !newName) return;
    setBusy(true);
    setErr(null);
    try {
      await people.saveStrings(newCode, {}, newName);
      toast(t("Added {name}", { name: newName }));
      setAdding(false);
      setLang(newCode);
      setCode("");
      setName("");
    } catch {
      setErr(t("Use a language code like de or pt-BR, and its name in that language."));
    } finally {
      setBusy(false);
    }
  };
  if (adding)
    return (
      <AddLanguage
        code={code}
        name={name}
        setCode={setCode}
        setName={setName}
        problem={err}
        busy={busy}
        onAdd={add}
        onCancel={langs.length > 0 ? () => setAdding(false) : undefined}
      />
    );
  const edited = Object.keys(edits).length;
  /** A text's translation: the trip's own, or the ready-made one. */
  const textOf = (k: string) => data?.strings[k] || own(ready, k) || "";
  const words = query.trim().toLowerCase();
  const isFound = (k: string) => !words || k.toLowerCase().includes(words) || textOf(k).toLowerCase().includes(words);
  const keys = data ? data.keys.filter((k) => (!onlyMissing || !textOf(k) || k in edits) && isFound(k)) : [];
  const missing = data ? data.keys.filter((k) => !textOf(k)).length : 0;
  return (
    <div className="langs form fill">
      <div className="onerow">
        <select
          value={lang}
          onChange={(e) => {
            const to = e.target.value;
            leave(() => setLang(to));
          }}
          aria-label={t("Language")}
        >
          {langs.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => leave(() => setAdding(true))}>
          {t("Add language")}
        </button>
      </div>
      {!data && !err && <div className="status">{t("Loading…")}</div>}
      {!data && <Wrong text={err} />}
      {data && (
        <>
          <p className="small">
            {missing
              ? tn(missing, "{n} text not translated yet", "{n} texts not translated yet", { n: count(missing) })
              : t("Everything is translated.")}
          </p>
          <p className="small">{t("Keep {placeholders} as they are.")}</p>
          <input
            type="search"
            className="asearch"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search texts…")}
            aria-label={t("Search texts…")}
          />
          <label className="check">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
            {t("Missing only")}
          </label>
          {keys.slice(0, SHOWN).map((k) => (
            <label key={k} className={`srow${textOf(k) ? "" : " miss"}`}>
              <span className="en" lang="en" dir="ltr">
                {k}
              </span>
              <input
                value={k in edits ? edits[k] : data.strings[k] || ""}
                placeholder={own(ready, k)}
                onChange={(e) => setEdits({ ...edits, [k]: e.target.value })}
                lang={lang}
                dir={isRtl(lang) ? "rtl" : "ltr"}
              />
            </label>
          ))}
          {keys.length > SHOWN && (
            <p className="small">{t("Showing 200 of {n}: search to find others.", { n: count(keys.length) })}</p>
          )}
          {edited > 0 && (
            <SaveBar
              id="langSave"
              label={tn(edited, "Save {n} change", "Save {n} changes")}
              problem={err}
              busy={busy}
              onSave={save}
            />
          )}
        </>
      )}
    </div>
  );
}
