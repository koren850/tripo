// A place's page (a stay has its own body). First what it is, whether it is open and what to do with it; then the rest.
import { Tripo } from "../Tripo";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { subName, forWho, byAssistant, gmapsUrl, isStay, linksOf, niceDate, safeUrl, tagsOf } from "../../lib/places";
import { dayName } from "../../lib/open";
import { FEW, mayEdit, mayNote, namesOf, useGroup, useRoster } from "../../lib/roster";
import { field, locale, names, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { CatDot, Gallery } from "../bits";
import { AssistantBadge, Facts, VegBadge } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { listTitle } from "../list/title";
import { Actions, WhoWants, Wish } from "./Actions";
import { BackBtn } from "./BackBtn";
import { HoursBlock, OpenNow } from "./Open";
import { Address, EditRow } from "./parts";
import { RatingCrowd } from "./RatingCrowd";
import { StayBody } from "./StayBody";

/** The heading of a place's page. */
export function DetailHead() {
  const t = useT();
  const q = useApp((s) => s.q);
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const id = useApp((s) => s.sel);
  const there = useApp((s) => s.places.has(s.sel || ""));
  const canNote = useApp((s) => mayNote(s.role));
  return (
    <>
      <BackBtn label={listTitle(t, q, cat, sub)} />
      {there && canNote && (
        <button className="btn editbtn" id="edit" onClick={() => useApp.getState().openForm(id)}>
          <Icon n="edit" size={16} /> {t("Edit")}
        </button>
      )}
    </>
  );
}

/** Everything about one place. */
export function DetailBody() {
  const t = useT();
  const id = useApp((s) => s.sel)!;
  const p = useApp((s) => s.places.get(s.sel || ""));
  const role = useApp((s) => s.role);
  const assistant = useApp((s) => s.assistant);
  const canEdit = mayEdit(role);
  const group = useGroup();
  useRoster();
  // The distance line names where it starts ("5 min walk from our Airbnb", or "from you").
  const from = useFrom();
  if (!p)
    return (
      <div className="empty">
        <Tripo />
        {t("This place was removed.")}
      </div>
    );
  if (isStay(p)) return <StayBody id={id} p={p} />;
  const w = fromText(t, p, from);
  const name = field(p, "name");
  const set = (f: Record<string, unknown>) => db.patchPlace(id, f);
  const suits = group ? namesOf(forWho(p)) : [];
  const links = linksOf(p);
  const srcs = (p.sources || []).filter((x) => safeUrl(x?.url));
  const bookUrl = safeUrl(p.bookUrl);
  const conf =
    p.confidence === "high"
      ? t("High confidence")
      : p.confidence === "low"
        ? t("Low confidence")
        : t("Medium confidence");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(p.day || "") ? `${dayName(p.day!, locale())}, ${niceDate(p.day)}` : "";
  const planned = [day, p.time].filter(Boolean).join(", ");
  const veg =
    p.veg && p.veg !== "great" && ["food", "drinks", "sweets"].includes(p.cat) && (p.veg !== "ok" || p.vegDish);
  return (
    <>
      <h2 className={`dtitle${name.length > 60 ? " long" : ""}`}>{name}</h2>
      {p.short && <p className="dshort">{field(p, "short")}</p>}
      <div className="meta what">
        <CatDot c={p.cat} />
        {p.sub && <span className="dotted">{subName(p.cat, p.sub)}</span>}
        {w && <span className="dotted">{w}</span>}
      </div>
      <OpenNow p={p} />
      {planned && (
        <p className="planned">
          <Icon n="clock" size={16} /> {planned}
        </p>
      )}
      {p.bookRef && !(p.book && p.booked) && (
        <p className="planned">{t("Booking reference: {ref}", { ref: p.bookRef })}</p>
      )}
      <Actions id={id} p={p} name={name} />
      <WhoWants id={id} />
      {(p.status === "check" || p.status === "closed") && (
        <div className="note">
          <b>{p.status === "closed" ? t("Closed") : t("Check before you go")}:</b>{" "}
          {field(p, "note") || t("Not everything about this place is confirmed.")}
        </div>
      )}
      <Gallery key={id} p={p} name={name} onAdd={canEdit ? () => useApp.getState().openForm(id) : undefined} />
      <div className="row under">
        {group && canEdit && <Wish id={id} p={p} cls="btn" />}
        <a className="btn" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer">
          <Icon n="map" size={18} />
          Google Maps
        </a>
      </div>
      <div className="meta tight">
        <VegBadge p={p} />
        {suits.length > 0 && (
          <span className="badge b-for">
            {suits.length <= FEW
              ? t("Good for {names}", { names: names(suits) })
              : tn(suits.length, "Good for {n} person", "Good for {n} people")}
          </span>
        )}
        {p.must && !canEdit && <span className="badge b-must">★ {t("Wishlist")}</span>}
        <AssistantBadge p={p} />
      </div>
      {p.book && (
        <div className={`bookbox${p.booked ? " ok" : ""}`}>
          <h3>{p.booked ? "✓ " + t("Booked") : "📅 " + t("Book before we go")}</h3>
          {p.bookHow && <p>{field(p, "bookHow")}</p>}
          {p.booked && p.bookRef && <p>{t("Booking reference: {ref}", { ref: p.bookRef })}</p>}
          <div className="row">
            {bookUrl && (
              <a className="btn" href={bookUrl} target="_blank" rel="noopener noreferrer">
                {t("Book online")} ↗
              </a>
            )}
            {canEdit && (
              <button
                className={`btn${p.booked ? "" : " primary"}`}
                id="tBooked"
                onClick={() => set({ booked: !p.booked })}
              >
                {p.booked ? t("Undo booked") : t("Mark as booked")}
              </button>
            )}
          </div>
        </div>
      )}
      <HoursBlock p={p} />
      <Facts p={p} />
      <RatingCrowd p={p} />
      {veg && (
        <div className={`vegline v-${p.veg}`}>
          🌱{" "}
          {p.veg === "ok"
            ? t("Vegetarian pick: {dish}", { dish: field(p, "vegDish") })
            : p.veg === "limited"
              ? p.vegDish
                ? t("Little for vegetarians: {dish}", { dish: field(p, "vegDish") })
                : t("Little for vegetarians")
              : t("Not for vegetarians (almost all meat)")}
        </div>
      )}
      {p.tips && (
        <div className="block">
          <h3>{t("Tips")}</h3>
          <p>{field(p, "tips")}</p>
        </div>
      )}
      {p.notes && (
        <div className="block">
          <h3>{group ? t("Our notes") : t("My notes")}</h3>
          <p>{field(p, "notes")}</p>
        </div>
      )}
      {p.about && (
        <div className="block">
          <h3>{t("About")}</h3>
          <p>{field(p, "about")}</p>
        </div>
      )}
      {p.why && (
        <div className="block">
          <h3>{t("Why go")}</h3>
          <p>{field(p, "why")}</p>
          {assistant && byAssistant(p) && p.whyFrom && (
            <p className="small">{t("Found via: {src}", { src: field(p, "whyFrom") })}</p>
          )}
        </div>
      )}
      <Address p={p} />
      {links.length > 0 && (
        <div className="block">
          <h3>{t("Links")}</h3>
          <div className="reels">
            {links.map((l, i) => (
              <a key={i} href={l.url} target="_blank" rel="noopener noreferrer">
                {l.title} ↗
              </a>
            ))}
          </div>
        </div>
      )}
      {tagsOf(p).length > 0 && (
        <div className="tags" role="group" aria-label={t("Keywords")}>
          {tagsOf(p).map((tg) => (
            <button
              key={tg}
              type="button"
              className="tag"
              onClick={() => {
                useApp.setState({ searching: true });
                useApp.getState().setQ(tg);
              }}
            >
              {tg}
            </button>
          ))}
        </div>
      )}
      {(p.confidence || srcs.length > 0 || p.verified) && (
        <details className="srcs">
          <summary>{t("Where this info comes from")}</summary>
          {p.verified && p.status !== "check" && p.status !== "closed" && (
            <p className="okline">
              ✓ {t("Address and hours checked {date}", { date: niceDate(p.verified) })}
              {p.note ? ` · ${field(p, "note")}` : ""}
            </p>
          )}
          {p.confidence && (
            <p className="small">
              {conf}
              {srcs.length > 0 && ` · ${tn(srcs.length, "from {n} source", "from {n} sources")}`}
            </p>
          )}
          {srcs.map((x, i) => (
            <a key={i} className="srclink" href={safeUrl(x.url)} target="_blank" rel="noopener noreferrer">
              {x.title || x.url} ↗
            </a>
          ))}
        </details>
      )}
      <EditRow id={id} p={p} />
    </>
  );
}
