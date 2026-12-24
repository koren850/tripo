// People, in the open trip: the screen itself is in ui/people/; here it gets who is signed in, and where everyone sleeps.
import { useApp } from "../data/store";
import { db, rawTripConfig, rawTripDoc, refresh, signedOut } from "../data/sync";
import { HERE } from "../data/here";
import { isStay, listChanges, stayLabel } from "../lib/places";
import { useRoster } from "../lib/roster";
import { useT } from "../i18n";
import { BackBtn } from "./detail/BackBtn";
import { PeopleScreen } from "./people";
import type { Allow } from "./people/api";

/** The heading of the people screen. */
export const PeopleHead = () => {
  const t = useT();
  const list = useApp((s) => s.cameBy === "list");
  return (
    <>
      <BackBtn label={list ? t("Places") : t("Trip info")} />
      <h2 style={{ textAlign: "end" }}>{t("People")}</h2>
    </>
  );
};

/** Put a person (by id) in one stay, and take them out of the others. */
function moveTo(person: string, to: string) {
  for (const [id, p] of useApp.getState().places) {
    if (!isStay(p)) continue;
    const was = Array.isArray(p.guests) ? p.guests : [];
    const now = was.filter((x) => x !== person);
    const change = listChanges({ guests: [was, id === to ? [...now, person] : now] });
    if (Object.keys(change).length) db.patchPlace(id, change);
  }
}
/** Which stay a person sleeps at (stored on the stay as `guests`, so it syncs and is in the history). */
function StayPicker({ person, stays, current }: { person: string; stays: [string, string][]; current: string }) {
  const t = useT();
  return (
    <label className="pstay">
      {t("Stays at")}
      <select value={current} onChange={(e) => moveTo(person, e.target.value)}>
        <option value="">{t("Not set")}</option>
        {stays.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The people screen inside a trip. */
export default function PeopleBody() {
  const id = useApp((s) => s.meId);
  const name = useApp((s) => s.me);
  const role = useApp((s) => s.role);
  const passkey = useApp((s) => s.passkey);
  const session = useApp((s) => s.mySession);
  const places = useApp((s) => s.places);
  // What assistants may do. The app itself doesn't use this setting, so `trip` leaves it out: it is read as saved, whenever
  // something arrives.
  const allowAt = useApp(() => rawTripDoc().version);
  const allow = useApp(() => JSON.stringify(rawTripConfig().assistant || {}));
  useRoster(); // the stays are called by their guests
  const stays = [...places].filter(([, p]) => isStay(p)).map(([id, p]) => [id, stayLabel(p, null)] as [string, string]);
  const stayOf = (person: string) => stays.find(([id]) => places.get(id)?.guests?.includes(person))?.[0] || "";
  return (
    <PeopleScreen
      tripId={HERE.id}
      me={{ id: id || "", name: name || "", role, ...(passkey ? { passkey } : {}) }}
      session={session}
      onAccess={refresh}
      onLeft={signedOut}
      allow={JSON.parse(allow) as Allow}
      allowAt={allowAt}
      stays={
        stays.length
          ? {
              nameOf: (person) => stays.find(([id]) => id === stayOf(person))?.[1] || "",
              picker: (person) => <StayPicker person={person} stays={stays} current={stayOf(person)} />,
            }
          : undefined
      }
    />
  );
}
