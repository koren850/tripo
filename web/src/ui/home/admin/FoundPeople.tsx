// Under a search among the trips: the people with that name, in whichever trip they are. The trips are asked each time.
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../../i18n";
import { count } from "../../admin/numbers";
import { useOnline } from "../../bits";
import { why } from "../../people/api";
import { adminApi, type FoundPerson } from "./api";
import { Failed, PersonLine, ShowAll, useRested } from "./parts";
import type { AdminProps } from "./props";

const FEW = 20; // before "Show all"

export function FoundPeople({
  query,
  trips,
  ...ways
}: { query: string } & Pick<AdminProps, "trips" | "opening" | "onOpen">) {
  const t = useT();
  const q = useRested(query);
  const [people, setPeople] = useState<FoundPerson[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const asked = useRef(0); // the number of the last question: an older answer that comes late is not used
  const load = useCallback(async () => {
    const mine = ++asked.current;
    const isOver = () => mine !== asked.current;
    setBusy(true);
    setFailed(null);
    setAll(false);
    try {
      let found: FoundPerson[] = [];
      for (let after: string | null = ""; after !== null;) {
        const got: Awaited<ReturnType<typeof adminApi.people>> = await adminApi.people(q, after);
        if (isOver()) return;
        found = [...found, ...got.people];
        setPeople(found);
        after = got.next;
      }
    } catch (e) {
      if (!isOver()) setFailed(why(e));
    } finally {
      if (!isOver()) setBusy(false);
    }
  }, [q]);
  useEffect(() => {
    load();
    return () => {
      asked.current++;
    };
  }, [load]);
  useOnline(load);
  const byId = new Map(trips.map((trip) => [trip.id, trip]));
  const here = people.filter((person) => byId.has(person.trip_id));
  return (
    <div id="foundPeople">
      <h3>{t("People")}</h3>
      {failed && <Failed text={failed} onAgain={load} />}
      <p className="small" role="status">
        {here.length
          ? t("Found: {n}", { n: count(here.length) })
          : busy
            ? t("Loading…")
            : !failed && t("Nobody has this name.")}
      </p>
      {here.length > 0 && (
        <ul className="whodid" id="foundList" tabIndex={-1}>
          {(all ? here : here.slice(0, FEW)).map((person) => (
            <PersonLine
              key={`${person.trip_id} ${person.id}`}
              person={person}
              trip={byId.get(person.trip_id)!}
              inTrip
              {...ways}
            />
          ))}
        </ul>
      )}
      {!all && here.length > FEW && <ShowAll n={here.length} of="foundList" onShow={() => setAll(true)} />}
    </div>
  );
}
