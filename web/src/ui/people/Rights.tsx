// Who can't add or change places hears it, and whom to ask: a button that is simply missing explains nothing. On a place's page,
// in the list until it is read, and where a search finds nothing.
import { useT, names } from "../../i18n";
import { useApp } from "../../data/store";
import { useMyId, useRoster, useVisiting } from "../../lib/roster";

/** So many owners are named. */
const MOST = 3;

/** One line. onOk: with a button, for a box that goes once it is read. */
export function WhatIMay({ id = "whatIMay", onOk }: { id?: string; onOk?: () => void }) {
  const t = useT();
  const role = useApp((s) => s.role);
  const me = useMyId();
  const waits = useApp((s) => !!s.passkey || s.status === "archived"); // (both say so themselves)
  const visiting = useVisiting();
  const owners = useRoster().filter((p) => p.owner && p.id !== me);
  if (waits || visiting || (role !== "member" && role !== "viewer")) return null;
  const who =
    owners.length && owners.length <= MOST
      ? t("Ask {names} to let you.", { names: names(owners.map((p) => p.name)) })
      : t("Ask an owner to let you.");
  const text =
    role === "viewer"
      ? t("You can look at this trip, but not change it.")
      : t("You can mark places and write comments, but not add or change places.");
  if (!onOk)
    return (
      <p className="small" id={id}>
        {text} {who}
      </p>
    );
  return (
    <div className="hint" id={id}>
      {text} {who}
      <br />
      <button type="button" className="btn" onClick={onOk}>
        {t("Got it")}
      </button>
    </div>
  );
}
