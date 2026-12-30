// "What’s new": what happened since this person last looked. First what people say, then the places that were added or
// changed; and the way to the whole history. Opening it is looking: the number in the menu goes.
import { useEffect, useState } from "react";
import { useApp, type Comment } from "../data/store";
import { ago } from "../lib/ago";
import { sawAll, useNews, type Changed } from "../lib/news";
import { nameOf, isVisitor, useRoster } from "../lib/roster";
import { fetchActivity, type Entry } from "../data/sync";
import { field, names, useT } from "../i18n";
import { own } from "../lib/own";
import { BackBtn } from "./detail/BackBtn";
import { CommentRow } from "./detail/Comments";
import { LABEL, fieldsOf } from "./activity/words";
import { Icon } from "./icons";

/** So many older comments are shown under the new ones. */
const OLDER = 20;

/** The heading of "What’s new". */
export function NewsHead() {
  const t = useT();
  return (
    <>
      <BackBtn label={t("Places")} />
      <h2>{t("What’s new")}</h2>
    </>
  );
}

/** Comments under the names of their places, which a press opens. */
function Said({ list, isNew }: { list: Comment[]; isNew?: boolean }) {
  const places = useApp((s) => s.places);
  return (
    <ul>
      {list.map((one) => {
        const place = places.get(one.place);
        if (!place) return null;
        return (
          <li key={one.id} className="saidon">
            <button type="button" className="alink" onClick={() => useApp.getState().openDetail(one.place)}>
              <bdi>{field(place, "name")}</bdi>
            </button>
            <ul>
              <CommentRow one={one} isNew={isNew} />
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

/** What was changed on each place since then: {id: the names of its fields}. Empty without a connection, and until it is there. */
function useWhatChanged(places: Changed[], since: number) {
  const t = useT();
  const [entries, setEntries] = useState<Entry[]>([]);
  const newest = Math.max(0, ...places.map(({ at }) => at));
  useEffect(() => {
    if (!newest) return;
    let isHere = true;
    fetchActivity({ limit: 200, kind: "places" }).then(
      (rows) => isHere && setEntries(rows),
      () => {}, // (it then says only by whom)
    );
    return () => {
      isHere = false;
    };
  }, [newest]);
  return (id: string, who: string) => {
    const mine = entries.filter(
      (entry) => entry.doc_id === id && entry.who === who && entry.at > since && entry.action === "update",
    );
    const words = mine.flatMap((entry) => fieldsOf(entry).map(([key]) => t(own(LABEL, key) || key)));
    return [...new Set(words)];
  };
}

/** What is new, as it was when this was opened, and what has come since. */
export default function NewsBody() {
  const t = useT();
  const news = useNews();
  const comments = useApp((s) => s.comments);
  const owner = useApp((s) => s.role === "owner");
  useRoster();
  const [since] = useState(() => useApp.getState().looked);
  const [shown, setShown] = useState({
    comments: [] as Comment[],
    places: [] as typeof news.places,
    info: null as typeof news.info,
  });
  const whatChanged = useWhatChanged(shown.places, since);
  useEffect(() => {
    if (!news.count) return;
    setShown((was) => ({
      comments: [...news.comments, ...was.comments.filter((one) => !news.comments.some(({ id }) => id === one.id))],
      places: [...news.places, ...was.places.filter((one) => !news.places.some(({ id }) => id === one.id))],
      info: news.info ?? was.info,
    }));
    sawAll();
  }, [news]);
  const isNew = new Set(shown.comments.map(({ id }) => id));
  const older = [...comments.values()]
    .flat()
    .filter(({ id }) => !isNew.has(id))
    .sort((a, b) => b.at - a.at)
    .slice(0, OLDER);
  return (
    <div className="news">
      {!shown.comments.length && !shown.places.length && !shown.info && (
        <p className="status" id="noNews">
          {t("Nothing new since you last looked.")}
        </p>
      )}
      {shown.comments.length > 0 && (
        <section className="block comments" id="newComments">
          <h3>{t("New comments")}</h3>
          <Said list={shown.comments} isNew />
        </section>
      )}
      {shown.info && (
        <section className="block" id="newInfo">
          <h3>{t("Trip info")}</h3>
          <ul className="changed">
            <li>
              <button type="button" onClick={() => useApp.getState().setView("trip")}>
                <b>{t("Trip info")}</b>
                <span className="small">
                  {t("Changed by {name}", {
                    name: isVisitor(shown.info.who) ? t("The site’s admin") : shown.info.who,
                  })}{" "}
                  · {ago(shown.info.at)}
                </span>
              </button>
            </li>
          </ul>
        </section>
      )}
      {shown.places.length > 0 && (
        <section className="block" id="newPlaces">
          <h3>{t("Places added or changed")}</h3>
          <ul className="changed">
            {shown.places.map(({ id, p, who, isNew: added, at }) => {
              const name = isVisitor(who) ? t("The site’s admin") : who;
              const fields = added ? [] : whatChanged(id, who);
              const said = fields.length
                ? t("Changed by {name}: {what}", { name, what: names(fields) })
                : t("Changed by {name}", { name });
              return (
                <li key={id}>
                  <button type="button" onClick={() => useApp.getState().openDetail(id)}>
                    <b>
                      <bdi>{field(p, "name")}</bdi>
                    </b>
                    <span className="small">
                      {added ? t("Added by {name}", { name: nameOf(p.by) || name }) : said} · {ago(at)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {older.length > 0 && (
        <section className="block comments" id="oldComments">
          <h3>{t("Earlier comments")}</h3>
          <Said list={older} />
        </section>
      )}
      <p>
        <button
          type="button"
          className="btn"
          id="allActivity"
          onClick={() => {
            const { openAdmin, setView } = useApp.getState();
            if (owner) openAdmin("history", "list");
            else setView("activity");
          }}
        >
          <Icon n="clock" size={18} /> {t("Everything that was changed")}
        </button>
      </p>
    </div>
  );
}
