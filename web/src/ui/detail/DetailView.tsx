// A place's detail view (a stay has its own body).
import { Tripo } from "../Tripo";
import { TRIP } from "../../lib/trip";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { subName, byAssistant, forWho, dirUrl, far, gmapsUrl, hasPos, isStay, linksOf, niceDate, safeUrl, tagsOf, walk, walkTxt } from "../../lib/places";
import { mayEdit, mayNote, namesOf, useRoster } from "../../lib/roster";
import { field, names, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { BookBadge, CatDot, Gallery } from "../bits";
import { AssistantBadge, Facts, VegBadge } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { listTitle } from "../list/title";
import { BackBtn } from "./BackBtn";
import { Address, EditRow } from "./parts";
import { RatingCrowd } from "./RatingCrowd";
import { StayBody } from "./StayBody";

export function DetailHead() {
  const t = useT();
  const q = useApp((s) => s.q), cat = useApp((s) => s.cat), sub = useApp((s) => s.sub);
  return <BackBtn label={listTitle(t, q, cat, sub)} />;
}

export function DetailBody() {
  const t = useT();
  const id = useApp((s) => s.sel)!, p = useApp((s) => s.places.get(s.sel || "")), role = useApp((s) => s.role);
  const canEdit = mayEdit(role), canNote = mayNote(role);
  useRoster();
  // The distance line names where it starts ("5 min walk from our Airbnb", or "from you").
  const from = useFrom();
  if (!p) return <div className="empty"><Tripo />{t("This place was removed.")}</div>;
  if (isStay(p)) return <StayBody id={id} p={p} canEdit={canNote} />;
  const w = walkTxt(walk(p));
  const set = (f: Record<string, unknown>) => db.patchPlace(id, f);
  const suits = namesOf(forWho(p)), links = linksOf(p);
  const srcs = (p.sources || []).filter((x) => safeUrl(x?.url));
  const bookUrl = safeUrl(p.bookUrl);
  const conf = p.confidence === "high" ? t("High confidence") : p.confidence === "low" ? t("Low confidence") : t("Medium confidence");
  return (
    <>
      <Gallery key={id} p={p} />
      <h2 className="dtitle">{field(p, "name")}</h2>
      {p.short && <p className="dshort">{field(p, "short")}</p>}
      <div className="meta"><CatDot c={p.cat} />{p.sub && <span className="subl">{subName(p.cat, p.sub)}</span>}{w && <span>{fromText(t, w, from)}</span>}</div>
      <div className="meta" style={{ marginTop: 6 }}>
        <VegBadge p={p} />{suits.length > 0 && <span className="badge b-for">{t("Good for {names}", { names: names(suits) })}</span>}
        {p.must && <span className="badge b-must">★ {t("Wishlist")}</span>}<BookBadge p={p} /><AssistantBadge p={p} />{p.done && <span className="badge b-done">✓ {t("Done")}</span>}
      </div>
      {p.status === "check" || p.status === "closed"
        ? <div className="note"><b>{p.status === "closed" ? t("Closed") : t("Check before you go")}:</b> {field(p, "note") || t("I couldn’t fully confirm this place.")}</div>
        : p.verified ? <div className="okline">✓ {t("Address and hours checked {date}", { date: niceDate(p.verified) })}{p.note ? ` · ${field(p, "note")}` : ""}</div> : null}
      <RatingCrowd p={p} />
      <Facts p={p} />
      <div className="actions">
        {hasPos(p) && <a className="act primary" href={dirUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="nav" />{far(p) || TRIP.travel === "drive" ? t("Directions") : t("Walk here")}</a>}
        <a className="act" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="map" />Google Maps</a>
        {canNote && <button className={`act${p.done ? " on" : ""}`} id="tDone" onClick={() => set({ done: !p.done })}><Icon n="check" />{p.done ? t("Done") : t("Mark done")}</button>}
        {canEdit && <button className={`act${p.must ? " on" : ""}`} id="tMust" onClick={() => set({ must: !p.must })}><Icon n="star" />{p.must ? t("On wishlist") : t("Wishlist")}</button>}
      </div>
      {p.veg && p.veg !== "great" && ["food", "drinks", "sweets"].includes(p.cat) && (p.veg === "ok" ? !!p.vegDish : true) && (
        <div className={`vegline v-${p.veg}`}>🌱 {p.veg === "ok" ? t("Vegetarian pick: {dish}", { dish: field(p, "vegDish") }) : p.veg === "limited" ? (p.vegDish ? t("Little for vegetarians: {dish}", { dish: field(p, "vegDish") }) : t("Little for vegetarians")) : t("Not for vegetarians (almost all meat)")}</div>)}
      {byAssistant(p) && <div className="claudebox"><h4>✨ {t("Claude pick")}</h4>{p.why && <p>{field(p, "why")}</p>}{p.whyFrom && <p className="small">{t("Found via: {src}", { src: field(p, "whyFrom") })}</p>}</div>}
      {p.book && (
        <div className={`bookbox${p.booked ? " ok" : ""}`}>
          <h4>{p.booked ? "✓ " + t("Booked") : "📅 " + t("Book before we go")}</h4>{p.bookHow && <p>{field(p, "bookHow")}</p>}
          <div className="row">
            {bookUrl && <a className="btn" href={bookUrl} target="_blank" rel="noopener noreferrer">{t("Book online")} ↗</a>}
            {canEdit && <button className={`btn${p.booked ? "" : " primary"}`} id="tBooked" onClick={() => set({ booked: !p.booked })}>{p.booked ? t("Undo booked") : t("Mark as booked")}</button>}
          </div>
        </div>
      )}
      {p.about && <div className="block"><p>{field(p, "about")}</p></div>}
      {tagsOf(p).length > 0 && (
        <div className="tags" aria-label={t("Keywords")}>
          {tagsOf(p).map((tg) => <button key={tg} type="button" className="tag" onClick={() => { useApp.setState({ searching: true }); useApp.getState().setQ(tg); }}>{tg}</button>)}
        </div>
      )}
      {p.confidence && (
        <div className="block"><h4>{t("How sure are we")}</h4>
          <p><span className={`badge ${p.confidence === "high" ? "b-done" : p.confidence === "low" ? "b-check" : "b-book"}`}>{conf}</span>
            {srcs.length > 0 && ` · ${tn(srcs.length, "from {n} source", "from {n} sources")}`}</p>
          {srcs.length > 0 && <details className="srcs"><summary>{t("Where this info comes from")}</summary>{srcs.map((x, i) => <a key={i} className="srclink" href={safeUrl(x.url)} target="_blank" rel="noopener noreferrer">{x.title || x.url} ↗</a>)}</details>}
        </div>
      )}
      {p.hours && <div className="block"><h4>{t("Hours")}</h4><p>{field(p, "hours")}</p></div>}
      {p.tips && <div className="block"><h4>{t("Tips")}</h4><p>{field(p, "tips")}</p></div>}
      <Address p={p} />
      {p.notes && <div className="block"><h4>{t("Our notes")}</h4><p>{field(p, "notes")}</p></div>}
      {links.length > 0 && <div className="block"><h4>{t("Links")}</h4><div className="reels">{links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noopener noreferrer">{l.title} ↗</a>)}</div></div>}
      <EditRow id={id} p={p} canEdit={canNote} />
    </>
  );
}
