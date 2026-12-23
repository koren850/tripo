// Connector tokens, for owners: an assistant (Claude, or any app that speaks MCP) that reads and fills this trip. It is a
// person with the role "assistant"; its address is its key.
import { useEffect, useState } from "react";
import { useT } from "../../i18n";
import { peopleApi, tripKeys, type Allow, type Person } from "./api";
import { sure } from "./sure";
import { LinkBox, Wrong, useWork } from "./ui";

/** got, asked: of the list (useList), to know whether it is newer than the address shown. */
export function Assistants({ tripId, list, got, asked, allow, changed }: { tripId: string; list: Person[]; got: number; asked: () => number; allow?: Allow; changed: () => void }) {
  const t = useT(), api = peopleApi(tripId), keys = tripKeys(tripId), { busy, problem, run } = useWork();
  const [name, setName] = useState(""), [adding, setAdding] = useState(false), [ask, setAsk] = useState<{ id: string; what: "token" | "remove" } | null>(null);
  const [shown, setShown] = useState<{ id: string; name: string; token: string; asked: number } | null>(null);
  const make = async (who: string, work: () => Promise<{ person: { id: string }; token: string }>) => {
    const r = await run(() => sure(keys, work));
    if (r) { setShown({ id: r.person.id, name: who, token: r.token, asked: asked() }); setAdding(false); setAsk(null); setName(""); }
    changed();
  };
  return (
    <section className="pblock" id="assistants">
      <h3>{t("Connect an assistant")}</h3>
      <p className="small">{t("An assistant such as Claude can look up places and put them on the map for you. It gets its own address here. It can add and change places, and never manages people, invitations or passkeys.")}</p>
      {shown && (got <= shown.asked || list.some((p) => p.id === shown.id && p.connected)) && (
        <LinkBox title={t("Address for {name}", { name: shown.name })} link={`${location.origin}/mcp/${shown.token}`} onDone={() => setShown(null)}>
          <p>{t("In Claude, open Connectors, choose “Add custom connector” and paste it there. Other apps call it an MCP server.")}</p>
          <p>{t("Keep it private: whoever has this address can read and change the trip’s places.")}</p>
        </LinkBox>
      )}
      <ul className="devs">
        {list.map((p) => (
          <li key={p.id}>
            <span className="dname">{p.name}<br /><span className="small">{p.connected ? t("has an address") : t("no address: it can’t get in")}</span></span>
            {ask?.id !== p.id ? (
              <>
                <button type="button" className="btn small-btn" aria-label={t("New address for {name}", { name: p.name })} onClick={() => setAsk({ id: p.id, what: "token" })}>{t("New address…")}</button>
                <button type="button" className="btn small-btn danger" aria-label={t("Remove {name}", { name: p.name })} onClick={() => setAsk({ id: p.id, what: "remove" })}>{t("Remove…")}</button>
              </>
            ) : (
              <div className="rollbox">
                <p className="small">{ask.what === "token" ? t("The old address stops working now. Put the new one into the assistant’s settings.") : t("Its address stops working now. The places it added stay.")}</p>
                <div className="row">
                  {ask.what === "token" ? <button type="button" className="btn small-btn primary" disabled={busy} onClick={() => make(p.name, () => api.newToken(p.id))}>{t("Make a new address")}</button>
                    : <button type="button" className="btn small-btn danger" disabled={busy} onClick={async () => { if (await run(() => sure(keys, () => api.remove(p.id)), t("{name} removed", { name: p.name }))) { setAsk(null); setShown(null); } changed(); }}>{t("Remove {name}", { name: p.name })}</button>}
                  <button type="button" className="btn small-btn" onClick={() => setAsk(null)}>{t("Cancel")}</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.length > 0 && <Rights tripId={tripId} allow={allow} changed={changed} />}
      <Wrong text={problem} />
      {adding ? (
        <form className="rollbox" onSubmit={(e) => { e.preventDefault(); make(name.trim(), () => api.addAssistant(name)); }}>
          <label className="pfield">{t("What to call it in the history")}<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus autoComplete="off" placeholder="Claude" /></label>
          <div className="row"><button className="btn small-btn primary" disabled={busy || !name.trim()}>{t("Make its address")}</button><button type="button" className="btn small-btn" onClick={() => setAdding(false)}>{t("Cancel")}</button></div>
        </form>
      ) : <button type="button" className="btn" onClick={() => setAdding(true)}>{t("Add an assistant…")}</button>}
    </section>
  );
}

/** What the trip's assistants may do besides adding and changing places. Off until an owner turns it on. */
function Rights({ tripId, allow = {}, changed }: { tripId: string; allow?: Allow; changed: () => void }) {
  const t = useT(), { busy, problem, run } = useWork(), [want, setWant] = useState<Allow | null>(null), now = want || allow;
  useEffect(() => setWant(null), [allow.delete, allow.settings]); // the settings as saved have arrived
  const set = async (k: keyof Allow, on: boolean) => {
    if (busy) return; // (not disabled meanwhile: that would take the keyboard's focus away)
    const next = { ...now, [k]: on }; // now: the one before may not have come back yet
    setWant(next);
    if (await run(() => peopleApi(tripId).allowAssistants(next), t("Saved"))) changed(); else setWant(null);
  };
  const box = (k: keyof Allow, label: string, about: string) => (
    <label className="pcheck"><input type="checkbox" checked={!!now[k]} onChange={(e) => set(k, e.target.checked)} aria-labelledby={`may-${k}`} aria-describedby={`may-${k}-about`} /><span><span id={`may-${k}`}>{label}</span><span className="small" id={`may-${k}-about`}>{about}</span></span></label>
  );
  return (
    <fieldset className="pmay" aria-busy={busy}>
      <legend>{t("What assistants may also do")}</legend>
      {box("delete", t("Delete places"), t("And bring back deleted ones. Every change stays in the history."))}
      {box("settings", t("Change the trip’s settings"), t("Dates, map area, categories, filters and languages."))}
      <Wrong text={problem} />
    </fieldset>
  );
}
