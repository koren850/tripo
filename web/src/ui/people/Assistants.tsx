// Connector tokens, for owners: an assistant (Claude, or any app that speaks MCP) that reads and fills this trip. It is a
// person with the role "assistant"; its address is its key.
import { useRef, useState } from "react";
import { t as tt, useT } from "../../i18n";
import { peopleApi, tripKeys, type Allow, type Person } from "./api";
import { sure } from "./sure";
import { ConfirmBox, LinkBox, Wrong, ago, useWork, withNames } from "./ui";

/** Whether an assistant can get in, and when it last did. (An older server doesn't say when.) */
function stateOf(p: Person) {
  if (p.site) return p.connected ? tt("connected by the admin, for the whole site") : tt("it can’t get in");
  if (!p.connected) return tt("no address: it can’t get in");
  if (p.last_used === undefined) return tt("has an address");
  return p.last_used ? tt("last used {when}", { when: ago(p.last_used) }) : tt("not used yet");
}

/** got, asked: of the list (useList), to know whether it is newer than the address shown. */
export function Assistants({
  tripId,
  list,
  got,
  asked,
  allow,
  allowAt,
  changed,
}: {
  tripId: string;
  list: Person[];
  got: number;
  asked: () => number;
  allow?: Allow;
  allowAt?: number;
  changed: () => void;
}) {
  const t = useT();
  const api = peopleApi(tripId);
  const keys = tripKeys(tripId);
  const { busy, problem, run } = useWork();
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [ask, setAsk] = useState<{ id: string; what: "token" | "remove" } | null>(null);
  const [shown, setShown] = useState<{ id: string; name: string; token: string; asked: number; from: string } | null>(
    null,
  );
  /** from: the id of the button that led here. */
  const make = async (who: string, from: string, work: () => Promise<{ person: { id: string }; token: string }>) => {
    const r = await run(() => sure(keys, work));
    if (r) {
      setShown({ id: r.person.id, name: who, token: r.token, asked: asked(), from });
      setAdding(false);
      setAsk(null);
      setName("");
    }
    changed();
  };
  /** One of the whole site keeps its address: the trip only says that it may come in. */
  const letIn = async (p: Person) => {
    await run(() => sure(keys, () => api.newToken(p.id)), t("Saved"));
    changed();
  };
  const remove = async (p: Person) => {
    if (await run(() => sure(keys, () => api.remove(p.id)), t("{name} removed", { name: p.name }))) {
      setAsk(null);
      setShown((s) => (s?.id === p.id ? null : s));
    }
    changed();
  };
  return (
    <section className="pblock" id="assistants">
      <h3>{t("Connect an assistant")}</h3>
      <p className="small">
        {t(
          "An assistant such as Claude can look up places and put them on the map for you. It gets its own address here. It can add and change places, and never manages people, invitations or passkeys.",
        )}
      </p>
      {shown && (got <= shown.asked || list.some((p) => p.id === shown.id && p.connected)) && (
        <LinkBox
          key={shown.token}
          title={withNames(t("Address for {name}"), { name: shown.name })}
          level="h4"
          from={shown.from}
          link={`${location.origin}/mcp/${shown.token}`}
          onDone={() => setShown(null)}
        >
          <p>
            {t(
              "In Claude, open Connectors, choose “Add custom connector” and paste it there. Other apps call it an MCP server.",
            )}
          </p>
          <p>{t("Keep it private: whoever has this address can read and change the trip’s places.")}</p>
        </LinkBox>
      )}
      <ul className="devs">
        {list.map((p) => (
          <li key={p.id}>
            <span className="dname">
              <bdi>{p.name}</bdi>
              <br />
              <span className="small">{stateOf(p)}</span>
            </span>
            {ask?.id === p.id && ask.what === "token" && (
              <ConfirmBox
                yes={t("Make a new address")}
                busy={busy}
                from={`address-${p.id}`}
                onYes={() => make(p.name, `address-${p.id}`, () => api.newToken(p.id))}
                onNo={() => setAsk(null)}
              >
                {t("The old address stops working now. Put the new one into the assistant’s settings.")}
              </ConfirmBox>
            )}
            {ask?.id === p.id && ask.what === "remove" && (
              <ConfirmBox
                danger
                yes={t("Remove {name}", { name: p.name })}
                busy={busy}
                from={`remove-${p.id}`}
                onYes={() => remove(p)}
                onNo={() => setAsk(null)}
              >
                {p.site
                  ? t("It can’t get into this trip any more. The places it added stay.")
                  : t("Its address stops working now. The places it added stay.")}
              </ConfirmBox>
            )}
            {ask?.id !== p.id && (
              <span className="devbtns">
                {p.site && !p.connected && (
                  <button type="button" className="btn small-btn" disabled={busy} onClick={() => letIn(p)}>
                    {t("Let it in again")}
                  </button>
                )}
                {!p.site && (
                  <button
                    type="button"
                    className="btn small-btn"
                    id={`address-${p.id}`}
                    aria-label={t("New address for {name}", { name: p.name })}
                    onClick={() => setAsk({ id: p.id, what: "token" })}
                  >
                    {t("New address…")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn small-btn danger"
                  id={`remove-${p.id}`}
                  aria-label={t("Remove {name}", { name: p.name })}
                  onClick={() => setAsk({ id: p.id, what: "remove" })}
                >
                  {t("Remove…")}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {list.length > 0 && (
        <p className="small">
          {t("Does someone have an address who shouldn’t? Make a new one: the old one stops working at once.")}
        </p>
      )}
      {list.length > 0 && <Rights tripId={tripId} allow={allow} allowAt={allowAt} changed={changed} />}
      <Wrong text={problem} />
      {adding ? (
        <ConfirmBox
          label={t("Connect an assistant")}
          yes={t("Make its address")}
          busy={busy || !name.trim()}
          from="addAssistant"
          onYes={() => make(name.trim(), "addAssistant", () => api.addAssistant(name))}
          onNo={() => setAdding(false)}
          more={
            <label className="pfield">
              {t("What to call it in the history")}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                autoFocus
                autoComplete="off"
                placeholder="Claude"
              />
            </label>
          }
        />
      ) : (
        <button type="button" className="btn" id="addAssistant" onClick={() => setAdding(true)}>
          {t("Add an assistant…")}
        </button>
      )}
    </section>
  );
}

/** What the trip's assistants may do besides adding and changing places. Off until an owner turns it on. */
function Rights({
  tripId,
  allow = {},
  allowAt = 0,
  changed,
}: {
  tripId: string;
  allow?: Allow;
  allowAt?: number;
  changed: () => void;
}) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [wish, setWish] = useState<Allow>({}); // taps not saved yet
  const waiting = useRef<Allow>({}); // those of them that are not even sent
  const saving = useRef(false);
  // As the last save left it, until the settings of that version are here too.
  const [saved, setSaved] = useState<{ at: number; allow: Allow } | null>(null);
  const now = { ...(saved && saved.at > allowAt ? saved.allow : allow), ...wish };
  const set = async (k: keyof Allow, on: boolean) => {
    setWish((w) => ({ ...w, [k]: on }));
    waiting.current = { ...waiting.current, [k]: on };
    if (saving.current) return; // the save that is running sends this one next
    saving.current = true;
    while (Object.keys(waiting.current).length) {
      const send = waiting.current;
      waiting.current = {};
      const r = await run(() => peopleApi(tripId).allowAssistants(send), t("Saved"));
      if (r) setSaved({ at: r.version, allow: r.data.assistant || {} });
      else waiting.current = {}; // failed: the switches show what is saved, and why
      setWish(waiting.current);
    }
    saving.current = false;
    changed();
  };
  const box = (k: keyof Allow, label: string, about: string) => (
    <label className="pcheck">
      <input
        type="checkbox"
        checked={!!now[k]}
        onChange={(e) => set(k, e.target.checked)}
        aria-labelledby={`may-${k}`}
        aria-describedby={`may-${k}-about`}
      />
      <span>
        <span id={`may-${k}`}>{label}</span>
        <span className="small" id={`may-${k}-about`}>
          {about}
        </span>
      </span>
    </label>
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
