// People (owner): who can open the map, their role, language and stay, their signed-in devices, and their personal
// links (shown once). Other people see the list of names only.
import { TRIP } from "../lib/trip";
import { useCallback, useEffect, useState } from "react";
import { tripTitle } from "../lib/trip";
import { useApp } from "../data/store";
import { db, people, type Person } from "../data/sync";
import { ASSISTANT_COLOR, isStay, listChanges, stayLabel, personColor } from "../lib/places";
import { useMyId, useRoster } from "../lib/roster";
import { locale, t as tt, tk, tn, useT } from "../i18n";
import { BackBtn } from "./views";

export const PeopleHead = () => { const t = useT(); return <><BackBtn label={t("Trip info")} /><h2 style={{ textAlign: "right" }}>{t("People")}</h2></>; };

export const ago = (ms?: number | null) => {
  if (!ms) return tt("never");
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 2 ? tt("just now") : m < 60 ? tn(m, "{n} min ago", "{n} min ago") : m < 1440 ? tn(Math.round(m / 60), "{n} h ago", "{n} h ago")
    : new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", timeZone: TRIP.tz }).format(new Date(ms));
};
const ROLE: Record<string, string> = { owner: tk("Admin"), editor: tk("Can edit"), member: tk("Can mark places done and write notes"), viewer: tk("Can only view"), assistant: tk("Assistant"), claude: tk("Claude connector") };
const isBot = (p: Person) => p.role === "assistant" || p.role === "claude";

/** A link shown once, with copy and share (WhatsApp etc.). */
function LinkBox({ who, link, onDone }: { who: string; link: string; onDone: () => void }) {
  const t = useT();
  const toast = useApp.getState().toast;
  const isClaude = link.includes("/mcp/");
  const text = isClaude ? link : `${t("Our trip map 🗺️ {title}. Open this once on your phone (it signs you in), then add it to your home screen:", { title: tripTitle() })}\n${link}`;
  return (
    <div className="linkbox" role="region" aria-label={t("Link for {name}", { name: who })}>
      <b>{isClaude ? t("New connector address") : t("{name}’s personal link", { name: who })}</b>
      <p className="small">{isClaude ? t("Paste it into claude.ai → Settings → Connectors (edit this trip’s connector). The old address no longer works.")
        : t("Send it privately. Anyone who opens it gets in as {name}. It’s shown only now; you can always make a new one.", { name: who })}</p>
      <code>{link}</code>
      <div className="row">
        <button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(isClaude ? link : text); toast(t("Copied")); } catch { toast(t("Couldn’t copy")); } }}>{t("Copy")}</button>
        {!isClaude && "share" in navigator && <button className="btn" onClick={() => navigator.share({ text }).catch(() => {})}>{t("Share…")}</button>}
        <button className="btn" onClick={onDone}>{t("Done")}</button>
      </div>
    </div>
  );
}

/** Put a person (by id) in one stay, and take them out of the others. */
function moveTo(person: string, to: string) {
  for (const [id, p] of useApp.getState().places) {
    if (!isStay(p)) continue;
    const was = Array.isArray(p.guests) ? p.guests : [], now = was.filter((x) => x !== person);
    const change = listChanges({ guests: [was, id === to ? [...now, person] : now] });
    if (Object.keys(change).length) db.patchPlace(id, change);
  }
}
/** Which stay a person sleeps at (stored on the stay as `guests`, so it syncs and is in the history). */
function StayPicker({ person, stays, current }: { person: string; stays: [string, string][]; current: string }) {
  const t = useT();
  return (
    <label className="pstay">{t("Stays at")}
      <select value={current} onChange={(e) => moveTo(person, e.target.value)}>
        <option value="">{t("Not set")}</option>
        {stays.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
  );
}

export default function PeopleBody() {
  const LANGS = useApp((s) => s.langs);
  const t = useT();
  const role = useApp((s) => s.role), me = useMyId(), mine = useApp((s) => s.mySession), tick = useApp((s) => s.peopleTick), online = useApp((s) => s.onlineDevices);
  const places = useApp((s) => s.places), cur = useApp((s) => s.lang);
  const owner = role === "owner";
  useRoster(); // the stays are called by their guests
  const [list, setList] = useState<Person[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<{ who: string; link: string } | null>(null);
  const [name, setName] = useState(""), [newRole, setNewRole] = useState("viewer"), [newLang, setNewLang] = useState<string>(cur), [newStay, setNewStay] = useState(""), [newMax, setNewMax] = useState(2);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [roll, setRoll] = useState<string | null>(null), [rollOut, setRollOut] = useState(false); // "new link" asks first
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [lock, setLock] = useState<null | { mine: boolean; claude: boolean }>(null);
  const [newLinks, setNewLinks] = useState<{ name: string; link: string }[] | null>(null);
  const toast = useApp.getState().toast;
  const stays = [...places].filter(([, p]) => isStay(p)).map(([id, p]) => [id, stayLabel(p, null)] as [string, string]);
  const stayOf = (person: string) => stays.find(([id]) => places.get(id)?.guests?.includes(person))?.[0] || "";

  const load = useCallback(() => people.list().then((l) => { setList(l); setErr(null); }).catch(() => setErr(navigator.onLine ? tt("Couldn’t load people.") : tt("People needs a connection."))), []);
  useEffect(() => { load(); }, [load, tick]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try { const r: any = await fn(); if (r?.link) setLink({ who: done, link: r.link }); else toast(done); setConfirm(null); load(); }
    catch (e: any) { toast(e.code === "name_taken" ? t("Someone already has that name.") : e.code === "bad_name" ? t("Use letters, numbers and spaces (max 40).")
      : e.code === "last_owner" ? t("There must always be at least one admin.") : e.code === "first_owner" ? t("Only the trip’s creator can change their own access.") : t("That didn’t work. Try again.")); }
  };

  if (err) return <div className="status">{err}</div>;
  if (!list) return <div className="status">{t("Loading…")}</div>;
  const active = list.filter((p) => !p.revoked_at);

  return (
    <div className="people">
      <p className="small">{owner ? t("Only you can add people, make or cancel links, and sign devices out.") : t("{name} manages who can open this map.", { name: list.find((x) => x.role === "owner")?.name || "?" })}</p>
      {link && <LinkBox who={link.who} link={link.link} onDone={() => setLink(null)} />}
      {owner && !link && (
        <form className="form addperson" onSubmit={(e) => {
          e.preventDefault(); const n = name.trim(); if (!n) return;
          act(async () => { const r = await people.add(n, newRole, newLang, newMax); if (newStay) moveTo(r.person.id, newStay); return r; }, n);
          setName(""); setNewStay(""); setNewMax(2);
        }}>
          <label>{t("Add someone")}<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={t("Name, e.g. Mom")} /></label>
          <div className="row">
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)} aria-label={t("What they can do")}><option value="viewer">{t("Can only view")}</option><option value="member">{t("Can mark places done and write notes")}</option><option value="editor">{t("Can edit")}</option></select>
            <select value={newLang} onChange={(e) => setNewLang(e.target.value)} aria-label={t("Language")}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
            <select value={newMax} onChange={(e) => setNewMax(Number(e.target.value))} aria-label={t("Devices allowed")}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{tn(n, "{n} device", "{n} devices")}</option>)}</select>
            {stays.length > 0 && <select value={newStay} onChange={(e) => setNewStay(e.target.value)} aria-label={t("Stays at")}><option value="">{t("Stays at…")}</option>{stays.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>}
          </div>
          <button className="btn primary" disabled={!name.trim()}>{t("Make their link")}</button>
        </form>
      )}
      {active.map((p) => {
        const devs = p.devices || [], on = devs.filter((d) => online.includes(d.id)).length;
        return (
          <article key={p.id} className="prow">
            <div className="ptop">
              <span className="achip" style={{ background: isBot(p) ? ASSISTANT_COLOR : personColor(p.id) }}>{p.name}</span>
              <span className="small">{t(ROLE[p.role] || p.role)}{p.id === me ? " · " + t("you") : ""}{p.lang && !isBot(p) ? " · " + (LANGS.find((l) => l.code === p.lang)?.name || p.lang) : ""}</span>
              {owner && !isBot(p) && <span className={`pon${on ? " on" : ""}${devs.length > (p.max_devices ?? 2) ? " over" : ""}`}>{on ? `● ${tn(on, "{n} online", "{n} online")} · ` : ""}{t("{n} of {max} devices", { n: String(devs.length), max: String(p.max_devices ?? 2) })}</span>}
            </div>
            {owner && !isBot(p) && stays.length > 0 && <StayPicker person={p.id} stays={stays} current={stayOf(p.id)} />}
            {owner && devs.length > 0 && (
              <ul className="devs">
                {devs.map((d) => (
                  <li key={d.id}>
                    <span className={`dot${online.includes(d.id) ? " on" : ""}`} aria-label={online.includes(d.id) ? t("online") : t("offline")} />
                    <span className="dname">{d.device || t("Device")}{d.place ? ` · ${d.place}` : ""}<br /><span className="small">{t("signed in {when} · active {active}", { when: ago(d.created_at), active: online.includes(d.id) ? t("now") : ago(d.last_seen) })}</span></span>
                    {d.id !== mine ? <button className="btn small-btn" onClick={() => act(() => people.signOutDevice(p.id, d.id), t("Signed out {device}", { device: d.device || t("Device") }))}>{t("Sign out")}</button> : <span className="small">{t("this device")}</span>}
                  </li>
                ))}
              </ul>
            )}
            {owner && (
              <div className="row pact">
                <button className="btn small-btn" aria-expanded={roll === p.id} onClick={() => isBot(p) ? act(() => people.newLink(p.id), p.name) : (setRoll(roll === p.id ? null : p.id), setRollOut(false))}>{t("New link")}</button>
                {!isBot(p) && p.id !== me && (
                  <select className="btn small-btn" value={p.lang || "en"} aria-label={t("Language")} onChange={(e) => act(() => people.setLang(p.id, e.target.value), t("Saved"))}>
                    {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                  </select>
                )}
                {!isBot(p) && (
                  <select className="btn small-btn" value={p.max_devices ?? 2} aria-label={t("Devices allowed")} onChange={(e) => act(() => people.setMaxDevices(p.id, Number(e.target.value)), t("Saved"))}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{t("max {n}", { n: String(n) })}</option>)}
                  </select>
                )}
                {!isBot(p) && devs.length > 0 && p.id !== me && <button className="btn small-btn" onClick={() => act(() => people.signOutAll(p.id), t("Signed out all of {name}’s devices", { name: p.name }))}>{t("Sign out all")}</button>}
                {!isBot(p) && (
                  <select className="btn small-btn" value={p.role} aria-label={t("What they can do")} onChange={(e) => act(() => people.setRole(p.id, e.target.value), t("Saved"))}>
                    <option value="viewer">{t("Can only view")}</option><option value="member">{t("Can mark places done and write notes")}</option><option value="editor">{t("Can edit")}</option><option value="owner">{t("Admin")}</option>
                  </select>
                )}
                {!isBot(p) && <button className="btn small-btn" onClick={() => setRenaming({ id: p.id, name: p.name })}>{t("Rename")}</button>}
                {p.role !== "owner" && (confirm === p.id
                  ? <><button className="btn small-btn danger" onClick={() => act(() => people.revoke(p.id), t("{name} removed", { name: p.name }))}>{t("Remove {name}?", { name: p.name })}</button><button className="btn small-btn" onClick={() => setConfirm(null)}>{t("Keep")}</button></>
                  : <button className="btn small-btn danger" onClick={() => setConfirm(p.id)}>{t("Remove")}</button>)}
              </div>
            )}
            {owner && renaming?.id === p.id && (
              <form className="rollbox" onSubmit={(e) => { e.preventDefault(); const n = renaming.name.trim(); setRenaming(null); if (n && n !== p.name) act(() => people.rename(p.id, n), t("Saved")); }}>
                <label className="small">{t("New name")}<input value={renaming.name} onChange={(e) => setRenaming({ id: p.id, name: e.target.value })} maxLength={40} autoFocus /></label>
                <p className="small">{t("The new name shows everywhere, also in the history.")}</p>
                <div className="row"><button className="btn small-btn primary">{t("Save")}</button><button type="button" className="btn small-btn" onClick={() => setRenaming(null)}>{t("Cancel")}</button></div>
              </form>
            )}
            {owner && roll === p.id && (
              <div className="rollbox">
                <p className="small">{t("{name}’s current link will stop working. Opening it will say it has expired and to ask you for a new one.", { name: p.name })}</p>
                {p.id !== me && <label className="small"><input type="checkbox" checked={rollOut} onChange={(e) => setRollOut(e.target.checked)} /> {t("Also sign out their devices (they’ll need the new link)")}</label>}
                <div className="row">
                  <button className="btn small-btn primary" onClick={() => { const out = rollOut && p.id !== me; setRoll(null); act(() => people.newLink(p.id, out), p.name); }}>{t("Make the new link")}</button>
                  <button className="btn small-btn" onClick={() => setRoll(null)}>{t("Cancel")}</button>
                </div>
              </div>
            )}
          </article>
        );
      })}
      {owner && list.some((p) => p.revoked_at) && (
        <details className="srcs"><summary>{t("Removed people")}</summary>{list.filter((p) => p.revoked_at).map((p) => (
          <p key={p.id} className="small">{t("{name} · removed {when}", { name: p.name, when: ago(p.revoked_at) })}{" "}
            <button className="btn small-btn" onClick={() => act(() => people.restore(p.id), p.name)}>{t("Bring back")}</button></p>))}</details>
      )}
      {owner && (
        <section className="danger-zone">
          <h4>{t("Lock everything")}</h4>
          <p className="small">{t("If a link may have leaked: every device is signed out (except this one) and everyone gets a new link. Old links will say they have expired.")}</p>
          {newLinks ? (
            <>
              <p className="small"><b>{t("Send each person their new link (shown only now):")}</b></p>
              {newLinks.map((l) => <LinkBox key={l.link} who={l.name} link={l.link} onDone={() => setNewLinks((x) => (x && x.length > 1 ? x.filter((y) => y.link !== l.link) : null))} />)}
            </>
          ) : lock ? (
            <div className="rollbox">
              <label className="small"><input type="checkbox" checked={lock.mine} onChange={(e) => setLock({ ...lock, mine: e.target.checked })} /> {t("Also a new link for me")}</label>
              <label className="small"><input type="checkbox" checked={lock.claude} onChange={(e) => setLock({ ...lock, claude: e.target.checked })} /> {t("Also a new Claude connector address")}</label>
              <div className="row">
                <button className="btn small-btn danger" id="lockYes" onClick={async () => {
                  try { const r = await people.lockdown(lock.mine, lock.claude); setLock(null); setNewLinks(r.links.length ? r.links : null); toast(t("Locked: {n} devices signed out", { n: String(r.signedOut) })); load(); }
                  catch { toast(t("That didn’t work. Try again.")); }
                }}>{t("Lock everything now")}</button>
                <button className="btn small-btn" onClick={() => setLock(null)}>{t("Cancel")}</button>
              </div>
            </div>
          ) : <button className="btn danger" id="lockBtn" onClick={() => setLock({ mine: false, claude: false })}>{t("Lock everything…")}</button>}
        </section>
      )}
    </div>
  );
}
