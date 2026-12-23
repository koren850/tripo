// Settings → Languages.
import { useEffect, useState } from "react";
import { useApp } from "../../data/store";
import { people } from "../../data/sync";
import { tn, useT } from "../../i18n";
import { useUnsaved } from "./save";

/** The interface in other languages: translate missing texts, fix any, or add a language. */
export function Languages() {
  const t = useT();
  const LANGS = useApp((s) => s.langs).filter((l) => l.code !== "en");
  const [lang, setLang] = useState(LANGS[0]?.code || ""), [adding, setAdding] = useState(LANGS.length === 0);
  const [code, setCode] = useState(""), [name, setName] = useState("");
  const [data, setData] = useState<{ strings: Record<string, string>; keys: string[] } | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({}), [onlyMissing, setOnlyMissing] = useState(true), [q, setQ] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const toast = useApp.getState().toast;
  useUnsaved(adding ? !!(code || name) : Object.keys(edits).length > 0);
  useEffect(() => { if (!lang || adding) return; let live = true; setData(null); setEdits({}); people.strings(lang).then((d) => { if (live) setData(d); }).catch(() => { if (live) setErr(t("That didn’t work. Try again.")); }); return () => { live = false; }; }, [lang, adding]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const sent = edits;
    setBusy(true); setErr(null);
    try { await people.saveStrings(lang, sent); toast(t("Saved")); setData((d) => d && { ...d, strings: { ...d.strings, ...sent } }); setEdits((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== sent[k]))); }
    catch (e: any) { setErr(e.message || t("That didn’t work. Try again.")); } finally { setBusy(false); }
  };
  const add = async () => {
    const c = code.trim(), n = name.trim(); if (!c || !n) return;
    setBusy(true); setErr(null);
    try { await people.saveStrings(c, {}, n); toast(t("Added {name}", { name: n })); setAdding(false); setLang(c); setCode(""); setName(""); }
    catch { setErr(t("Use a language code like de or pt-BR, and its name in that language.")); } finally { setBusy(false); }
  };
  if (adding) return (
    <form className="form langs" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <p className="small">{t("Add a language: its code (like de, fr or pt-BR) and its name in that language. Then translate its texts here.")}</p>
      <div className="row"><label>{t("Code")}<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="de" autoCapitalize="off" maxLength={10} /></label>
        <label>{t("Name")}<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Deutsch" maxLength={40} /></label></div>
      {err && <p className="small warn">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy || !code.trim() || !name.trim()}>{t("Add language")}</button>{LANGS.length > 0 && <button type="button" className="btn" onClick={() => setAdding(false)}>{t("Cancel")}</button>}</div>
    </form>
  );
  const nq = q.trim().toLowerCase();
  const keys = data ? data.keys.filter((k) => (!onlyMissing || !data.strings[k] || k in edits) && (!nq || k.toLowerCase().includes(nq) || (data.strings[k] || "").toLowerCase().includes(nq))) : [];
  const missing = data ? data.keys.filter((k) => !data.strings[k]).length : 0;
  return (
    <div className="langs">
      <div className="row">
        <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t("Language")}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
        <button className="btn small-btn" onClick={() => setAdding(true)}>{t("Add language")}</button>
      </div>
      {!data ? <div className="status">{err || t("Loading…")}</div> : <>
        <p className="small">{missing ? tn(missing, "{n} text not translated yet", "{n} texts not translated yet") : t("Everything is translated.")} {t("Keep {placeholders} as they are.")}</p>
        <div className="row">
          <input type="search" className="asearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search texts…")} aria-label={t("Search texts…")} />
          <label className="small"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> {t("Missing only")}</label>
        </div>
        {keys.slice(0, 200).map((k) => (
          <div key={k} className={`srow${data.strings[k] ? "" : " miss"}`}>
            <span className="en">{k}</span>
            <input value={k in edits ? edits[k] : data.strings[k] || ""} onChange={(e) => setEdits({ ...edits, [k]: e.target.value })} lang={lang} />
          </div>
        ))}
        {keys.length > 200 && <p className="small">{t("Showing 200 of {n}: search to find others.", { n: String(keys.length) })}</p>}
        {err && <p className="small warn">{err}</p>}
        <button className="btn primary" style={{ position: "sticky", bottom: 8, width: "100%", marginTop: 8 }} disabled={busy || !Object.keys(edits).length} onClick={save}>
          {Object.keys(edits).length ? tn(Object.keys(edits).length, "Save {n} change", "Save {n} changes") : t("Save")}</button>
      </>}
    </div>
  );
}
