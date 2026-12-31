// The app's state (Zustand): the trip's data as the sync engine publishes it (places, brief, settings, languages), who is
// signed in, the open screen, search, filters and per-phone preferences. Components read it with useApp(selector).
import { useEffect } from "react";
import { create } from "zustand";
import { holdDraft } from "../lib/editing";
import { QUICK, type Place } from "../lib/places";
import { parseCommentId } from "../../../lib/schema.ts";
import { DEFAULT_CFG, type TripCfg } from "../lib/trip";
import { EN, t, tk, tn, type LangInfo } from "../i18n";
import type { Rejected } from "./outbox";
import { local } from "./here";
import { SNAP, isWide, leastForPlace } from "../lib/layout";

/** The filters: who it's for, the day it is planned for (YYYY-MM-DD; "": any), and each QUICK filter that is on (keys from
 *  QUICK: built-in and the trip's own). */
export type Filters = { who: string; day: string; [quick: string]: string | boolean };
/** No filter is on. */
export const NO_FILTERS: Filters = { who: "", day: "" };
/** How many filters are on. (open: "Open now", lib/now.ts) */
export const filterCount = (f: Filters) => +!!f.who + +!!f.day + +!!f.open + QUICK.filter((q) => f[q.key]).length;
/** The screens in the drawer. */
export type View = "list" | "detail" | "form" | "trip" | "activity" | "people" | "admin" | "meet" | "news";
/** What somebody said about a place (docs comments/<place>.<person>.<key>). at: when it was written. */
export type Comment = { id: string; place: string; by: string; text: string; at: number };
/** A "meet here" pin (docs meet/<personId>): one per person, gone after `until`. */
export type Meet = { id: string; by: string; lat: number; lng: number; note?: string; at: number; until: number };
/** near: by distance · rating: by stars · want: by how many people want to go. */
export type Sort = "near" | "rating" | "want";
/** The owner's settings: the list of rows ("menu"), or one of its screens (ui/AdminView.tsx). */
export type AdminTab =
  | "menu"
  | "trip"
  | "cover"
  | "area"
  | "look"
  | "cats"
  | "langs"
  | "people"
  | "online"
  | "history"
  | "stats"
  | "export"
  | "places"
  | "import"
  | "raw"
  | "danger"
  | "about";
/** Someone on the trip. Places, marks and pins hold ids; names come from here. */
export type Member = { id: string; name: string; owner?: boolean };

/** What Back can lead to: the list, the list with a search open, or a screen. */
type Layer = "search" | View;
/** Where the drawer stood (SNAP) when each of them was left. */
type Heights = Partial<Record<Layer, number>>;

type State = {
  // data (written by the sync engine: publish.ts, sync.ts, send.ts, live.ts)
  places: Map<string, Place>;
  brief: { text?: string; updatedAt?: number; updatedBy?: string } | null;
  trip: TripCfg; // trip settings (doc trip/config)
  marks: Map<string, string[]>; // who wants to go: place id → person ids
  comments: Map<string, Comment[]>; // what people say about a place: place id → the oldest first
  seen: Set<string>; // …and which of it was seen on this phone (lib/news.ts)
  looked: number; // the last change of a place that was there when "What’s new" was last open; 0: not known yet
  roster: Member[]; // the people of the trip now (without removed ones and assistants)
  assistant: boolean; // an assistant is connected to the trip
  me: string | null; // the name of the person signed in here
  meId: string | null; // …and their id
  role: string; // owner | editor | member | viewer; "": not known yet
  passkey: "create" | "confirm" | null; // what an owner has to do before they can act as one
  was: string | null; // the admin manages the trip on this device: whose it is otherwise. null: nobody's, or they don't
  status: "active" | "archived";
  importing: boolean; // a file or copy is being brought in, or that stopped half-way: the server refuses edits
  meets: Meet[]; // "meet here" pins (expired ones are hidden where shown)
  meetSel: string | null; // the meet pin open in the meet screen (null: share a new one)
  onlineDevices: string[]; // session ids connected right now (only known while a screen shows people)
  mySession: string | null;
  lang: string; // UI and content language ("en" or one of the trip's languages)
  langs: LangInfo[]; // languages this trip offers (English + docs i18n/<code>)
  dictTick: number; // bumps when the current dictionary changes (re-render)
  homeId: string | null; // the viewer's own stay
  today: string; // YYYY-MM-DD, by the trip's clock
  peopleTick: number; // bumps when people/devices change
  loaded: boolean;
  signedOut: boolean;
  removed: boolean; // …and not by this person here: an owner did it, or the sign-in ran out
  deleted: boolean; // the trip was deleted: this phone's copy is gone too
  gone: string; // what the trip was called, once the person is signed out of it
  error: string | null;
  pending: number; // edits waiting to be sent
  unkept: boolean; // this phone could not store them (full, or not allowed): they are gone when the page is closed
  rejected: Rejected[]; // edits the server refused ("Not saved"), until retried or discarded
  deletedBy: Record<string, string>; // who deleted a place while this page was open: place id → name
  live: boolean;
  lost: boolean; // it is not live because a connection failed or ended; false while the first one is being made
  online: string[]; // person ids
  lastSync: number;
  // ui
  view: View;
  sel: string | null; // selected place
  formId: string | null; // place being edited (null = new)
  formCat: string; // the category a new place starts with ("": that of the open list)
  formName: string; // …and the name it starts with, from a search that found nothing
  added: string | null; // the place that was just added here: its page offers to add another
  heights: Heights; // how high the drawer stood on what was left, for Back
  cat: string;
  sub: string; // sub-category within cat ("" = all)
  filters: Filters; // quick filters across categories
  filtersOpen: boolean;
  sort: Sort;
  q: string;
  searching: boolean;
  menuOpen: boolean; // the ⋯ menu (ui/list/TripMenu.tsx)
  hideDone: boolean;
  hideClaude: boolean;
  hintOff: boolean;
  meetsOpen: boolean; // several meeting points stand in the list one by one, not in one line
  doneOpen: boolean; // the list shows the done places at its end
  rightsOff: string; // what one may do was read, as this role (ui/people/Rights.tsx)
  startOff: boolean; // the first steps of a new trip were closed (ui/home/Checklist.tsx)
  snap: number; // where the drawer stands: SNAP in lib/layout.ts
  picking: ((ll: { lat: number; lng: number }) => void) | null;
  fitTick: number; // bump to make the map fit the visible places
  actDoc: string | null; // activity view filtered to one place
  adminTab: AdminTab; // the owner's settings: which screen
  cameBy: "menu" | "list"; // where that screen was opened from, for Back: the settings' own list, the trip's list
  steps: number; // how many things lie over the screen or inside it that Back closes first (lib/nav.ts)
  unsaved: boolean; // the open screen holds something typed that is kept nowhere: leaving it asks (lib/unsaved.ts)
  leaving: (() => void) | null; // where to, once the person has agreed to lose them (ui/Leaving.tsx asks)
  actKind: string; // History filter: "" (all) | access | deleted | places | settings
  secUnseen: number; // refused sign-ins the owner hasn't looked at yet (badge on the admin button)
  toastMsg: string | null;
  noteTyped: boolean; // a note is being written on the open place's page, and not saved yet
  /** What can be taken back with one tap. inPlace: the screen it was done on is still there, and keeps the focus. */
  undo: { text: string; byKey: boolean; inPlace?: boolean; run: () => void } | null;
  // actions
  /** ofOthers: it only tells what somebody else did. */
  toast: (t: string, ofOthers?: boolean) => void;
  openDetail: (id: string) => void;
  openForm: (id: string | null, cat?: string, name?: string) => void;
  closeForm: (id: string) => void;
  setView: (v: View) => void;
  openHistory: (id: string) => void;
  openAdmin: (tab?: AdminTab, cameBy?: State["cameBy"]) => void;
  /** asked: the id of the person whose row is to be open. */
  openPeople: (asked?: string) => void;
  personAsked: string | null;
  openMeet: (id: string | null) => void;
  toggleFilters: () => void;
  back: () => void;
  setCat: (c: string) => void;
  setSub: (s: string) => void;
  openCat: (c: string, sub: string) => void;
  setFilters: (f: Record<string, string | boolean>) => void;
  openDay: (day: string) => void;
  openSearch: () => void;
  setQ: (q: string) => void;
  closeSearch: () => void;
  setSnap: (n: number) => void;
  expand: (n: number) => void;
  /** Someone changed a document just now: say so. */
  onRemote: (m: { col: string; id: string; by: string; action: string; data: Place | null; byId?: string }) => void;
};

/** What a toast says about someone else's change of a place; any other change is an update. */
const CHANGED: Record<string, string> = {
  create: tk("{who} added {name}"),
  delete: tk("{who} deleted {name}"),
  restore: tk("{who} restored {name}"),
};
/** …unless this phone sees that it was only the tick, or only the notes. was: the place as it is on the screen. */
function whatChanged(was: Place | undefined, now: Place | null, lang: string) {
  const flat = (place: Place) => {
    const { tr, updatedAt: _, updatedBy: __, mustBy: ___, doneBy: ____, ...rest } = place;
    return { ...rest, notes: tr?.[lang]?.notes ?? rest.notes } as Record<string, unknown>;
  };
  const [a, b] = [was, now].map((place) => (place ? flat(place) : {}));
  const fields = Object.keys({ ...a, ...b }).filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
  if (was && fields.length === 1 && b.done && fields[0] === "done") return tk("{who} marked: we’ve been to {name}");
  if (was && fields.length === 1 && b.notes && fields[0] === "notes") return tk("{who} wrote a note on {name}");
  return tk("{who} updated {name}");
}
/** Screens that need the whole drawer. */
const FULL: View[] = ["trip", "activity", "people", "admin", "meet", "news"];

/* How high the drawer stands. Whatever is opened over something else may move the drawer: a form needs all of it, a place
   half. So its height is written down when something is left (keepHeight), and Back puts it there again (heightOf), however the
   drawer was moved in between. This is the one place for it: the search, a place, the form and every other screen. */
/** The list, as it is now: with its search open or without. */
const listLayer = (s: State): Layer => (s.searching ? "search" : "list");
const layerOf = (s: State): Layer => (s.view === "list" ? listLayer(s) : s.view);
/** To go in the change that opens something else. */
const keepHeight = (s: State): Pick<State, "heights"> => ({ heights: { ...s.heights, [layerOf(s)]: s.snap } });
const heightOf = (s: State, layer: Layer) => s.heights[layer] ?? s.snap;
/** What the form was opened from: the place it changes, or for a new one the list. */
const underForm = (s: State): Layer => (s.formId ? "detail" : listLayer(s));
/** How high the drawer stood before the form came up. */
export const heightBeforeForm = (s: State) => heightOf(s, underForm(s));
/** The change that leads back to the list, as it was left. */
export const listAgain = (s: State): Partial<State> => ({
  view: "list",
  sel: null,
  picking: null,
  snap: s.view === "list" ? s.snap : heightOf(s, listLayer(s)),
});

let toastTimer: number | undefined;
/** Until when a message to this person stands (what they did, or what they may do now). News of others don't push it away:
 *  they are in "What’s new" too. */
let mineUntil = 0;
/** What others do is told at most this often: in a large group the messages would flicker past unread, and each costs a slow
 *  phone more than the change itself. The last one of a moment is told. */
const OTHERS_MS = 1000;
let othersUntil = 0;
let heldToast: number | undefined;
/** How long a message stays: long enough to read it, at least 4 and at most 10 seconds. */
export const toastTime = (text: string) => Math.min(10_000, Math.max(4000, 1500 + 70 * text.length));
// Many changes by one author in a row (an assistant filling the map) become one counting toast, not a flood.
const BURST_MS = 8000;
let burst = { by: "", n: 0, at: 0 };
/** The app's one store. In a component: useApp((s) => s.places); elsewhere: useApp.getState(). */
export const useApp = create<State>((set, get) => {
  /** Go somewhere else, unless that would lose something that is kept nowhere (settings, the trip info): then ask first. */
  const leave = (go: () => void) => {
    if (get().unsaved) set({ leaving: go });
    else go();
  };
  /** Go to the list to see what it holds now; the map shows the same places. change: what is different. */
  const showResults = (change: (s: State) => Partial<State>) =>
    leave(() =>
      set((s) => ({
        ...(s.view === "list" ? {} : { snap: Math.max(SNAP.half, heightOf(s, listLayer(s))) }),
        ...change(s),
        view: "list",
        sel: null,
        fitTick: s.fitTick + 1,
      })),
    );
  /** How high the drawer has to stand to show a place. */
  const placeSnap = (s: State) => {
    // On a phone the results of a search fill the screen. A place that is opened from them leaves room for its pin.
    const fromResults = s.view === "list" && s.searching && !!s.q && !isWide();
    return Math.max(fromResults ? SNAP.half : s.snap, leastForPlace());
  };
  /* The search on a phone. While the field is empty the drawer is half open: the ideas under the field show above it. As
     soon as something is typed it is full, because the keyboard covers its lower half. Closing the search puts it back.
     (Beside the panel of a wide screen nothing of this is needed.) */
  const typingSnap = (s: State, q: string) => {
    if (isWide()) return Math.max(s.snap, SNAP.half);
    return q.trim() ? SNAP.full : SNAP.half;
  };
  const afterSearch = (s: State) => (s.view === "list" && !isWide() ? heightOf(s, "list") : s.snap);

  /* Where Back leads. Each of these closes one thing. */
  /** In the list: what lies on top of it, one after the other (see inside). */
  const backInList = () => {
    const { menuOpen, searching, closeSearch } = get();
    if (menuOpen) set({ menuOpen: false });
    else if (searching) closeSearch();
    else set({ filtersOpen: false });
  };
  /** From the form: to the place it changes, or from a new place to the list. */
  const backFromForm = () => {
    const { formId, closeForm } = get();
    if (formId) closeForm(formId);
    else set(listAgain);
  };
  /** From the history of one thing: to that thing. From all of it, or when the place is gone: to the list. */
  const backFromHistory = () => {
    const { actDoc, places } = get();
    if (actDoc === "brief") set({ view: "trip", actDoc: null });
    else if (actDoc && places.has(actDoc))
      set((s) => ({ view: "detail", sel: actDoc, actDoc: null, snap: heightOf(s, "detail") }));
    else backToList();
  };
  /** From People and from a screen of the settings: to where it was opened from. */
  const backToOpener = () => {
    const { cameBy, view } = get();
    leave(() => {
      if (cameBy === "list" || view === "people") set((s) => ({ ...listAgain(s), actDoc: null }));
      else set({ adminTab: "menu", actDoc: null });
    });
  };
  const backToList = () => leave(() => set(listAgain));

  return {
    places: new Map(),
    brief: null,
    trip: DEFAULT_CFG,
    marks: new Map(),
    comments: new Map(),
    seen: new Set(),
    looked: 0,
    roster: [],
    assistant: false,
    me: null,
    meId: null,
    role: "",
    passkey: null,
    was: null,
    status: "active",
    importing: false,
    meets: [],
    meetSel: null,
    onlineDevices: [],
    mySession: null,
    lang: "en",
    langs: [EN],
    dictTick: 0,
    homeId: null,
    today: "",
    peopleTick: 0,
    loaded: false,
    signedOut: false,
    removed: false,
    deleted: false,
    gone: "",
    error: null,
    pending: 0,
    unkept: false,
    deletedBy: {},
    rejected: [],
    live: false,
    lost: false,
    online: [],
    lastSync: 0,
    view: "list",
    sel: null,
    formId: null,
    formCat: "",
    formName: "",
    added: null,
    heights: {},
    menuOpen: false,
    cameBy: "menu",
    cat: "all",
    sub: "",
    filters: NO_FILTERS,
    filtersOpen: false,
    sort: "near",
    q: "",
    searching: false,
    hideDone: false,
    hideClaude: false,
    hintOff: false,
    rightsOff: "",
    startOff: false,
    meetsOpen: false,
    doneOpen: false,
    snap: SNAP.half,
    picking: null,
    fitTick: 0,
    actDoc: null,
    adminTab: "menu",
    steps: 0,
    unsaved: false,
    leaving: null,
    actKind: "",
    secUnseen: 0,
    personAsked: null,
    toastMsg: null,
    noteTyped: false,
    undo: null,

    toast: (t, ofOthers = false) => {
      const now = Date.now();
      if (ofOthers && get().toastMsg && now < mineUntil) return;
      clearTimeout(heldToast);
      if (ofOthers && get().toastMsg && now < othersUntil) {
        heldToast = window.setTimeout(() => get().toast(t, true), othersUntil - now);
        return;
      }
      if (ofOthers) othersUntil = now + OTHERS_MS;
      else mineUntil = now + toastTime(t);
      clearTimeout(toastTimer);
      set({ toastMsg: t });
      toastTimer = window.setTimeout(() => set({ toastMsg: null }), toastTime(t));
    },
    openDetail: (id) => leave(() => set((s) => ({ ...keepHeight(s), sel: id, view: "detail", snap: placeSnap(s) }))),
    openForm: (id, cat = "", name = "") =>
      leave(() =>
        set((s) => ({
          ...keepHeight(s),
          view: "form",
          formId: id,
          formCat: cat,
          formName: name,
          sel: id,
          snap: SNAP.full,
        })),
      ),
    closeForm: (id) =>
      set((s) => ({ view: "detail", sel: id, picking: null, snap: Math.max(heightBeforeForm(s), leastForPlace()) })),
    openHistory: (id) => leave(() => set((s) => ({ ...keepHeight(s), view: "activity", actDoc: id, snap: SNAP.full }))),
    openAdmin: (tab, cameBy = "menu") =>
      leave(() =>
        set((s) => ({
          ...keepHeight(s),
          view: "admin",
          adminTab: tab || "menu",
          cameBy,
          actDoc: null,
          sel: null,
          snap: SNAP.full,
        })),
      ),
    openPeople: (asked) => {
      set({ personAsked: asked || null });
      if (get().role === "owner") get().openAdmin("people", "list");
      else get().setView("people");
    },
    // (an open point is little text and its pin; the form to share one needs the room)
    openMeet: (id) =>
      leave(() =>
        set((s) => ({
          ...keepHeight(s),
          view: "meet",
          meetSel: id,
          sel: null,
          snap: id ? leastForPlace() : SNAP.full,
        })),
      ),
    setView: (view) =>
      leave(() =>
        set((s) => ({
          ...(view === "list" ? listAgain(s) : keepHeight(s)),
          view,
          actDoc: null,
          ...(FULL.includes(view) ? { snap: SNAP.full, sel: null } : {}),
        })),
      ),
    back: () => {
      const { view, adminTab, leaving } = get();
      if (leaving)
        set({ leaving: null }); // the question is on top: Back is "Stay here"
      else if (view === "list") backInList();
      else if (view === "form") backFromForm();
      else if (view === "activity") backFromHistory();
      else if (view === "people" || (view === "admin" && adminTab !== "menu")) backToOpener();
      else backToList();
    },
    setCat: (c) => showResults((s) => ({ cat: s.cat === c && c !== "all" ? "all" : c, sub: "" })),
    setSub: (sub) => showResults((s) => ({ sub: s.sub === sub ? "" : sub })),
    openCat: (cat, sub) =>
      showResults((s) => ({ cat, sub, q: "", searching: false, snap: isWide() ? s.snap : SNAP.half })), // found by the search
    setFilters: (f) => showResults((s) => ({ filters: { ...s.filters, ...f } })),
    openDay: (day) =>
      showResults(() => ({ cat: "all", sub: "", q: "", searching: false, filters: { ...NO_FILTERS, day } })), // all of it
    toggleFilters: () =>
      leave(() =>
        set((s) => ({
          filtersOpen: !s.filtersOpen || s.view !== "list",
          view: "list",
          sel: null,
          snap: Math.max(s.snap, SNAP.half),
        })),
      ),
    openSearch: () =>
      set((s) => ({
        // (a search that is over has nothing to say about this one)
        ...(s.searching ? {} : { heights: { ...keepHeight(s).heights, search: undefined } }),
        searching: true,
        snap: SNAP.half,
      })),
    setQ: (q) =>
      leave(() =>
        set((s) => ({
          q,
          view: "list",
          sel: s.view === "list" ? s.sel : null,
          snap: typingSnap(s, q),
        })),
      ),
    closeSearch: () => set((s) => ({ q: "", searching: false, snap: afterSearch(s) })),
    setSnap: (snap) => set({ snap }),
    expand: (n) => set((s) => ({ snap: Math.max(s.snap, Math.min(n, SNAP.full)) })),
    onRemote: (m) => {
      const mine = m.byId ? m.byId === get().meId : m.by === get().me;
      if (m.by && !mine && m.col === "meet" && m.action !== "delete") {
        get().toast(t("{who} shared where to meet", { who: m.by }), true);
        return;
      }
      if (m.by && !mine && m.col === "comments" && m.action === "create") {
        const on = get().places.get(parseCommentId(m.id)?.placeId || "") as Record<string, any> | undefined;
        const said = String((m.data as Record<string, unknown> | null)?.text || "");
        const text = said.length > 80 ? `${said.slice(0, 78).trim()}…` : said;
        const name = on?.tr?.[get().lang]?.name || on?.name;
        if (name) get().toast(t("{who} on {name}: {text}", { who: m.by, name, text }), true);
        return;
      }
      if (!m.by || mine || m.col !== "places") return;
      // (a deletion comes without the place: what it was called is still on the screen)
      const place = (m.data ?? get().places.get(m.id)) as Record<string, any> | undefined;
      if (m.action === "delete") set((s) => ({ deletedBy: { ...s.deletedBy, [m.id]: m.by } }));
      const name = place?.tr?.[get().lang]?.name || place?.name || t("a place");
      const now = Date.now();
      burst = { by: m.by, n: burst.by === m.by && now - burst.at < BURST_MS ? burst.n + 1 : 1, at: now };
      const text = Object.hasOwn(CHANGED, m.action)
        ? CHANGED[m.action]
        : whatChanged(get().places.get(m.id), m.data, get().lang);
      const isOpen = m.action === "delete" && get().sel === m.id; // (the page closes: say why)
      get().toast(
        burst.n > 1 && !isOpen
          ? tn(burst.n, "{who} made {n} change", "{who} made {n} changes", { who: m.by })
          : t(text, { who: m.by, name }),
        !isOpen,
      );
      if (m.action !== "delete" || get().sel !== m.id || get().view === "form") return;
      if (get().noteTyped)
        get().openForm(m.id); // (which keeps the words, and offers to add the place again)
      else set(listAgain);
    },
  };
});

/** Whether Back has something to close: a screen, or what lies on top of the list. */
export const inside = (s: State) => s.view !== "list" || s.steps > 0 || s.menuOpen || s.searching || s.filtersOpen;

/** This screen holds changes that are not saved yet (see lib/editing.ts). */
export function useDraft(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const release = holdDraft();
    return () => {
      release();
      useApp.setState({}); // tells who waits for it (sw-register.ts)
    };
  }, [unsaved]);
}

/* "How it works" is for the person, not for each of their trips: closed once, it stays closed on this phone. (Until 2026 it
   was noted for each trip, as hint1: any of those counts.) */
const HINT = "tm.hint";
const knowsHint = () => {
  try {
    return !!localStorage.getItem(HINT) || Object.keys(localStorage).some((key) => /^tm\.[^.]+\.hint1$/.test(key));
  } catch {
    return false;
  }
};
const SORTS: Sort[] = ["near", "rating", "want"];
/** This phone's settings for the open trip (once it is known which one that is). */
export const loadPrefs = () =>
  useApp.setState({
    sort: SORTS.find((x) => x === local.get("sort")) || "near",
    hideClaude: local.get("hideClaude") === "1",
    hintOff: knowsHint(),
    rightsOff: local.get("rights") || "",
    assistant: local.get("assistant") === "1",
  });
/** Change one of this phone's preferences, and remember it. */
export const prefs = {
  hideClaude: (v: boolean) => {
    local.set("hideClaude", v ? "1" : "0");
    useApp.setState({ hideClaude: v });
  },
  sort: (v: Sort) => {
    local.set("sort", v);
    useApp.setState({ sort: v });
  },
  rightsOff: (role: string) => {
    local.set("rights", role);
    useApp.setState({ rightsOff: role });
  },
  hintOff: () => {
    try {
      localStorage.setItem(HINT, "1");
    } catch {}
    useApp.setState({ hintOff: true });
  },
};
