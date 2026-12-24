// Activity: every change by anyone (people and assistants), newest first, with what changed; any earlier version of a
// place or the brief can be brought back. Entries hold person ids: people have the name they have now, and someone who is
// not here any more the one written down at the time.
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSISTANT_COLOR, personColor, photosSaid } from "../lib/places";
import { own } from "../lib/own";
import { mayEdit, nameOf, useRoster } from "../lib/roster";
import { TRIP } from "../lib/trip";
import { useApp } from "../data/store";
import { fetchActivity, people, restoreEntry, markSecuritySeen, type Entry as SyncEntry } from "../data/sync";
import { BackBtn } from "./views";
import { Icon } from "./icons";
import { field, locale, names, useT, t as tt, tk, tn } from "../i18n";

type Entry = SyncEntry & { who_id?: string | null };
const LABEL: Record<string, string> = {
  device: tk("device"),
  role: tk("access"),
  must: tk("★ wishlist"),
  done: tk("✓ done"),
  fav: tk("♥ favourite"),
  booked: tk("booked"),
  img: tk("photo"),
  text: tk("text"),
  restoredFrom: tk("restored from"),
  name: tk("name"),
  about: tk("description"),
  tips: tk("tips"),
  hours: tk("hours"),
  notes: tk("notes"),
  address: tk("address"),
  cat: tk("category"),
  tags: tk("keywords"),
  guests: tk("who stays here"),
  tr: tk("translations"),
  lang: tk("language"),
  max_devices: tk("devices allowed"),
  links: tk("links"),
  for: tk("good for"),
  sub: tk("sub-category"),
  book: tk("book ahead"),
  bookHow: tk("how to book"),
  bookUrl: tk("booking link"),
  imgs: tk("more photos"),
  credits: tk("photo credits"),
  extra: tk("details"),
  from: tk("check-in"),
  to: tk("check-out"),
  gmaps: tk("map link"),
  lat: tk("position"),
  lng: tk("position"),
  day: tk("Day"),
  time: tk("Time"),
  bookRef: tk("Booking reference"),
  stayType: tk("Type"),
  veg: tk("For vegetarians"),
  crowd: tk("How crowded"),
  open: tk("Hours"),
  devices: tk("devices signed out"),
};
const fmt = (v: unknown) => {
  if (v === null || v === undefined || v === "") return <i>{tt("empty")}</i>;
  if (v === true) return tt("yes");
  if (v === false) return tt("no");
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 140 ? s.slice(0, 140) + "…" : s;
};
const KIND: [string, string][] = [
  ["", tk("All")],
  ["access", tk("🔒 Access")],
  ["places", tk("Places")],
  ["deleted", tk("Deleted")],
  ["settings", tk("Settings")],
];
const ACCESS: Record<string, string> = {
  owner: tk("admin"),
  member: tk("can mark places done and write notes"),
  assistant: tk("assistant"),
  editor: tk("can edit"),
  viewer: tk("can only view"),
};
/** An imported row may hold any number: "" when it is not a moment in time. */
const when = (ms: number) =>
  !(Math.abs(ms) <= 8.64e15)
    ? ""
    : new Intl.DateTimeFormat(locale(), {
        timeZone: TRIP.tz,
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(ms));
const VERB: Record<string, string> = {
  create: tk("added"),
  delete: tk("deleted"),
  upload: tk("uploaded a photo"),
  restore: tk("restored"),
  import: tk("original version of"),
  cleanup: tk("made room in"),
  invite: tk("gave access to"),
  revoke: tk("removed access for"),
  "new-link": tk("made a new link for"),
  signout: tk("signed out"),
  blocked: tk("blocked a new device for"),
  signin: tk("signed in on a new device"),
  lockdown: tk("locked everything for"),
  rename: tk("renamed"),
  unrevoke: tk("brought back"),
  role: tk("changed access for"),
  joined: tk("joined with the group link:"),
  "end-link": tk("cancelled the link for"),
  passkey: tk("changed the passkeys of"),
  update: tk("changed"),
};

/** The heading of the history. */
export function ActivityHead() {
  const t = useT();
  const doc = useApp((s) => s.actDoc);
  const name = useApp((s) =>
    s.actDoc === "brief" ? t("Trip brief") : s.actDoc ? field(s.places.get(s.actDoc), "name") : null,
  );
  return (
    <>
      <BackBtn label={doc ? (doc === "brief" ? t("Trip info") : name || t("Back")) : t("Places")} />
      <h2 style={{ textAlign: "end" }}>{doc ? t("History") : t("Activity")}</h2>
    </>
  );
}

/** The history of the trip, or of one place. */
export default function ActivityBody() {
  const t = useT();
  const doc = useApp((s) => s.actDoc);
  const kind = useApp((s) => s.actKind);
  const owner = useApp((s) => s.role === "owner");
  const [who, setWho] = useState("");
  const [q, setQ] = useState("");
  const [qq, setQq] = useState(""); // typed, and sent (after a pause)
  useEffect(() => {
    const tm = setTimeout(() => setQq(q.trim()), 400);
    return () => clearTimeout(tm);
  }, [q]);
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const lastSync = useApp((s) => s.lastSync);
  const tick = useApp((s) => s.peopleTick);
  const role = useApp((s) => s.role);
  const roster = useRoster();
  // Who the filter offers: the people of the trip and, for its owner, the assistants. The owner also gets removed people's names.
  const [known, setKnown] = useState<{ id: string; name: string; bot: boolean; gone: boolean }[]>([]);
  const nameNow = (pid: string) => known.find((p) => p.id === pid)?.name ?? nameOf(pid);
  const author = (e: Entry) => (e.who_id && nameNow(e.who_id)) || e.who;
  const isBot = (e: Entry) => known.some((p) => p.id === e.who_id && p.bot);
  const toast = useApp.getState().toast;
  const newest = useRef(0);
  const older = useRef(0); // the last question of each kind: new rows that arrive don't undo a press of "Older"

  // First page: replace on filter change, merge new entries on live updates (keeps pages loaded with "Older").
  const load = useCallback(
    async (before?: number) => {
      const last = before ? older : newest;
      const n = ++last.current;
      try {
        const r = await fetchActivity({
          limit: 100,
          who,
          doc: doc || undefined,
          before,
          imports: doc ? 1 : undefined,
          kind: doc ? undefined : kind || undefined,
          q: doc ? undefined : qq || undefined,
        });
        if (n !== last.current) return; // a newer request superseded this one
        setErr(null);
        if (before) {
          setMore(r.length === 100);
          setRows((old) => [...(old || []), ...r]);
        } else
          setRows((old) => {
            if (!old) {
              setMore(r.length === 100);
              return r;
            }
            const top = old[0]?.id ?? 0;
            const fresh = r.filter((e) => e.id > top);
            if (fresh.length === 100) {
              older.current++;
              setMore(true);
              return r;
            } // so many at once: some between them and the old ones are missing, so from the top again
            return fresh.length ? [...fresh, ...old] : old;
          });
      } catch {
        if (n === last.current)
          setErr(navigator.onLine ? tt("Couldn’t load the activity.") : tt("Activity needs a connection."));
      }
    },
    [who, doc, kind, qq],
  );
  useEffect(() => {
    older.current++;
    setRows(null);
    load();
  }, [load]);
  // Live: refresh a moment after changes arrive (debounced, so a burst of changes is one request).
  useEffect(() => {
    if (!lastSync) return;
    const tm = setTimeout(() => load(), 700);
    return () => clearTimeout(tm);
  }, [lastSync, tick, load]);
  useEffect(() => {
    if (owner)
      people
        .list()
        .then((l) =>
          setKnown(
            l.map((p) => ({
              id: p.id,
              name: p.name,
              bot: p.role === "assistant" || p.role === "claude",
              gone: !!p.revoked_at,
            })),
          ),
        )
        .catch(() => {});
  }, [owner, tick]);
  const filterBy = known.length ? known.filter((p) => !p.gone) : roster;

  const restore = async (e: Entry) => {
    setBusy(e.id);
    try {
      await restoreEntry(e.id);
      toast(
        e.action === "delete"
          ? t("Brought back {name}", { name: e.name })
          : t("Restored {name} to that version", { name: e.name }),
      );
      load();
    } catch {
      toast(t("Couldn’t restore"));
    } finally {
      setBusy(null);
    }
  };
  // The owner looking at sign-ins and refused devices: the alert badge is cleared.
  useEffect(() => {
    if (owner && rows && (kind === "access" || !kind) && !who && !qq) markSecuritySeen(rows[0]?.id);
  }, [owner, rows, kind, who, qq]);
  /** Everything matching the filters, as a CSV file (owner): up to 5,000 entries. */
  const exportCsv = async () => {
    const all: Entry[] = [];
    let before: number | undefined;
    try {
      for (let i = 0; i < 10; i++) {
        const r = await fetchActivity({ limit: 500, who, kind: kind || undefined, q: qq || undefined, before });
        all.push(...r);
        if (r.length < 500) break;
        before = r[r.length - 1].id;
      }
    } catch {
      toast(t("That didn’t work. Try again."));
      return;
    }
    // A spreadsheet runs what starts with one of these as a formula, and names are typed by anyone: an apostrophe makes it text.
    const cell = (v: unknown) =>
      `"${String(v ?? "")
        .replace(/^[=+\-@\t\r]/, "'$&")
        .replace(/"/g, '""')}"`;
    const lines = [
      ["when", "who", "action", "what", "id", "changes"].join(","),
      ...all.map((e) =>
        [
          Math.abs(e.at) <= 8.64e15 ? new Date(e.at).toISOString() : "",
          author(e),
          e.action,
          e.name,
          e.doc_id,
          JSON.stringify(e.changes),
        ]
          .map(cell)
          .join(","),
      ),
    ];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  /** The place an entry is about ("" for anything else). A mark's id is <place>.<person>. */
  const placeOf = (e: Entry) => {
    const at = e.col === "marks" ? e.doc_id.slice(0, e.doc_id.lastIndexOf(".")) : e.col === "places" ? e.doc_id : "";
    return at && useApp.getState().places.has(at) ? at : "";
  };
  /** Whether this person may bring that version back (the rule is canWrite in lib/schema.js). */
  const mayRestore = (e: Entry) =>
    e.restorable &&
    e.action !== "upload" &&
    (e.col === "places" || (e.col === "trip" && e.doc_id === "brief")
      ? role === "owner" || (mayEdit(role) && e.action !== "delete" && (e.col === "trip" || !!placeOf(e)))
      : role === "owner" && e.col !== "marks" && e.col !== "meet");
  const value = (k: string, v: unknown) =>
    (k === "for" || k === "guests") && Array.isArray(v)
      ? v.length
        ? names(v.map((x) => nameNow(String(x)) || t("someone no longer here")))
        : fmt(null)
      : fmt(v);
  const subject = (e: Entry) => {
    if (e.col === "people")
      return e.doc_id === "group"
        ? t("the group link")
        : e.doc_id === "all"
          ? t("everyone")
          : nameNow(e.doc_id) || e.name;
    const p = useApp.getState().places.get(placeOf(e));
    return p ? field(p, "name") : e.doc_id === "brief" ? t("Trip brief") : e.name || e.doc_id;
  };

  return (
    <div className="activity">
      {!doc && (
        <div className="afilters">
          <nav className="seg wide" aria-label={t("Filter by kind")}>
            {KIND.filter(([k]) => k !== "access" || owner).map(([k, l]) => (
              <button key={k} aria-pressed={kind === k} onClick={() => useApp.setState({ actKind: k })}>
                {t(l)}
              </button>
            ))}
          </nav>
          <div className="row">
            <input
              type="search"
              className="asearch"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("Search the history…")}
              aria-label={t("Search the history…")}
            />
            {owner && (
              <button className="btn small-btn" onClick={exportCsv}>
                {t("Export")}
              </button>
            )}
          </div>
        </div>
      )}
      {!doc && (
        <nav className="seg wide" aria-label={t("Filter by person")}>
          {[{ id: "", name: t("Everyone") }, ...filterBy].map((w) => (
            <button key={w.id} aria-pressed={who === w.id} onClick={() => setWho(w.id)}>
              {w.name}
            </button>
          ))}
        </nav>
      )}
      {err && <div className="status">{err}</div>}
      {rows && !rows.length && <div className="empty">{t("No changes yet.")}</div>}
      {rows?.map((e) => {
        const ch = Object.entries(e.changes || {}).filter(([, x]) => Array.isArray(x)); // [before, after]
        const verb = t(
          e.col === "marks"
            ? e.action === "delete"
              ? tk("no longer wants to go to")
              : tk("wants to go to")
            : own(VERB, e.action) || tk("changed"),
        );
        const place = placeOf(e);
        return (
          <article key={e.id} className="arow">
            <div className="atop">
              <span
                className="achip"
                style={{ background: isBot(e) ? ASSISTANT_COLOR : e.who_id ? personColor(e.who_id) : undefined }}
              >
                {author(e)}
              </span>
              <span className="awhat">
                {verb}{" "}
                {e.action !== "upload" &&
                  e.action !== "signin" &&
                  (place ? (
                    <button className="alink" onClick={() => useApp.getState().openDetail(place)}>
                      {subject(e)}
                    </button>
                  ) : (
                    <b>{subject(e)}</b>
                  ))}
              </span>
              <time>{when(e.at)}</time>
            </div>
            {e.action === "restore" && typeof e.changes.restoredFrom?.[1] === "number" && (
              <p className="small" style={{ margin: "4px 0 0" }}>
                {t(
                  e.changes.undeleted ? tk("Brought back as it was on {when}") : tk("Back to the version from {when}"),
                  { when: when(e.changes.restoredFrom[1] as number) },
                )}
              </p>
            )}
            {e.action === "lockdown" && (
              <p className="small" style={{ margin: "4px 0 0" }}>
                {tn(Number(e.changes.devices?.[1]) || 0, "{n} device signed out", "{n} devices signed out")}
              </p>
            )}
            {e.action === "rename" && (
              <p className="small" style={{ margin: "4px 0 0" }}>
                {String(e.changes.name?.[0])} → {String(e.changes.name?.[1])}
              </p>
            )}
            {e.col === "people" && (e.changes.device || e.changes.role) && e.action !== "update" && (
              <p className="small" style={{ margin: "4px 0 0" }}>
                {e.changes.device
                  ? t("Device: {d}", { d: String(e.changes.device[0]) })
                  : t("Now: {r}", { r: t(own(ACCESS, String(e.changes.role![1])) || String(e.changes.role![1])) })}
              </p>
            )}
            {(e.action === "update" || e.action === "restore") && e.col !== "marks" && ch.length > 0 && (
              <ul>
                {ch
                  .filter(([k]) => k !== "restoredFrom" && k !== "undeleted")
                  .map(([k, [a, b]]) => (
                    <li key={k}>
                      <b>{t(own(LABEL, k) || k)}</b>:{" "}
                      {k === "tr" || k === "credits" ? (
                        t("updated")
                      ) : k === "img" || k === "imgs" ? (
                        photosSaid(a, b)
                      ) : (
                        <>
                          {value(k, a)} → {value(k, b)}
                        </>
                      )}
                    </li>
                  ))}
              </ul>
            )}
            {mayRestore(e) && (
              <button className="btn small-btn" disabled={busy === e.id} onClick={() => restore(e)}>
                <Icon n="undo" size={15} /> {e.action === "delete" ? t("Bring it back") : t("Restore this version")}
              </button>
            )}
          </article>
        );
      })}
      {rows && more && (
        <button className="btn" style={{ width: "100%", marginTop: 8 }} onClick={() => load(rows[rows.length - 1]?.id)}>
          {t("Older")}
        </button>
      )}
      {!rows && !err && <div className="status">{t("Loading…")}</div>}
    </div>
  );
}
