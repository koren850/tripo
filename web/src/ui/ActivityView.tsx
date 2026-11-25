// Activity: every change by anyone (people and Claude), newest first, with what changed; any earlier version of a
// place or the brief can be brought back.
import { useCallback, useEffect, useRef, useState } from "react";
import { personColor } from "../lib/places";
import { TRIP } from "../lib/trip";
import { useApp } from "../data/store";
import { fetchActivity, restoreEntry, markSecuritySeen, type Entry } from "../data/sync";
import { BackBtn } from "./views";
import { Icon } from "./icons";
import { field, locale, useT, t as tt, tk } from "../i18n";

const LABEL: Record<string, string> = { device: tk("device"), role: tk("access"), must: tk("★ wishlist"), done: tk("✓ done"), fav: tk("♥ favourite"), booked: tk("booked"), img: tk("photo"), text: tk("text"), restoredFrom: tk("restored from"),
  name: tk("name"), about: tk("description"), tips: tk("tips"), hours: tk("hours"), notes: tk("notes"), address: tk("address"), cat: tk("category"), tags: tk("keywords"), guests: tk("who stays here"), tr: tk("translations"), lang: tk("language"), max_devices: tk("devices allowed"), links: tk("new links"), devices: tk("devices signed out") };
const fmt = (v: unknown) => {
  if (v === null || v === undefined || v === "") return <i>{tt("empty")}</i>;
  if (v === true) return tt("yes");
  if (v === false) return tt("no");
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 140 ? s.slice(0, 140) + "…" : s;
};
const KIND: [string, string][] = [["", tk("All")], ["access", tk("🔒 Access")], ["places", tk("Places")], ["deleted", tk("Deleted")], ["settings", tk("Settings")]];
const ACCESS: Record<string, string> = { editor: tk("can edit"), viewer: tk("can only view") };
const when = (ms: number) => new Intl.DateTimeFormat(locale(), { timeZone: TRIP.tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
const VERB: Record<string, string> = { create: tk("added"), delete: tk("deleted"), upload: tk("uploaded a photo"), restore: tk("restored"), import: tk("original version of"),
  invite: tk("gave access to"), revoke: tk("removed access for"), "new-link": tk("made a new link for"), signout: tk("signed out"), blocked: tk("blocked a new device for"),
  signin: tk("signed in on a new device"), lockdown: tk("locked everything for"), rename: tk("renamed"), unrevoke: tk("brought back"), role: tk("changed access for"), update: tk("changed") };

export function ActivityHead() {
  const t = useT();
  const doc = useApp((s) => s.actDoc), name = useApp((s) => (s.actDoc === "brief" ? t("Trip brief") : s.actDoc ? field(s.places.get(s.actDoc), "name") : null));
  return <><BackBtn label={doc ? (doc === "brief" ? t("Trip info") : name || t("Back")) : t("Places")} /><h2 style={{ textAlign: "right" }}>{doc ? t("History") : t("Activity")}</h2></>;
}

export default function ActivityBody() {
  const t = useT();
  const doc = useApp((s) => s.actDoc), kind = useApp((s) => s.actKind), owner = useApp((s) => s.role === "owner");
  const [who, setWho] = useState("");
  const [q, setQ] = useState(""), [qq, setQq] = useState(""); // typed, and sent (after a pause)
  useEffect(() => { const tm = setTimeout(() => setQq(q.trim()), 400); return () => clearTimeout(tm); }, [q]);
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const lastSync = useApp((s) => s.lastSync), tick = useApp((s) => s.peopleTick), canEdit = useApp((s) => s.role !== "viewer");
  const [names, setNames] = useState<string[]>([]);
  const toast = useApp.getState().toast;
  const req = useRef(0);

  // First page: replace on filter change, merge new entries on live updates (keeps pages loaded with "Older").
  const load = useCallback(async (before?: number) => {
    const n = ++req.current;
    try {
      const r = await fetchActivity({ limit: 100, who, doc: doc || undefined, before, imports: doc ? 1 : undefined, kind: doc ? undefined : kind || undefined, q: doc ? undefined : qq || undefined });
      if (n !== req.current) return; // a newer request superseded this one
      setErr(null);
      if (before) { setMore(r.length === 100); setRows((old) => [...(old || []), ...r]); }
      else setRows((old) => {
        if (!old) { setMore(r.length === 100); return r; }
        const top = old[0]?.id ?? 0;
        const fresh = r.filter((e) => e.id > top);
        return fresh.length ? [...fresh, ...old] : old;
      });
    } catch { if (n === req.current) setErr(navigator.onLine ? tt("Couldn’t load the activity.") : tt("Activity needs a connection.")); }
  }, [who, doc, kind, qq]);
  useEffect(() => { setRows(null); load(); }, [load]);
  // Live: refresh a moment after changes arrive (debounced, so a burst of changes is one request).
  useEffect(() => { if (!lastSync) return; const tm = setTimeout(() => load(), 700); return () => clearTimeout(tm); }, [lastSync, tick, load]);
  useEffect(() => { fetch("/api/people", { credentials: "same-origin" }).then((r) => r.json()).then((l) => setNames(l.filter((p: any) => !p.revoked_at).map((p: any) => p.name))).catch(() => {}); }, [tick]);

  const restore = async (e: Entry) => {
    setBusy(e.id);
    try { await restoreEntry(e.id); toast(e.action === "delete" ? t("Brought back {name}", { name: e.name }) : t("Restored {name} to that version", { name: e.name })); load(); }
    catch { toast(t("Couldn’t restore")); } finally { setBusy(null); }
  };
  // The owner looking at sign-ins and refused devices: the alert badge is cleared.
  useEffect(() => { if (owner && rows && (kind === "access" || !kind) && !who && !qq) markSecuritySeen(rows[0]?.id); }, [owner, rows, kind, who, qq]);
  /** Everything matching the filters, as a CSV file (owner): up to 5,000 entries. */
  const exportCsv = async () => {
    const all: Entry[] = []; let before: number | undefined;
    try {
      for (let i = 0; i < 10; i++) {
        const r = await fetchActivity({ limit: 500, who, kind: kind || undefined, q: qq || undefined, before });
        all.push(...r); if (r.length < 500) break; before = r[r.length - 1].id;
      }
    } catch { toast(t("That didn’t work. Try again.")); return; }
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["when", "who", "action", "what", "id", "changes"].join(","),
      ...all.map((e) => [new Date(e.at).toISOString(), e.who, e.action, e.name, e.doc_id, JSON.stringify(e.changes)].map(cell).join(","))];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const placeName = (e: Entry) => { const p = useApp.getState().places.get(e.doc_id); return p ? field(p, "name") : e.doc_id === "brief" ? t("Trip brief") : e.name || e.doc_id; };

  return (
    <div className="activity">
      {!doc && (
        <div className="afilters">
          <nav className="seg wide" aria-label={t("Filter by kind")}>
            {KIND.map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => useApp.setState({ actKind: k })}>{t(l)}</button>)}
          </nav>
          <div className="row">
            <input type="search" className="asearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search the history…")} aria-label={t("Search the history…")} />
            {owner && <button className="btn small-btn" onClick={exportCsv}>{t("Export")}</button>}
          </div>
        </div>
      )}
      {!doc && <nav className="seg wide" aria-label={t("Filter by person")}>{["", ...names].map((w) => <button key={w} aria-pressed={who === w} onClick={() => setWho(w)}>{w || t("Everyone")}</button>)}</nav>}
      {err && <div className="status">{err}</div>}
      {rows && !rows.length && <div className="empty">{t("No changes yet.")}</div>}
      {rows?.map((e) => {
        const ch = Object.entries(e.changes || {});
        const verb = t(VERB[e.action] || "changed");
        return (
          <article key={e.id} className="arow">
            <div className="atop">
              <span className="achip" style={{ background: personColor(e.who) || undefined }}>{e.who}</span>
              <span className="awhat">{verb} {e.action !== "upload" && e.action !== "signin" && (e.col === "places" && useApp.getState().places.has(e.doc_id)
                ? <button className="alink" onClick={() => useApp.getState().openDetail(e.doc_id)}>{placeName(e)}</button> : <b>{placeName(e)}</b>)}</span>
              <time>{when(e.at)}</time>
            </div>
            {e.action === "restore" && typeof e.changes.restoredFrom?.[1] === "number" && (
              <p className="small" style={{ margin: "4px 0 0" }}>{t(e.changes.undeleted ? tk("Brought back as it was on {when}") : tk("Back to the version from {when}"), { when: when(e.changes.restoredFrom[1] as number) })}</p>
            )}
            {e.action === "lockdown" && <p className="small" style={{ margin: "4px 0 0" }}>{t("{links} new links · {devices} devices signed out", { links: String(e.changes.links?.[1] ?? 0), devices: String(e.changes.devices?.[1] ?? 0) })}</p>}
            {e.action === "rename" && <p className="small" style={{ margin: "4px 0 0" }}>{String(e.changes.name?.[0])} → {String(e.changes.name?.[1])}</p>}
            {e.col === "people" && (e.changes.device || e.changes.role) && e.action !== "update" && (
              <p className="small" style={{ margin: "4px 0 0" }}>{e.changes.device ? t("Device: {d}", { d: String(e.changes.device[0]) }) : t("Now: {r}", { r: t(ACCESS[String(e.changes.role![1])] || String(e.changes.role![1])) })}</p>
            )}
            {(e.action === "update" || e.action === "restore") && ch.length > 0 && (
              <ul>{ch.filter(([k]) => k !== "restoredFrom" && k !== "undeleted").map(([k, [a, b]]) => <li key={k}><b>{t(LABEL[k] || k)}</b>: {k === "tr" ? t("updated") : <>{fmt(a)} → {fmt(b)}</>}</li>)}</ul>
            )}
            {canEdit && e.restorable && e.action !== "upload" && (
              <button className="btn small-btn" disabled={busy === e.id} onClick={() => restore(e)}>
                <Icon n="undo" size={15} /> {e.action === "delete" ? t("Bring it back") : t("Restore this version")}
              </button>
            )}
          </article>
        );
      })}
      {rows && more && <button className="btn" style={{ width: "100%", marginTop: 8 }} onClick={() => load(rows[rows.length - 1]?.id)}>{t("Older")}</button>}
      {!rows && !err && <div className="status">{t("Loading…")}</div>}
    </div>
  );
}
