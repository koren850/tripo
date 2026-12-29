// "What’s new": what happened since this person last looked. First what people say, then the places that were added or
// changed; and the way to the whole history. Opening it is looking: the number in the menu goes.
import { useEffect, useState } from "react";
import { useApp, type Comment } from "../data/store";
import { ago } from "../lib/ago";
import { sawAll, useNews } from "../lib/news";
import { nameOf, isVisitor, useRoster } from "../lib/roster";
import { field, useT } from "../i18n";
import { BackBtn } from "./detail/BackBtn";
import { CommentRow } from "./detail/Comments";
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

/** What is new, as it was when this was opened, and what has come since. */
export default function NewsBody() {
  const t = useT();
  const news = useNews();
  const comments = useApp((s) => s.comments);
  const owner = useApp((s) => s.role === "owner");
  useRoster();
  const [shown, setShown] = useState({ comments: [] as Comment[], places: [] as typeof news.places });
  useEffect(() => {
    if (!news.count) return;
    setShown((was) => ({
      comments: [...news.comments, ...was.comments.filter((one) => !news.comments.some(({ id }) => id === one.id))],
      places: [...news.places, ...was.places.filter((one) => !news.places.some(({ id }) => id === one.id))],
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
      {!shown.comments.length && !shown.places.length && (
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
      {shown.places.length > 0 && (
        <section className="block" id="newPlaces">
          <h3>{t("Places added or changed")}</h3>
          <ul className="changed">
            {shown.places.map(({ id, p, who, isNew: added, at }) => {
              const name = isVisitor(who) ? t("The site’s admin") : who;
              return (
                <li key={id}>
                  <button type="button" onClick={() => useApp.getState().openDetail(id)}>
                    <b>
                      <bdi>{field(p, "name")}</bdi>
                    </b>
                    <span className="small">
                      {added ? t("Added by {name}", { name: nameOf(p.by) || name }) : t("Changed by {name}", { name })}{" "}
                      · {ago(at)}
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
