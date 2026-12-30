// What is new for the person here since they last looked: comments they haven't seen, and places that others added or changed.
// Which those are is kept on this phone (tm.<trip>.seen and .looked), so it also works without a connection.
import { useMemo } from "react";
import { local } from "../data/here";
import { useApp, type Comment } from "../data/store";
import { isStay, type Place } from "./places";

/** The part of a comment's id that is its own: enough to know it by. */
const keyOf = ({ id }: Comment) => id.slice(id.lastIndexOf(".") + 1);
const all = () => [...useApp.getState().comments.values()].flat();
const lastChange = () => {
  const { places, brief } = useApp.getState();
  return Math.max(1, brief?.updatedAt || 0, ...[...places.values()].map((p) => p.updatedAt || 0));
};
function keep(seen: Set<string>, looked: number) {
  local.set("seen", JSON.stringify([...seen]));
  local.set("looked", String(looked));
  useApp.setState({ seen, looked });
}

/** At the start, once the trip is there. For who opens it on this phone for the first time nothing is "new": all of it is. */
export function startNews() {
  if (useApp.getState().looked) return;
  const looked = Number(local.get("looked")) || 0;
  let seen: unknown = null;
  try {
    seen = JSON.parse(local.get("seen") || "null");
  } catch {}
  if (looked && Array.isArray(seen)) useApp.setState({ seen: new Set(seen.map(String)), looked });
  else keep(new Set(all().map(keyOf)), lastChange());
}
/** These comments were on the screen. */
export function sawComments(comments: Comment[]) {
  const { seen, looked } = useApp.getState();
  if (!looked || comments.every((one) => seen.has(keyOf(one)))) return;
  if (comments.length) useApp.setState({ toastMsg: null }); // (the message that told of it has done its work)
  const there = new Set([...all(), ...comments].map(keyOf)); // (those that were deleted needn't be remembered)
  keep(new Set([...seen, ...comments.map(keyOf)].filter((key) => there.has(key))), looked);
}
/** "What’s new" was opened: everything in it has been seen. */
export function sawAll() {
  sawComments(all());
  const { seen, looked } = useApp.getState();
  if (looked && lastChange() > looked) keep(seen, lastChange());
}

/** A place that somebody else added or changed. */
export type Changed = { id: string; p: Place; who: string; isNew: boolean; at: number };
/** A place that was added in the app has the time as its order; a smaller number is a place in a list. */
const A_TIME = 1e12;
/** That somebody else changed the trip info. */
export type Info = { who: string; at: number };
/** What the person here hasn't seen yet, the newest first. */
export function useNews(): { comments: Comment[]; places: Changed[]; info: Info | null; count: number } {
  const comments = useApp((s) => s.comments);
  const places = useApp((s) => s.places);
  const brief = useApp((s) => s.brief);
  const seen = useApp((s) => s.seen);
  const looked = useApp((s) => s.looked);
  const me = useApp((s) => s.me);
  const meId = useApp((s) => s.meId);
  return useMemo(() => {
    if (!looked) return { comments: [], places: [], info: null, count: 0 };
    const unread = [...comments]
      .flatMap(([, list]) => list)
      .filter((one) => one.by !== meId && !seen.has(keyOf(one)))
      .sort((a, b) => b.at - a.at);
    const changed = [...places]
      .filter(([, p]) => (p.updatedAt || 0) > looked && !!p.updatedBy && p.updatedBy !== me)
      .map(([id, p]): Changed => ({
        id,
        p,
        who: String(p.updatedBy),
        isNew: !isStay(p) && (p.order || 0) > Math.max(looked, A_TIME) && p.by !== meId,
        at: p.updatedAt!,
      }))
      .sort((a, b) => b.at - a.at);
    const { updatedAt: at = 0, updatedBy: who = "" } = brief || {};
    const info = at > looked && who && who !== me ? { who, at } : null;
    return { comments: unread, places: changed, info, count: unread.length + changed.length + (info ? 1 : 0) };
  }, [comments, places, brief, seen, looked, me, meId]);
}
/** Whether a comment is new to the person here. */
export const isUnseen = (one: Comment) => {
  const { seen, looked, meId } = useApp.getState();
  return !!looked && one.by !== meId && !seen.has(keyOf(one));
};
