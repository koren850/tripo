// What people do with a place, in one row that stays at the top of its page: directions (or its pin, as long as it has
// none), want, been here, share; and under it who said so.
import { useEffect, useRef, type MouseEvent } from "react";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { dirUrl, hasPos, isStay, type Place } from "../../lib/places";
import { isWide, sheetVisible, still } from "../../lib/layout";
import {
  isVisitor,
  nameOf,
  namesOf,
  present,
  useGroup,
  useMayEdit,
  useMayNote,
  useMyId,
  useRoster,
} from "../../lib/roster";
import { beenName, pickName } from "../../lib/picks";
import { sharePlace } from "../../lib/placelink";
import { t, useT } from "../../i18n";
import { Icon } from "../icons";
import { Names } from "./Names";
import { raiseDrawer } from "./raise";

const NOBODY: string[] = [];
const useWants = (id: string) => present(useApp((s) => s.marks.get(id)) || NOBODY);

/** What was switched on answers with its icon. For the click of a button; on: whether it is on now. */
const pop = ({ currentTarget }: MouseEvent, on: boolean) => {
  if (!on || still()) return;
  currentTarget
    .querySelector("svg")
    ?.animate([{ transform: "scale(1)" }, { transform: "scale(1.2)" }, { transform: "scale(1)" }], {
      duration: 240,
      easing: "ease-out",
    });
};

/** Whether the group has been here. A place that is still in the plan leaves the day's list with it, so that says so, and
 *  can be taken back: the button stands beside "Want to go". */
function markBeen(id: string, p: Place, name: string) {
  const text = t("“{name}” is marked as been there, for everyone.", { name });
  const saved = db.patchPlace(id, { done: !p.done });
  const { today, undo } = useApp.getState();
  if (undo?.text === text) useApp.setState({ undo: null }); // (the button itself took it back)
  if (!saved || p.done || !p.day || !today || p.day < today) return;
  const run = () => {
    useApp.setState({ undo: null });
    db.patchPlace(id, { done: false });
  };
  useApp.setState({ undo: { text, byKey: false, inPlace: true, run } });
}

/** So many frames are waited for the form, whose file may have to come first: 10 seconds on most screens. */
const FRAMES = 600;
/** Open the place's form where it asks for the point: by a search, a link, here, or on the map (add/Where.tsx). */
function askForPoint(id: string) {
  useApp.getState().openForm(id);
  let frames = 0;
  const look = () => {
    const { view, formId } = useApp.getState();
    if (view !== "form" || formId !== id) return;
    const search = document.getElementById("f-where");
    if (search) search.focus({ preventScroll: true });
    else if (frames++ < FRAMES) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** Alone on the trip, the star takes the place of "want": the same wish, with nobody to count. */
export function Actions({ id, p, name }: { id: string; p: Place; name: string }) {
  const t = useT();
  const canEdit = useMayEdit();
  const canNote = useMayNote();
  const group = useGroup();
  const me = useMyId();
  const wants = useWants(id);
  const mine = !!me && wants.includes(me);
  const place = !isStay(p);
  const bar = useRef<HTMLDivElement>(null);
  useRoster();
  // A long name on a small phone can push the row below the edge of the half-open sheet. A moment later, because after a
  // search the keyboard is still closing.
  useEffect(() => {
    const timer = setTimeout(() => {
      const row = bar.current;
      const sheet = row?.closest("#sheet");
      if (!row || !sheet || isWide() || useApp.getState().snap !== 1) return;
      const reach = row.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
      if (reach > sheetVisible()) raiseDrawer();
    }, 250);
    return () => clearTimeout(timer);
  }, [id]);
  const onMap = hasPos(p);
  const row = (
    <div className="actbar" ref={bar} role="group" aria-label={t("Actions")}>
      {onMap && (
        <a className="act primary" id="tDir" href={dirUrl(p)} target="_blank" rel="noopener noreferrer">
          <Icon n="nav" />
          <span>{t("Directions")}</span>
        </a>
      )}
      {!onMap && canEdit && (
        <button className="act primary" id="tPin" onClick={() => askForPoint(id)}>
          <Icon n="pin" />
          <span>{t("Add a pin")}</span>
        </button>
      )}
      {place && group && !isVisitor(me) && canNote && (
        <button
          className={`act${mine ? " on" : ""}`}
          id="tWant"
          aria-pressed={mine}
          onClick={(e) => {
            pop(e, !mine);
            db.want(id, !mine);
          }}
        >
          <Icon n="heart" />
          <span>{t("Want to go")}</span>
        </button>
      )}
      {place && !group && canEdit && <Wish id={id} p={p} cls="act" />}
      {place && canNote && (
        <button
          className={`act${p.done ? " on" : ""}`}
          id="tDone"
          aria-pressed={!!p.done}
          onClick={(e) => {
            pop(e, !p.done);
            markBeen(id, p, name);
          }}
        >
          <Icon n="check" />
          <span>{beenName()}</span>
        </button>
      )}
      <button className="act" id="tShare" onClick={() => sharePlace(id, name)}>
        <Icon n="share" />
        <span>{t("Share")}</span>
      </button>
    </div>
  );
  if (onMap || canEdit) return row;
  return (
    <>
      <p className="planned" id="noPin">
        <Icon n="pin" size={16} /> {t("Not on the map yet")}
      </p>
      {row}
    </>
  );
}

/** The star: recommended to the whole group, one for everybody. In a group: by whom. */
export function Wish({ id, p, cls }: { id: string; p: Place; cls: "act" | "btn" }) {
  const t = useT();
  const group = useGroup();
  useRoster();
  const who = cls === "btn" && p.must ? nameOf(p.mustBy) : "";
  return (
    <>
      <button
        className={`${cls}${p.must ? " on" : ""}`}
        id="tMust"
        aria-pressed={!!p.must}
        onClick={(e) => {
          pop(e, !p.must);
          db.patchPlace(id, { must: !p.must });
        }}
      >
        <Icon n="star" size={cls === "btn" ? 18 : undefined} />
        <span>{p.must && group ? t("Recommended") : pickName()}</span>
      </button>
      {who && (
        <span className="small" id="mustBy">
          {t("Recommended by {name}", { name: who })}
        </span>
      )}
    </>
  );
}

/** Who said that the group has been here. */
export function WhoWas({ p }: { p: Place }) {
  const t = useT();
  const group = useGroup();
  useRoster();
  const name = group && p.done ? nameOf(p.doneBy) : "";
  if (!name) return null;
  return (
    <div className="whowants was" id="whoWas">
      <Icon n="check" size={16} />
      <span>{t("“{button}”: marked by {name}", { button: beenName(), name })}</span>
    </div>
  );
}

/** Who wants to go, by name; you first. */
export function WhoWants({ id }: { id: string }) {
  const t = useT();
  const group = useGroup();
  useRoster();
  const me = useMyId();
  const ids = useWants(id);
  if (!group || !ids.length) return null;
  const list = [...(me && ids.includes(me) ? [t("you")] : []), ...namesOf(ids.filter((x) => x !== me))];
  return (
    <div className="whowants" id="whoWants">
      <Icon n="heart" size={16} />
      <Names key={id} list={list} say={(names) => t("Want to go: {names}", { names })} />
    </div>
  );
}
