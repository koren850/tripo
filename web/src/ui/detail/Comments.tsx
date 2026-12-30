// What the people on the trip say to each other about a place: short comments, each with a name and a time, in place of one
// text that everybody writes in. Everybody but a viewer writes; each deletes their own, and an owner anyone's.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LIMITS } from "../../../../lib/schema.ts";
import { local } from "../../data/here";
import { useApp, useDraft, type Comment } from "../../data/store";
import { db } from "../../data/sync";
import { ago } from "../../lib/ago";
import { isWide } from "../../lib/layout";
import { isUnseen, sawComments } from "../../lib/news";
import { useNow } from "../../lib/now";
import { personColor } from "../../lib/places";
import { isVisitor, nameOf, useGroup, useMayNote, useMyId, useRoster } from "../../lib/roster";
import { textDir, useT } from "../../i18n";
import { useFieldInView } from "../add/useFieldInView";
import { Icon, named } from "../icons";
import { raiseDrawer } from "./raise";
import { byKeyboard } from "./remove";
import { Words } from "./Words";

const NONE: Comment[] = [];
/** The comments on a place, the oldest first. */
export const useComments = (id: string) => useApp((s) => s.comments.get(id)) || NONE;

/** Whether this person may write comments here. */
export function useMayComment() {
  const canNote = useMayNote();
  const group = useGroup();
  const me = useMyId();
  return canNote && group && !!me && !isVisitor(me);
}

/** One comment: whose, how long ago, and what. isNew: it was not seen before this page was opened. */
export function CommentRow({ one, isNew, onDelete }: { one: Comment; isNew?: boolean; onDelete?: () => void }) {
  // One's own can be brought back; for somebody else's, which an owner may delete, it is asked first.
  const t = useT();
  const me = useMyId();
  const at = useNow(() => ago(one.at));
  const [sure, ask] = useState(false);
  const name = one.by === me ? t("You") : nameOf(one.by) || t("someone no longer here");
  return (
    <li className={isNew ? "fresh" : undefined}>
      <div className="says">
        <span className="achip" style={{ background: personColor(one.by) }}>
          <bdi>{name}</bdi>
        </span>
        <time className="small" dateTime={new Date(one.at).toISOString()}>
          {at}
        </time>
        {isNew && <b className="newtag">{t("New")}</b>}
        {onDelete && sure && (
          <span className="row" key="sure">
            <button type="button" className="btn danger small-btn" onClick={onDelete} autoFocus>
              {t("Delete")}
            </button>
            <button type="button" className="btn small-btn" onClick={() => ask(false)}>
              {t("Keep")}
            </button>
          </span>
        )}
        {onDelete && !sure && (
          <button
            type="button"
            className="bin"
            {...named(t("Delete this comment"))}
            onClick={() => (one.by === me ? onDelete() : ask(true))}
          >
            <Icon n="trash" size={16} />
          </button>
        )}
      </div>
      <Words text={one.text} />
    </li>
  );
}

function remove(one: Comment, said: string, back: string) {
  const byKey = byKeyboard();
  if (!db.removeComment(one)) return;
  if (one.by !== useApp.getState().meId) {
    useApp.getState().toast(said);
    return;
  }
  useApp.setState({
    undo: {
      text: said,
      byKey,
      inPlace: true,
      run: () => {
        const show = byKeyboard();
        useApp.setState({ undo: null });
        if (db.commentAgain(one)) useApp.getState().toast(back);
        if (show) document.getElementById("commentText")?.focus(); // (the button that had the focus is gone)
      },
    },
  });
}

/** The comments on a place, and the field to write one. */
export function Comments({ id }: { id: string }) {
  const t = useT();
  const list = useComments(id);
  const mayWrite = useMayComment();
  const group = useGroup();
  const me = useMyId();
  const owner = useApp((s) => s.role === "owner" && s.status !== "archived");
  useRoster();
  // What was new when the page was opened, or came since, keeps its sign for as long as the page is open.
  const fresh = useRef(new Set<string>());
  for (const one of list) if (isUnseen(one)) fresh.current.add(one.id);
  useEffect(() => sawComments(list), [list]);
  if (!list.length && !mayWrite) return null;
  return (
    <section className="block comments" id="comments">
      <h3>
        {t("Comments")}
        {list.length > 0 && ` (${list.length})`}
      </h3>
      {list.length > 0 && (
        <ul>
          {list.map((one) => (
            <CommentRow
              key={one.id}
              one={one}
              isNew={group && fresh.current.has(one.id)}
              onDelete={
                (mayWrite && one.by === me) || owner
                  ? () => remove(one, t("Comment deleted"), t("The comment is back"))
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {mayWrite && <Write id={id} isFirst={!list.length} />}
    </section>
  );
}

/** The field. What is typed stays on this phone until it is sent. */
function Write({ id, isFirst }: { id: string; isFirst: boolean }) {
  const t = useT();
  const key = `comment.${id}`;
  const [text, setText] = useState(() => local.get(key) || "");
  const [isSent, setSent] = useState(false); // the last one, until the next is begun
  const field = useRef<HTMLTextAreaElement>(null);
  const change = (typed: string) => {
    setSent(false);
    setText(typed);
    local.set(key, typed);
  };
  useDraft(!!text.trim());
  useFieldInView();
  const send = (e: FormEvent | KeyboardEvent) => {
    e.preventDefault();
    const said = text.trim();
    if (!said || !db.comment(id, said)) return;
    const byKey = byKeyboard();
    change("");
    setSent(true);
    if (byKey) field.current?.focus(); // (the button is off now; for a finger the keyboard would come up again)
  };
  return (
    <form className="form saysform" onSubmit={send}>
      <textarea
        id="commentText"
        ref={field}
        aria-label={t("Write a comment")}
        placeholder={isFirst ? t("Say something about this place…") : t("Write a comment…")}
        dir={textDir(text)}
        rows={text ? Math.min(6, Math.max(2, text.split("\n").length)) : 1}
        maxLength={LIMITS.comment}
        value={text}
        onFocus={() => {
          if (!isWide()) raiseDrawer(); // (the keyboard takes the lower half)
        }}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(e);
        }}
      />
      <button type="submit" className="btn primary" id="commentSend" disabled={!text.trim()}>
        {t("Send")}
      </button>
      <span className="sr" role="status">
        {isSent && t("Comment sent")}
      </span>
    </form>
  );
}
