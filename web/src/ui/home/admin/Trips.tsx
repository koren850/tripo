// All trips of the site, for the admin: searching, choosing by state, and the order. A press leads to the trip's page here.
import { useState } from "react";
import { tk, useT } from "../../../i18n";
import { count } from "../../admin/numbers";
import { Icon } from "../../icons";
import { Pick } from "../../people/ui";
import { findTrips, stateOf, type Order, type State } from "./find";
import { Failed, TripLines } from "./parts";
import type { AdminProps } from "./props";

const STATES: Record<State, string> = {
  all: tk("All"),
  active: tk("Active"),
  archived: tk("Archived"),
  deleted: tk("Deleted"),
};
const ORDERS: Record<Order, string> = {
  active: tk("Last used"),
  name: tk("Name"),
  date: tk("Trip dates"),
  size: tk("Size"),
};
const PAGE = 50; // lines before "Show more"
const MANY = 6; // from so many trips on one searches instead of looking

export function TripsPart({ trips, problem, overview, numbersOf, onMore }: AdminProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>("all");
  const [order, setOrder] = useState<Order>("active");
  const [shown, setShown] = useState(PAGE);
  const found = findTrips(trips, numbersOf, { query, state, order });
  const numberOf = (one: State) =>
    trips.filter((trip) => (one === "all" ? stateOf(trip) !== "deleted" : stateOf(trip) === one)).length;
  const states = (Object.keys(STATES) as State[]).filter((one) => one === "all" || one === state || numberOf(one) > 0);
  return (
    <section className="adminpart">
      <div className="parthead">
        <h2>{t("Trips")}</h2>
        <a className="btn" href="/#new">
          <Icon n="plus" size={18} sw={2.4} />
          {t("New trip")}
        </a>
      </div>
      {problem}
      {overview.failed && <Failed text={overview.failed} onAgain={overview.load} />}
      {trips.length >= MANY && (
        <div className="findrow">
          <input
            type="search"
            className="asearch"
            id="findTrip"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder={t("Name, city or address…")}
            aria-label={t("Search the trips")}
          />
          <Pick
            label={t("Order")}
            value={order}
            options={(Object.keys(ORDERS) as Order[]).map((one) => [one, t(ORDERS[one])])}
            onChange={setOrder}
          />
        </div>
      )}
      {states.length > 2 && (
        <div className="seg adminseg" role="group" aria-label={t("Which trips")}>
          {states.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={state === one}
              onClick={() => {
                setState(one);
                setShown(PAGE);
              }}
            >
              {t(STATES[one])} <span>{count(numberOf(one))}</span>
            </button>
          ))}
        </div>
      )}
      {query.trim() && (
        <p className="small" role="status">
          {found.length ? t("Found: {n}", { n: count(found.length) }) : t("No trip fits this search.")}
        </p>
      )}
      {!trips.length && !problem && <p className="allwell">{t("There is no trip yet.")}</p>}
      {found.length > 0 && <TripLines trips={found.slice(0, shown)} numbersOf={numbersOf} onMore={onMore} />}
      {found.length > shown && (
        <button type="button" className="btn" onClick={() => setShown(shown + PAGE)}>
          {t("Show more")}
        </button>
      )}
    </section>
  );
}
