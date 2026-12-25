// What people do with a place, in one row that stays at the top of its page: directions, want, done, share.
import { useEffect, useRef } from "react";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { dirUrl, gmapsUrl, hasPos, isStay, type Place } from "../../lib/places";
import { isWide, sheetVisible } from "../../lib/layout";
import { isVisitor, namesOf, present, useGroup, useMayEdit, useMayNote, useMyId, useRoster } from "../../lib/roster";
import { sharePlace } from "../../lib/placelink";
import { useT } from "../../i18n";
import { Icon } from "../icons";
import { Names } from "./Names";
import { raiseDrawer } from "./raise";

const NOBODY: string[] = [];
const useWants = (id: string) => present(useApp((s) => s.marks.get(id)) || NOBODY);

/** Alone on the trip, the star of the wishlist takes the place of "want": the same wish, with nobody to count. */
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
  return (
    <div className="actbar" ref={bar} role="group" aria-label={t("Actions")}>
      <a
        className="act primary"
        id="tDir"
        href={hasPos(p) ? dirUrl(p) : gmapsUrl(p)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon n="nav" />
        <span>{t("Directions")}</span>
      </a>
      {place && group && !isVisitor(me) && canNote && (
        <button className={`act${mine ? " on" : ""}`} id="tWant" aria-pressed={mine} onClick={() => db.want(id, !mine)}>
          <Icon n="heart" />
          <span>{t("Want to go")}</span>
        </button>
      )}
      {place && !group && canEdit && <Wish id={id} p={p} cls="act" />}
      {place && canNote && (
        <button className={`act${p.done ? " on" : ""}`} id="tDone" onClick={() => db.patchPlace(id, { done: !p.done })}>
          <Icon n="check" />
          <span>{p.done ? t("Done") : t("Mark done")}</span>
        </button>
      )}
      <button className="act" id="tShare" onClick={() => sharePlace(id, name)}>
        <Icon n="share" />
        <span>{t("Share")}</span>
      </button>
    </div>
  );
}

/** The trip's wishlist, one for everybody. */
export function Wish({ id, p, cls }: { id: string; p: Place; cls: "act" | "btn" }) {
  const t = useT();
  return (
    <button className={`${cls}${p.must ? " on" : ""}`} id="tMust" onClick={() => db.patchPlace(id, { must: !p.must })}>
      <Icon n="star" size={cls === "btn" ? 18 : undefined} />
      <span>{p.must ? t("On wishlist") : t("Wishlist")}</span>
    </button>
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
