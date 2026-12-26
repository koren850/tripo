// Settings → Languages: those of the trip, and the ready-made ones, which one press adds. Behind them: a language that isn't
// ready-made, and the single texts of each.
import { useEffect, useRef, useState } from "react";
import { isRtl } from "../../../../lib/shared.js";
import { useApp } from "../../data/store";
import { people } from "../../data/sync";
import { ownName, tn, useT } from "../../i18n";
import { READY_MADE, packTexts } from "../../i18n/packs";
import { useBackStep } from "../../lib/nav";
import { own } from "../../lib/own";
import { focusLost } from "../people/focus";
import { Wrong } from "../people/ui";
import { count } from "./numbers";
import { useAskBeforeLeaving } from "./save";
import { SaveBar } from "./SaveBar";

/** The most texts that are shown at once. (The line under them says this number too.) */
const SHOWN = 200;

/** The languages of the trip, and those it can have at once. */
function LanguageList({
  problem,
  busy,
  onAdd,
  onOther,
  onEdit,
}: {
  problem: string | null;
  busy: boolean;
  onAdd: (code: string, name: string) => void;
  onOther: () => void;
  onEdit: (code: string) => void;
}) {
  const t = useT();
  const langs = useApp((s) => s.langs);
  const ready = READY_MADE.filter((code) => !langs.some((l) => l.code === code));
  const last = useRef("");
  // The button that was pressed goes with its row: the keyboard goes on at that language's new one.
  useEffect(() => {
    if (last.current && focusLost()) document.getElementById(`lang-${last.current}`)?.focus({ preventScroll: true });
  }, [langs]);
  return (
    <div className="langs form">
      <p className="small">
        {t(
          "Everyone can use the app in their own language. In one you add here, names and notes can be translated too.",
        )}
      </p>
      <h3>{t("On this trip")}</h3>
      <ul className="langlist" id="langsHere">
        {langs.map(({ code, name }) => (
          <li key={code}>
            <b lang={code}>
              <bdi>{name}</bdi>
            </b>
            {code !== "en" && (
              <button
                type="button"
                className="btn small-btn"
                id={`lang-${code}`}
                aria-label={t("Edit texts: {name}", { name })}
                onClick={() => onEdit(code)}
              >
                {t("Edit texts")}
              </button>
            )}
          </li>
        ))}
      </ul>
      <Wrong text={problem} />
      {ready.length > 0 && (
        <>
          <h3>{t("Ready to add")}</h3>
          <ul className="langlist" id="langsReady">
            {ready.map((code) => (
              <li key={code}>
                <b lang={code}>
                  <bdi>{ownName(code)}</bdi>
                </b>
                <button
                  type="button"
                  className="btn small-btn"
                  data-lang={code}
                  aria-label={t("Add {name}", { name: ownName(code) })}
                  disabled={busy}
                  onClick={() => {
                    last.current = code;
                    onAdd(code, ownName(code));
                  }}
                >
                  {t("Add")}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="linkbtn" id="langOther" onClick={onOther}>
        {t("Other language…")}
      </button>
    </div>
  );
}

/** The form for a language that isn't ready-made. */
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
  onCancel: () => void;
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
        <button type="button" className="btn" onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}

/** The interface in other languages: translate missing texts, fix any, or add a language. Texts of the app's ready-made
 *  translation (ready) aren't missing: they are shown in the empty field, and what is typed there goes before them. */
export function Languages() {
  const t = useT();
  const langs = useApp((s) => s.langs).filter((l) => l.code !== "en");
  const [at, setAt] = useState<"list" | "other" | "texts">("list");
  const [lang, setLang] = useState(""); // whose texts are open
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
  useAskBeforeLeaving(at === "other" ? !!(code || name) : Object.keys(edits).length > 0);
  useEffect(() => {
    setEdits({});
    setErr(null);
    if (!lang || at !== "texts") return;
    let live = true;
    setData(null);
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
  }, [lang, at]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another part of this screen: what was pressed is gone, so the focus goes to the title, as it does between the screens.
  const was = useRef(at);
  useEffect(() => {
    if (was.current !== at) document.getElementById("adminTitle")?.focus({ preventScroll: true });
    was.current = at;
  }, [at]);
  const shown = useRef(lang);
  shown.current = lang;
  /** Another language, or back to the list: what is typed and not saved would be lost, so it asks first (AdminView.tsx). */
  const leave = (go: () => void) => {
    if (at === "other" ? code || name : Object.keys(edits).length) useApp.setState({ leaving: go });
    else go();
  };
  useBackStep(at !== "list", () =>
    leave(() => {
      setCode("");
      setName("");
      setAt("list");
    }),
  );
  const save = async () => {
    const sent = edits;
    const of = lang;
    setBusy(true);
    setErr(null);
    try {
      await people.saveStrings(lang, sent);
      toast(t("Saved"));
      if (shown.current !== of) return;
      setData((d) => d && { ...d, strings: { ...d.strings, ...sent } });
      setEdits((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== sent[k])));
    } catch (e: any) {
      setErr(e.message || t("That didn’t work. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const add = async (newCode: string, newName: string) => {
    if (!newCode || !newName) return false;
    setBusy(true);
    setErr(null);
    try {
      await people.saveStrings(newCode, {}, newName);
      toast(t("Added {name}", { name: newName }));
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (at === "list")
    return (
      <LanguageList
        problem={err}
        busy={busy}
        onAdd={async (newCode, newName) => {
          if (!(await add(newCode, newName))) setErr(t("That didn’t work. Try again."));
        }}
        onOther={() => setAt("other")}
        onEdit={(of) => {
          setLang(of);
          setAt("texts");
        }}
      />
    );
  if (at === "other")
    return (
      <AddLanguage
        code={code}
        name={name}
        setCode={setCode}
        setName={setName}
        problem={err}
        busy={busy}
        onAdd={async () => {
          if (await add(code.trim(), name.trim())) {
            setLang(code.trim());
            setAt("texts"); // there is nothing in it yet
            setCode("");
            setName("");
          } else setErr(t("Use a language code like de or pt-BR, and its name in that language."));
        }}
        onCancel={() => {
          setCode("");
          setName("");
          setAt("list");
        }}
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
        <button type="button" className="btn" onClick={() => leave(() => setAt("list"))}>
          {t("All languages")}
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
