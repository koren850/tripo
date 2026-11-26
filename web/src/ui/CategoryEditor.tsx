// Admin → Categories: shape the map for this kind of trip without code. Start from a template (city, nature, road trip,
// beach & family, ski), then rename, reorder, recolour, change icons (a drawing or any emoji), add or remove categories and
// sub-categories, choose the quick filters and the search ideas. Saved into the trip's settings (trip/config, base
// "none": only these categories), checked by the server like every settings change.
import { useMemo, useState } from "react";
import { useApp } from "../data/store";
import { rawTripConfig, saveTripConfig } from "../data/sync";
import { ICON_KEYS, iconSvg } from "../lib/places";
import { BUILT_IN_QUICK, isEmoji, tripCategories, type Sub } from "../../../lib/shared.js";
import { PRESETS, presetConfig } from "../../../lib/presets.js";
import { tk, useT } from "../i18n";

type Cat = { key: string; name: string; icon: string; color: string; indoor: boolean; about?: string; subs: Sub[]; tr?: unknown };
type Filter = { key: string; emoji: string; label: string; tags?: string[]; subs?: string[]; tr?: Record<string, string> };
type Draft = { cats: Cat[]; filters: Filter[]; quick: string[]; ideas: [string, string][] };

const QUICK_NAMES: Record<string, string> = { veg: tk("🌱 Vegetarian"), indoor: tk("☔ Indoor"), free: tk("🆓 Free"), calm: tk("🤫 Not crowded") };
const CITY_IDEAS: [string, string][] = [["☕", "coffee"], ["🌇", "view"], ["🍺", "beer"], ["🥟", "local food"], ["🌱", "vegetarian"], ["☔", "rainy day"], ["🆓", "free"], ["📸", "photo"]];
/** A key from a name (letters and digits only), unique among `taken`. */
const keyOf = (name: string, taken: Set<string>, pre: string) => {
  let k = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20);
  if (!/^[a-z][a-z0-9_]{1,}$/.test(k)) k = pre;
  let out = k, i = 2;
  while (taken.has(out)) out = `${k.slice(0, 20)}_${i++}`;
  return out;
};
const AUTO = ["#2f5fd0", "#d2512b", "#0f8a77", "#c63c80", "#7a49c2", "#a8740b", "#2a8a3a", "#e03131", "#1c7ed6", "#7b5e3b"];

function fromConfig(raw: Record<string, unknown>): Draft {
  const eff = tripCategories(raw);
  const cats = Object.entries(eff).filter(([k]) => k !== "stay").map(([key, c], i) => ({
    key, name: c.name, icon: c.icon, color: c.color || AUTO[i % AUTO.length], indoor: c.indoor, about: c.about, subs: c.subs.map((s) => [...s] as Sub), tr: c.tr,
  }));
  const quick = Array.isArray(raw.quick) ? (raw.quick as string[]) : raw.base === "none" ? [] : [...BUILT_IN_QUICK];
  const ideas = Array.isArray(raw.ideas) ? (raw.ideas as [string, string][]) : raw.base === "none" ? [] : CITY_IDEAS;
  return { cats, filters: Array.isArray(raw.filters) ? structuredClone(raw.filters as Filter[]) : [], quick, ideas: structuredClone(ideas) };
}

export default function CategoryEditor() {
  const t = useT();
  const places = useApp((s) => s.places), toast = useApp.getState().toast;
  const [d, setD] = useState<Draft>(() => fromConfig(rawTripConfig()));
  const [open, setOpen] = useState<string | null>(null), [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [tpl, setTpl] = useState<string | null>(null);
  const counts = useMemo(() => { const n: Record<string, number> = {}; for (const p of places.values()) { const k = p.cat === "trip" ? "stay" : p.cat; n[k] = (n[k] || 0) + 1; } return n; }, [places]);
  const change = (fn: (x: Draft) => void) => { setD((x) => { const y = structuredClone(x); fn(y); return y; }); setDirty(true); };
  const allSubs = d.cats.flatMap((c) => c.subs.map((s) => [s[0], `${s[1]} · ${c.name}`] as [string, string]));

  const save = async () => {
    setBusy(true); setErr(null);
    const raw = rawTripConfig(), stay = (raw.categories as Record<string, unknown> | undefined)?.stay;
    const categories: Record<string, unknown> = {};
    for (const c of d.cats) categories[c.key] = { name: c.name.trim() || c.key, icon: c.icon, color: c.color, indoor: c.indoor, subs: c.subs.filter((s) => s[1].trim()), ...(c.about ? { about: c.about } : {}), ...(c.tr ? { tr: c.tr } : {}) };
    if (stay) categories.stay = stay;
    try {
      await saveTripConfig({ base: "none", categories, filters: d.filters.filter((f) => f.label.trim() && ((f.tags || []).length || (f.subs || []).length)), quick: d.quick, ideas: d.ideas.filter(([e, w]) => e.trim() && w.trim()) });
      toast(t("Saved")); setDirty(false); setD(fromConfig(rawTripConfig()));
    } catch (e: any) { setErr(e.detail ? t("Not saved: {why}", { why: e.detail }) : t("That didn’t work. Try again.")); }
    finally { setBusy(false); }
  };
  const applyTemplate = async (name: string) => {
    setBusy(true); setErr(null);
    try { await saveTripConfig(presetConfig(name)!); toast(t("Template applied")); setTpl(null); setDirty(false); setD(fromConfig(rawTripConfig())); }
    catch (e: any) { setErr(e.detail || t("That didn’t work. Try again.")); } finally { setBusy(false); }
  };

  const tplCats = (name: string) => Object.keys(name === "city" ? tripCategories({}) : PRESETS[name].categories || {});
  const lost = (name: string) => { const keep = new Set([...tplCats(name), "stay"]); return [...places.values()].filter((p) => !keep.has(p.cat === "trip" ? "stay" : p.cat)).length; };

  return (
    <div className="cated">
      <details className="srcs" open={!!tpl}>
        <summary>{t("Start from a template")}</summary>
        <div className="tpls">
          {Object.entries(PRESETS).map(([k, p]) => (
            <button key={k} className={`tpl${tpl === k ? " on" : ""}`} onClick={() => setTpl(k)}><b>{p.emoji} {t(p.name)}</b><span className="small">{t(p.about)}</span></button>
          ))}
        </div>
        {tpl && <div className="rollbox">
          <p className="small">{t("This replaces the categories, quick filters and search ideas with the template’s. Your places stay.")}{" "}
            {lost(tpl) > 0 && t("{n} places use a category the template doesn’t have: they’ll show under the first category until you change them.", { n: String(lost(tpl)) })}</p>
          <div className="row"><button className="btn small-btn primary" id="tplApply" disabled={busy} onClick={() => applyTemplate(tpl)}>{t("Use this template")}</button><button className="btn small-btn" onClick={() => setTpl(null)}>{t("Cancel")}</button></div>
        </div>}
      </details>

      <h4>{t("Categories")}</h4>
      <p className="small">{t("Tap one to change its name, icon, colour and sub-categories. The order here is the order on the map.")}</p>
      {d.cats.map((c, i) => (
        <div key={c.key} className={`catrow${open === c.key ? " open" : ""}`}>
          <div className="cattop" onClick={() => setOpen(open === c.key ? null : c.key)}>
            <span className="catsw" style={{ background: c.color }} dangerouslySetInnerHTML={{ __html: iconSvg(c.icon) }} />
            <b>{c.name || "…"}</b><span className="small">{t("{n} places", { n: String(counts[c.key] || 0) })}</span>
            <span className="catmv">
              <button aria-label={t("Move up")} disabled={i === 0} onClick={(e) => { e.stopPropagation(); change((x) => { [x.cats[i - 1], x.cats[i]] = [x.cats[i], x.cats[i - 1]]; }); }}>▲</button>
              <button aria-label={t("Move down")} disabled={i === d.cats.length - 1} onClick={(e) => { e.stopPropagation(); change((x) => { [x.cats[i + 1], x.cats[i]] = [x.cats[i], x.cats[i + 1]]; }); }}>▼</button>
            </span>
          </div>
          {open === c.key && (
            <div className="catbody form">
              <label>{t("Name")}<input value={c.name} maxLength={40} onChange={(e) => change((x) => { x.cats[i].name = e.target.value; })} /></label>
              <div className="row">
                <label className="colorlab">{t("Colour")}<input type="color" value={c.color} onChange={(e) => change((x) => { x.cats[i].color = e.target.value; })} /></label>
                <label className="small chk"><input type="checkbox" checked={c.indoor} onChange={(e) => change((x) => { x.cats[i].indoor = e.target.checked; })} /> {t("Mostly indoors (for ☔)")}</label>
              </div>
              <span className="small">{t("Icon")}</span>
              <div className="icongrid">
                {ICON_KEYS.map((ic) => <button key={ic} type="button" aria-label={ic} aria-pressed={c.icon === ic} onClick={() => change((x) => { x.cats[i].icon = ic; })} dangerouslySetInnerHTML={{ __html: iconSvg(ic) }} />)}
                <input className="emojiin" aria-label={t("Or an emoji")} placeholder={t("or 🙂")} maxLength={8} value={isEmoji(c.icon) ? c.icon : ""}
                  onChange={(e) => { const v = e.target.value.trim(); if (isEmoji(v)) change((x) => { x.cats[i].icon = v; }); }} />
              </div>
              <span className="small">{t("Sub-categories")}</span>
              {c.subs.map((s, j) => (
                <div key={s[0]} className="row subrow">
                  <input value={s[1]} maxLength={40} aria-label={t("Name")} onChange={(e) => change((x) => { x.cats[i].subs[j][1] = e.target.value; })} />
                  <select value={s[2] || ""} aria-label={t("Indoors or outdoors")} onChange={(e) => change((x) => { const v = e.target.value; x.cats[i].subs[j] = (v ? [s[0], x.cats[i].subs[j][1], v] : [s[0], x.cats[i].subs[j][1]]) as Sub; })}>
                    <option value="">{t("like the category")}</option><option value="in">{t("indoors")}</option><option value="out">{t("outdoors")}</option>
                  </select>
                  <button className="btn small-btn danger" aria-label={t("Remove")} onClick={() => change((x) => { x.cats[i].subs.splice(j, 1); })}>✕</button>
                </div>
              ))}
              {c.subs.length < 20 && <button className="btn small-btn" onClick={() => change((x) => { const taken = new Set(x.cats.flatMap((y) => y.subs.map((s) => s[0]))); x.cats[i].subs.push([keyOf("", taken, `sub${taken.size + 1}`), ""]); })}>+ {t("Sub-category")}</button>}
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn small-btn danger" disabled={d.cats.length <= 1} onClick={() => change((x) => { x.cats.splice(i, 1); setOpen(null); })}>
                  {counts[c.key] ? t("Remove category ({n} places move to the first one)", { n: String(counts[c.key]) }) : t("Remove category")}</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {d.cats.length < 24 && <button className="btn" id="catAdd" onClick={() => change((x) => {
        const taken = new Set(x.cats.map((c) => c.key).concat("stay", "all", "trip")), key = keyOf("", taken, `cat${x.cats.length + 1}`);
        x.cats.push({ key, name: t("New category"), icon: "star", color: AUTO[x.cats.length % AUTO.length], indoor: false, subs: [] }); setOpen(key);
      })}>+ {t("Add a category")}</button>}

      <h4>{t("Quick filters")}</h4>
      <div className="row wrap">{BUILT_IN_QUICK.map((q) => (
        <label key={q} className="small chk"><input type="checkbox" checked={d.quick.includes(q)} onChange={(e) => change((x) => { x.quick = e.target.checked ? [...x.quick, q] : x.quick.filter((y) => y !== q); })} /> {t(QUICK_NAMES[q])}</label>
      ))}</div>
      <p className="small">{t("Your own filters: a place matches if it has one of the keywords, or one of the sub-categories.")}</p>
      {d.filters.map((f, i) => (
        <div key={f.key} className="filtrow form">
          <div className="row">
            <input className="emojiin" value={f.emoji} maxLength={8} aria-label={t("Emoji")} onChange={(e) => change((x) => { x.filters[i].emoji = e.target.value; })} />
            <input value={f.label} maxLength={30} placeholder={t("Label")} aria-label={t("Label")} onChange={(e) => change((x) => { x.filters[i].label = e.target.value; })} />
            <button className="btn small-btn danger" aria-label={t("Remove")} onClick={() => change((x) => { x.filters.splice(i, 1); })}>✕</button>
          </div>
          <input value={(f.tags || []).join(", ")} placeholder={t("keywords, comma separated")} aria-label={t("Keywords")} onChange={(e) => change((x) => { x.filters[i].tags = e.target.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12); })} />
          <select multiple value={f.subs || []} aria-label={t("Sub-categories")} onChange={(e) => change((x) => { x.filters[i].subs = [...e.target.selectedOptions].map((o) => o.value).slice(0, 12); })}>
            {allSubs.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </div>
      ))}
      {d.filters.length < 12 && <button className="btn small-btn" onClick={() => change((x) => { const taken = new Set(x.filters.map((f) => f.key)); x.filters.push({ key: keyOf("", taken, `f${taken.size + 1}`), emoji: "⭐", label: "", tags: [] }); })}>+ {t("Filter")}</button>}

      <h4>{t("Search ideas")}</h4>
      <p className="small">{t("Shown under an empty search box (only those that find something).")}</p>
      {d.ideas.map(([e, w], i) => (
        <div key={i} className="row subrow">
          <input className="emojiin" value={e} maxLength={8} aria-label={t("Emoji")} onChange={(ev) => change((x) => { x.ideas[i][0] = ev.target.value; })} />
          <input value={w} maxLength={30} aria-label={t("Word")} onChange={(ev) => change((x) => { x.ideas[i][1] = ev.target.value; })} />
          <button className="btn small-btn danger" aria-label={t("Remove")} onClick={() => change((x) => { x.ideas.splice(i, 1); })}>✕</button>
        </div>
      ))}
      {d.ideas.length < 16 && <button className="btn small-btn" onClick={() => change((x) => { x.ideas.push(["🔎", ""]); })}>+ {t("Idea")}</button>}

      {err && <p className="small warn" role="alert">{err}</p>}
      <div className="savebar">
        <button className="btn primary" id="catSave" disabled={!dirty || busy} onClick={save}>{t("Save categories")}</button>
        {dirty && <button className="btn" onClick={() => { setD(fromConfig(rawTripConfig())); setDirty(false); setErr(null); }}>{t("Undo my edits")}</button>}
      </div>
    </div>
  );
}
