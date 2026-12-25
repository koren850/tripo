// "Connect Claude", on the host's page: an assistant for the whole site, which makes trips from a sentence and works on them.
// It has one address for all of them. (For one trip alone, its owner connects an assistant there: people/Assistants.tsx.)
import { useCallback, useEffect, useState } from "react";
import { t as tt, tn, useT } from "../../i18n";
import { ago } from "../../lib/ago";
import { call, hostKeys } from "../people/api";
import { sure } from "../people/sure";
import { ConfirmBox, LinkBox, Wrong, copy, useList, useWork, withNames } from "../people/ui";

type Assistant = {
  id: string;
  name: string;
  last_used: number | null;
  /** It may work on every trip, not only on those it made. */
  all_trips: boolean;
  /** How many it made. */
  trips: number;
};
type NewAddress = { id: string; name: string; token: string };
const at = (id: string) => `/api/assistants/${encodeURIComponent(id)}`;
const api = {
  list: () => call<{ assistants: Assistant[] }>("GET", "/api/assistants").then((r) => r.assistants),
  add: (name: string) => call<NewAddress>("POST", "/api/assistants", { name }),
  newAddress: (id: string) => call<NewAddress>("POST", `${at(id)}/token`, {}),
  allTrips: (id: string, on: boolean) => call("PATCH", at(id), { all_trips: on }),
  remove: (id: string) => call("DELETE", at(id)),
};
/** Where Claude keeps its connectors. */
const CONNECTORS = "https://claude.ai/customize/connectors";
const FIRST = "Claude"; // the name of the first one, which nobody is asked for

/** What to do with a new address, and what to ask then. */
function HowTo() {
  const t = useT();
  const example = t("Make a trip to Lisbon for four friends, 10 to 15 April. We like good food and viewpoints.");
  return (
    <ol className="small">
      <li>
        {t(
          "In Claude’s connectors, choose “Add custom connector” and paste it there. If you are asked how to sign in, choose “No sign-in”.",
        )}{" "}
        <a href={CONNECTORS} target="_blank" rel="noopener noreferrer">
          {t("Open Claude’s connectors")}
        </a>
      </li>
      <li>
        {t("Then ask, for example:")} <q>{example}</q>
        <button type="button" className="linkish" onClick={() => copy(example)}>
          {t("Copy the example")}
        </button>
      </li>
    </ol>
  );
}

/** changed: something is in the host's log that was not there before. */
export function SiteAssistant({ changed }: { changed: () => void }) {
  const t = useT();
  const { list, failed, load } = useList(useCallback(() => api.list(), []));
  const { busy, problem, run } = useWork();
  const [ask, setAsk] = useState<{ id: string; what: "address" | "remove" | "add" } | null>(null);
  const [name, setName] = useState("");
  const [shown, setShown] = useState<(NewAddress & { from: string }) | null>(null);
  useEffect(() => {
    load();
  }, [load]);
  const refresh = () => {
    load();
    changed();
  };
  /** from: the id of the button that led here. */
  const make = async (from: string, work: () => Promise<NewAddress>) => {
    const made = await run(() => sure(hostKeys, work));
    if (made) {
      setShown({ ...made, from });
      setAsk(null);
      setName("");
    }
    refresh();
  };
  const remove = async ({ id, name: who }: Assistant) => {
    if (await run(() => api.remove(id), tt("{name} removed", { name: who }))) {
      setAsk(null);
      setShown((s) => (s?.id === id ? null : s));
    }
    refresh();
  };
  const row = (a: Assistant) => (
    <li key={a.id}>
      <span className="dname">
        <bdi>{a.name}</bdi>
        <br />
        <span className="small">
          {[
            a.last_used ? t("last used {when}", { when: ago(a.last_used) }) : t("not used yet"),
            ...(a.trips ? [tn(a.trips, "{n} trip made", "{n} trips made")] : []),
          ].join(" · ")}
        </span>
      </span>
      {ask?.id === a.id && ask.what === "address" && (
        <ConfirmBox
          yes={t("Make a new address")}
          busy={busy}
          from={`siteAddress-${a.id}`}
          onYes={() => make(`siteAddress-${a.id}`, () => api.newAddress(a.id))}
          onNo={() => setAsk(null)}
        >
          {t("The old address stops working now. Put the new one into the assistant’s settings.")}
        </ConfirmBox>
      )}
      {ask?.id === a.id && ask.what === "remove" && (
        <ConfirmBox
          danger
          yes={t("Remove {name}", { name: a.name })}
          busy={busy}
          from={`siteRemove-${a.id}`}
          onYes={() => remove(a)}
          onNo={() => setAsk(null)}
        >
          {t("Its address stops working now. The trips it made stay.")}
        </ConfirmBox>
      )}
      {ask?.id !== a.id && (
        <span className="devbtns">
          <button
            type="button"
            className="btn small-btn"
            id={`siteAddress-${a.id}`}
            aria-label={t("New address for {name}", { name: a.name })}
            onClick={() => setAsk({ id: a.id, what: "address" })}
          >
            {t("New address…")}
          </button>
          <button
            type="button"
            className="btn small-btn danger"
            id={`siteRemove-${a.id}`}
            aria-label={t("Remove {name}", { name: a.name })}
            onClick={() => setAsk({ id: a.id, what: "remove" })}
          >
            {t("Remove…")}
          </button>
        </span>
      )}
      <label className="pcheck">
        <input
          type="checkbox"
          checked={a.all_trips}
          disabled={busy}
          onChange={async (e) => {
            const on = e.target.checked;
            await run(() => sure(hostKeys, () => api.allTrips(a.id, on)), t("Saved"));
            refresh();
          }}
          aria-labelledby={`siteAll-${a.id}`}
          aria-describedby={`siteAll-${a.id}-about`}
        />
        <span>
          <span id={`siteAll-${a.id}`}>{t("Also the trips it didn’t make")}</span>
          <span className="small" id={`siteAll-${a.id}-about`}>
            {t("The people of a trip see it among them once it has been there.")}{" "}
            {t(
              "Turn it on only if you trust the people in all of them: what someone writes in one trip could mislead Claude into giving away what’s in another.",
            )}
          </span>
        </span>
      </label>
    </li>
  );
  return (
    <section className="adminpart" id="siteAssistant">
      <h2>{t("Connect Claude")}</h2>
      <div className="people">
        <div className="pblock">
          <p className="small">
            {t(
              "Claude can make a whole trip for you: the map, the days and the places. Connect it once, then just ask.",
            )}
          </p>
          {shown && (
            <>
              <LinkBox
                key={shown.token}
                title={withNames(t("Address for {name}"), { name: shown.name })}
                level="h3"
                from={shown.from}
                link={`${location.origin}/mcp/${shown.token}`}
                onDone={() => setShown(null)}
              >
                <p>
                  {t(
                    "Keep the address private: whoever has it can make trips here and change those that Claude works on.",
                  )}
                </p>
              </LinkBox>
              <HowTo />
            </>
          )}
          {!!list?.length && <ul className="devs">{list.map(row)}</ul>}
          <Wrong text={problem || failed} />
          {ask?.what === "add" ? (
            <ConfirmBox
              label={t("Connect an assistant")}
              yes={t("Make its address")}
              busy={busy || !name.trim()}
              from="siteAdd"
              onYes={() => make("siteAdd", () => api.add(name.trim()))}
              onNo={() => setAsk(null)}
              more={
                <label className="pfield">
                  {t("What to call it in the history")}
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={40}
                    autoFocus
                    autoComplete="off"
                  />
                </label>
              }
            />
          ) : (
            list &&
            !shown && (
              <button
                type="button"
                className={list.length ? "btn" : "btn primary"}
                id="siteAdd"
                disabled={busy}
                onClick={() => (list.length ? setAsk({ id: "", what: "add" }) : make("siteAdd", () => api.add(FIRST)))}
              >
                {list.length ? t("Add an assistant…") : t("Connect Claude")}
              </button>
            )
          )}
        </div>
      </div>
    </section>
  );
}
