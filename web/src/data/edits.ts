// The edits a screen can make: `db` puts each into the queue. It shows at once (publish.ts), is stored in outbox.ts, and
// goes to the server when there is a connection (send.ts).
import { checkExtra } from "../../../lib/shared.js";
import { fieldIn, isOriginalIn, t } from "../i18n";
import { catOf, FIELDS, type Place } from "../lib/places";
import type { Data } from "./copy";
import { docOf, memory } from "./memory";
import * as box from "./outbox";
import type { Op, Rejected } from "./outbox";
import { publish } from "./publish";
import { boxChanged, flush, placeNameOf } from "./send";
import { useApp, type Comment } from "./store";

/* ---------- into the queue ---------- */
type Edit = Pick<Op, "kind" | "col" | "id" | "body">;
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

/** Whether the trip takes no edits now, whoever asks; says so. A form asks before it closes, so that nothing typed is lost. */
export function closedNow(): boolean {
  const { status, importing, toast } = useApp.getState();
  if (status === "archived") toast(t("This trip is archived, so nothing can be changed."));
  else if (importing) toast(t("Places are still being brought into this trip, so nothing can be changed yet."));
  else return false;
  return true;
}
/** The version the text of an edit started from; undefined when it changes no guarded text (outbox.ts). A delete that is taken
 *  back keeps it for the edits after it: when the delete is refused, that is what they started from. */
function baseOf(edit: Edit, changed: boolean): number | undefined {
  if (edit.kind === "restore") return docOf(edit.col, edit.id)?.version;
  if (!box.guards(edit).length) return undefined;
  if (changed) return box.CHANGED;
  // The brief starts at version 0; a new place has no version until it is saved (outbox.ts then fills it in).
  return docOf(edit.col, edit.id)?.version ?? (edit.col === "trip" ? 0 : undefined);
}
/** An edit with all that outbox.ts keeps of it: when, by whom, from which version. */
function noted(edit: Edit, changed: boolean) {
  for (const key of Object.keys(edit.body || {})) if (UNSAFE.has(key)) delete edit.body![key];
  const base = baseOf(edit, changed);
  const name = edit.kind === "patch" ? placeNameOf(edit) : undefined;
  return {
    ...edit,
    at: Date.now(),
    who: useApp.getState().meId || undefined,
    ...(name && { name }),
    ...(base === undefined ? {} : { base }),
  };
}
/** changed: someone else has changed the text this edit started from since the person began to write. */
function queue(edit: Edit, changed = false) {
  return queueAll([edit], changed);
}
let storing: Promise<unknown> = Promise.resolve(); // until the last edit is in the queue
/** Several edits at once (an import): one look at the screen and one at the storage for all of them. false: not allowed
 *  now, and said so. */
function queueAll(edits: Edit[], changed = false) {
  if (memory.over) return false;
  if (closedNow()) return false;
  const { role, toast } = useApp.getState();
  if (role === "viewer") {
    toast(t("You can only view this map."));
    return false;
  }
  const ops = edits.map((edit) => noted(edit, changed));
  const shown = new Set<Op>(ops.map((op) => ({ ...op, key: "", op: "" })));
  memory.adding = [...memory.adding, ...shown];
  memory.waiting = [...memory.waiting, ...shown];
  publish(); // on screen at once; stored right after
  const stored = (ops.length === 1 ? box.add(ops[0]) : box.addAll(ops)).then(() => {
    memory.adding = memory.adding.filter((op) => !shown.has(op));
    return boxChanged();
  });
  storing = stored.catch(() => {});
  stored.then(flush).catch(() => {});
  return true;
}

/* ---------- "Saved" ---------- */
/** So long "Saved" waits for the server; after that the badge says "Saving…" (QUIET_MS in ui/frame/SyncBadge.tsx). */
const SENT_WITHIN = 1000;
/** When every edit has been sent, or that time is over. */
const sentSoon = () =>
  new Promise<void>((done) => {
    const look = () => {
      if (navigator.onLine && useApp.getState().pending) return;
      stop();
      clearTimeout(timer);
      done();
    };
    const stop = useApp.subscribe(look);
    const timer = setTimeout(() => {
      stop();
      done();
    }, SENT_WITHIN);
    look();
  });
/** After an edit: say where it is. text: when the server has it. What this phone could not keep is not saved at all, and
 *  the badge says so; a refusal has words of its own. */
export async function saySaved(text = t("Saved")) {
  const refused = new Set(useApp.getState().rejected.map((r) => r.key));
  await storing;
  await sentSoon();
  const { pending, unkept, rejected, toast } = useApp.getState();
  if (unkept) useApp.setState({ toastMsg: null }); // (nor may the "Saved" of an edit before it stand there now)
  if (memory.over || unkept || rejected.some((r) => !refused.has(r.key))) return;
  if (!pending) return toast(text);
  toast(
    navigator.onLine
      ? t("Saved on this device") // (the server is slow: it is on its way)
      : t("Saved on this device. The others get it when you’re online again."),
  );
}

/* ---------- a place's form ---------- */
/** The place as it was when its form was opened. If its notes look different by the time the form is saved, someone
 *  else wrote them meanwhile, and saving must not take theirs away unseen. */
let opened: { id: string; place: Place | undefined } | null = null;
useApp.subscribe((s, was) => {
  if (s.view === was.view && s.formId === was.formId) return;
  opened = s.view === "form" && s.formId ? { id: s.formId, place: s.places.get(s.formId) } : null;
});
/** seen: the place as it was when the edit began, if that was before this form was opened (a kept draft). */
function patchPlace(id: string, body: Data, seen?: Place) {
  const edit = { kind: "patch" as const, col: "places", id, body };
  publish(); // what is on screen, up to date
  const now = useApp.getState().places.get(id);
  const from = seen ?? (opened?.id === id ? opened.place : now);
  const changed = box
    .guards(edit)
    .some((code) => box.guardedText(edit, from, code) !== box.guardedText(edit, now, code));
  return queue(edit, changed);
}

/** What was refused because the trip's settings had changed, as they allow it now; sent as it was, it would be refused for ever.
 *  A category that is gone becomes the first one, where its other places are shown; values of fields that are gone go. */
function mended({ col, error, body }: Rejected): Data | undefined {
  if (col !== "places" || error !== "invalid_field" || !body) return;
  const { cat, extra } = body;
  const fits = ([key, value]: [string, unknown]) => !checkExtra({ [key]: value }, FIELDS);
  return {
    ...body,
    ...(typeof cat === "string" && cat !== "trip" ? { cat: catOf(cat) } : {}),
    ...(extra && typeof extra === "object" ? { extra: Object.fromEntries(Object.entries(extra).filter(fits)) } : {}),
  };
}

/** Every edit of a document that a screen can make. It shows at once and is sent when there is a connection. */
export const db = {
  patchPlace,
  createPlace: (id: string, body: Data) => queue({ kind: "create", col: "places", id, body }),
  deletePlace: (id: string) => queue({ kind: "delete", col: "places", id }),
  /** An import, and taking one back. */
  createPlaces: (list: [string, Data][]) =>
    queueAll(list.map(([id, body]) => ({ kind: "create", col: "places", id, body }))),
  deletePlaces: (ids: string[]) => queueAll(ids.map((id) => ({ kind: "delete", col: "places", id }))),
  /** Take back a delete. Before it is sent it simply isn't; afterwards the place comes back from the history (this phone
   *  has only one language of it), which waits in the outbox like any edit, so a bad connection only delays it. place: as
   *  it was, to show it at once. Answers whether it is on the map again. */
  undoDelete: async (id: string, place: Place): Promise<boolean> => {
    if (await box.cancelDelete("places", id)) {
      await boxChanged();
      return true;
    }
    // A place that never reached the server has no history: it is simply made again.
    queue({ kind: docOf("places", id) ? "restore" : "create", col: "places", id, body: { ...place } });
    return useApp.getState().places.has(id);
  },
  /** "I want to go here", for the person signed in. */
  want: (placeId: string, on: boolean) => {
    const { meId } = useApp.getState();
    if (!meId) return;
    const id = `${placeId}.${meId}`;
    if (on) queue({ kind: "set", col: "marks", id, body: { want: true } });
    else queue({ kind: "delete", col: "marks", id });
  },
  /** Say something about a place. false: not allowed now, and said so. */
  comment: (placeId: string, text: string) => {
    const { meId } = useApp.getState();
    if (!meId) return false;
    const key = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    return queue({ kind: "set", col: "comments", id: `${placeId}.${meId}.${key}`, body: { text, at: Date.now() } });
  },
  removeComment: ({ id }: Comment) => queue({ kind: "delete", col: "comments", id }),
  /** Take that back. (Only for one's own: nobody writes in the name of somebody else.) */
  commentAgain: ({ id, text, at }: Comment) => queue({ kind: "set", col: "comments", id, body: { text, at } }),
  /** code: the language, when it is a translation that was edited. was: the text as it was when editing started; if someone
   *  else has changed it since, theirs is not overwritten. false: not allowed (any more), and said so. */
  setBrief: (text: string, code: string | null, was: string) => {
    publish();
    const brief = useApp.getState().brief as Data | null;
    const now = fieldIn(brief, "text", code || "en");
    const body = {
      ...(code && { tr: { [code]: { text } } }),
      ...((!code || isOriginalIn(brief, "text", code)) && { text }),
    };
    return queue({ kind: "patch", col: "trip", id: "brief", body }, was !== now);
  },
  /* The "Not saved" list */
  /** body: in place of what was refused. */
  retry: (key: string, body?: Data) => {
    const { rejected, meId } = useApp.getState();
    const refused = rejected.find((r) => r.key === key);
    box
      .retry(key, meId || undefined, body ?? (refused && mended(refused)))
      .then(boxChanged)
      .then(flush)
      .catch(() => {});
  },
  discard: (key: string) => {
    box
      .discard(key)
      .then(boxChanged)
      .catch(() => {});
  },
};

/* ---------- the trip's settings, as stored ---------- */
/** The trip's settings (doc trip/config), for the owner's settings screen. */
export const rawTripConfig = (): Data => rawTripDoc().data;
/** …with their version, which a save sends along. */
export const rawTripDoc = (): { data: Data; version: number } => {
  const doc = docOf("trip", "config");
  return { data: { ...doc?.data }, version: doc?.version ?? 0 };
};
