// On top of the settings: what needs the trip's owner, each with the way to the screen that puts it right. What counts is
// decided by the server (worker/trip/attention.js). Nothing to look at: nothing is shown.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { HERE } from "../../data/here";
import { useApp, type AdminTab } from "../../data/store";
import { people, type Attention as Found } from "../../data/sync";
import { useVisiting } from "../../lib/roster";
import { names, t as tt, tk, tn, useT } from "../../i18n";
import { undoOf } from "../activity/UndoMany";
import { useOnline } from "../bits";
import { withNames } from "../people/ui";
import { recall } from "../home/remembered";

/** From so much of its room on a trip is nearly full, as on the page of the site's admin. */
const FULL = 0.8;
const NAMED = 3; // people; of more only how many there are besides

type Named = { id: string; name: string };
/** One thing to look at. cls: how pressing it is (styles/host.css). */
type Matter = { key: string; cls: string; text: ReactNode; to: AdminTab; label: string; before?: () => void };

/** "Ben, Mia and Leo", or "Ben, Mia, Leo and 4 more". */
function some(list: Named[]) {
  const more = list.length - NAMED;
  const first = list.slice(0, NAMED).map(({ name }) => name);
  return names(more > 0 ? [...first, tn(more, "{n} more", "{n} more")] : first);
}

/** What was found, in words, the most pressing first. */
function mattersOf(found: Found, isAlone: boolean): Matter[] {
  const { outside, late, refused, deleted, onePasskey, bytes, limit } = found;
  const toPeople = { to: "people" as const, label: tk("People") };
  const matters: Matter[] = deleted.map(({ id, name, n }) => ({
    key: `deleted-${id}`,
    cls: "m-noOwner",
    text: withNames(tt("{name} deleted {n} places in the last days. Was that meant?", { n }), { name }),
    to: "history",
    label: tk("Have a look"),
    before: () => undoOf(id),
  }));
  const add = (list: Named[], key: string, text: string) =>
    list.length && matters.push({ key, cls: "m-refused", text: withNames(text, { names: some(list) }), ...toPeople });
  add(outside, "outside", tt("Can’t open the trip: {names}. No device is signed in, and no invitation waits."));
  add(refused, "refused", tt("Refused on a new device: {names}. Sign out an old device, or allow one more."));
  add(late, "late", tt("Didn’t create a passkey in time to become an owner: {names}. A new invitation helps."));
  if (bytes > FULL * limit)
    matters.push({
      key: "full",
      cls: "m-full",
      text: tt("The trip is {n}% full.", { n: Math.floor((100 * bytes) / limit) }),
      to: "stats",
      label: tk("Make room…"),
    });
  if (onePasskey)
    matters.push({
      key: "onePasskey",
      cls: "",
      text: isAlone
        ? tt(
            "Only one passkey can manage this trip. Add a second one on another device, so that a lost phone doesn’t lock you out.",
          )
        : tt(
            "Only one passkey can manage this trip. Add a second one, or make someone else an owner too, so that a lost phone doesn’t lock you out.",
          ),
      ...toPeople,
    });
  return matters;
}

let last: { trip: string; found: Found } | null = null; // the last answer, so that the list is there at once the next time

/** The list, or nothing. onOpen: go to a screen of the settings. */
export function Attention({ onOpen }: { onOpen: (tab: Exclude<AdminTab, "menu">) => void }) {
  const t = useT();
  const tick = useApp((s) => s.peopleTick);
  const lastSync = useApp((s) => s.lastSync);
  const isAlone = useApp((s) => s.roster.length < 2);
  const visiting = useVisiting();
  const [found, setFound] = useState<Found | null>(last?.trip === HERE.id ? last.found : null);
  const load = useCallback(() => {
    people.attention().then(
      (now) => {
        last = { trip: HERE.id, found: now };
        setFound(now);
      },
      () => {}, // (without a connection nothing here could be put right either)
    );
  }, []);
  useEffect(() => {
    const timer = setTimeout(load, last?.trip === HERE.id ? 500 : 0); // (many changes in a row are one question)
    return () => clearTimeout(timer);
  }, [load, tick, lastSync]);
  useOnline(load);
  if (!found) return null;
  // Whoever runs the site can always let an owner back in, so for them one passkey is enough.
  const canGetIn = visiting || !!recall()?.host;
  const matters = mattersOf(canGetIn ? { ...found, onePasskey: false } : found, isAlone);
  if (!matters.length) return null;
  return (
    <section id="attention" aria-labelledby="attentionTitle">
      <h3 id="attentionTitle">{t("Needs attention")}</h3>
      <ul className="matters">
        {matters.map(({ key, cls, text, to, label, before }) => (
          <li key={key} id={`matter-${key}`} className={cls || undefined}>
            <span>{text}</span>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => {
                before?.();
                onOpen(to as Exclude<AdminTab, "menu">);
              }}
            >
              {t(label)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
