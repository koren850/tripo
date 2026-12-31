// The longer part of the place form: what most places have (when to go, the trip's own fields, texts, photos), and what is
// rarely used (who it is for, keywords, booking, links). For a new place all of it is under "More details", for one that is
// on the map only the second part. Most of it isn't for a stay.
import { useEffect, useState, type ReactNode } from "react";
import type { TripField } from "../../../../lib/shared.ts";
import { lang, locale, names, textDir, useT } from "../../i18n";
import { SUBS, fieldLabel, fieldsFor, optionLabel, subName } from "../../lib/places";
import { TRIP, tripCity } from "../../lib/trip";
import { useSettled } from "../../lib/useSettled";
import { Icon } from "../icons";
import { isDate, isOutside, shortDay } from "../../lib/days";
import { readHours } from "../../lib/hours";
import { DAYS, dayName } from "../../lib/open";
import { whyNotThen } from "../detail/PlanTime";
import { pickName } from "../../lib/picks";
import { slipIn } from "./check";
import { DoneBox, FieldWrong, NotesField, PeopleTicks, type FieldProps } from "./parts";
import { GalleryField, MainPhotoField } from "./PhotoFields";
import { longest, type Values } from "./formValues";
import type { PlaceForm } from "./usePlaceForm";

/** The categories where it matters what a vegetarian can eat. */
const FOOD = ["food", "sweets", "drinks"];
const CROWDS = ["quiet", "moderate", "busy", "packed"];
const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

/** The day and time a place is planned for. */
export function PlanFields({ form: { values, onField, problem, clearProblem, start, opened } }: { form: PlaceForm }) {
  const t = useT();
  const form = values.f;
  const slip = slipIn(problem, "day", "time"); // which of them is only half typed
  const clearSlip = () => clearProblem("day", "time");
  const { day } = form;
  // Said, and not refused: people do arrive a day early, and hours change.
  const hint = !isDate(day)
    ? ""
    : isOutside(day, TRIP)
      ? t("{date} is outside the dates of the trip.", { date: shortDay(day, TRIP.start || "") })
      : whyNotThen(form.hours === opened.f.hours ? start : { hours: form.hours, srcLang: lang() }, day, form.time);
  return (
    <>
      <div className="row daterow" id="f-plan">
        <label>
          {t("Day")}
          <input
            type="date"
            id="f-day"
            value={form.day}
            min={TRIP.start}
            max={TRIP.end}
            aria-invalid={slip?.at === "day"}
            aria-describedby={slip?.at === "day" ? "f-plan-msg" : undefined}
            onChange={(e) => {
              onField("day")(e);
              clearSlip();
            }}
          />
        </label>
        <label>
          {t("Time")}
          <input
            type="time"
            id="f-time"
            value={form.time}
            aria-invalid={slip?.at === "time"}
            aria-describedby={slip?.at === "time" ? "f-plan-msg" : undefined}
            onChange={(e) => {
              onField("time")(e);
              clearSlip();
            }}
          />
        </label>
      </div>
      {slip && (
        <FieldWrong
          id="f-plan-msg"
          text={slip.at === "time" ? t("That time isn’t complete.") : t("That date isn’t complete.")}
        />
      )}
      {!slip && hint && (
        <p className="closedday" id="f-dayhint">
          {hint}
        </p>
      )}
      <p className="sr" role="status">
        {useSettled(slip ? "" : hint)}
      </p>
    </>
  );
}

/** One of the trip's own fields. wrong: a number is asked, and what was typed isn't one. */
function OwnField({
  field,
  value,
  onChange,
  wrong,
}: {
  field: TripField;
  value: string;
  onChange: (typed: string) => void;
  wrong: boolean;
}) {
  const t = useT();
  const id = `f-x-${field.key}`;
  const isNumber = field.type === "number";
  const isList = field.type === "choice" || field.type === "yesno";
  return (
    <label>
      {fieldLabel(field)}
      {field.unit ? <span className="small"> ({field.unit})</span> : null}
      {isList ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {field.type === "yesno" ? (
            <>
              <option value="yes">{t("Yes")}</option>
              <option value="no">{t("No")}</option>
            </>
          ) : (
            field.options!.map(([key, name]) => (
              <option key={key} value={key}>
                {optionLabel(field, key) || name}
              </option>
            ))
          )}
        </select>
      ) : (
        <input
          id={id}
          dir={textDir(value)}
          value={value}
          maxLength={isNumber ? 12 : 200}
          inputMode={isNumber ? "decimal" : undefined}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-msg` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {wrong && <FieldWrong id={`${id}-msg`} text={t("That isn’t a number.")} />}
    </label>
  );
}

/** A web address. wrong: what was typed isn't one. */
function LinkField({
  id,
  label,
  value,
  onChange,
  wrong,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (typed: string) => void;
  wrong: boolean;
}) {
  const t = useT();
  return (
    <label>
      {label}
      <input
        id={id}
        dir="ltr"
        maxLength={2000}
        value={value}
        aria-invalid={wrong}
        aria-describedby={wrong ? `${id}-msg` : undefined}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://…"
        inputMode="url"
      />
      {wrong && (
        <FieldWrong id={`${id}-msg`} text={t("That isn’t a link. A link starts like this: https://example.com")} />
      )}
    </label>
  );
}

/** How, where and under which reference a place is booked. wrong: what was typed as the link isn't one. */
function BookingFields({ form, onField, wrong, clearWrong }: FieldProps & { wrong: boolean; clearWrong: () => void }) {
  const t = useT();
  return (
    <>
      <label>
        {t("How to book")}
        <input
          id="f-bookhow"
          dir={textDir(form.bookHow)}
          maxLength={longest("bookHow")}
          value={form.bookHow}
          onChange={onField("bookHow")}
          placeholder={t("Where and when to book")}
        />
      </label>
      <LinkField
        id="f-bookurl"
        label={t("Booking link")}
        value={form.bookUrl}
        wrong={wrong}
        onChange={(value) => {
          onField("bookUrl")({ target: { value } });
          clearWrong();
        }}
      />
      <label>
        {t("Booking reference")}
        <input
          id="f-bookref"
          dir={textDir(form.bookRef)}
          maxLength={100}
          value={form.bookRef}
          onChange={onField("bookRef")}
          autoComplete="off"
        />
      </label>
    </>
  );
}

/** The star, booking and done. */
function StatusBoxes({ form, onField }: FieldProps) {
  const t = useT();
  return (
    <div className="checks">
      <label>
        <input type="checkbox" id="f-must" checked={form.must} onChange={onField("must")} />
        <Icon n="star" size={18} />
        {pickName()}
      </label>
      <label>
        <input type="checkbox" id="f-book" checked={form.book} onChange={onField("book")} /> {t("Book ahead")}
      </label>
      <label>
        <input type="checkbox" id="f-booked" checked={form.booked} onChange={onField("booked")} /> {t("Booked")}
      </label>
      <DoneBox form={form} onField={onField} />
    </div>
  );
}

/** The opening hours, and what the app understands of them: it warns of a day on which a place is closed. */
function HoursField({ form, onField }: FieldProps) {
  const t = useT();
  const [typing, setTyping] = useState(false);
  const read = readHours(form.hours, lang());
  const closed = read ? DAYS.filter((day) => read.open[day]?.length === 0) : [];
  const hint = () => {
    if (typing || !form.hours.trim()) return "";
    if (!read)
      return t("The map can’t tell from this when it’s closed. Like this it can: {example}", {
        example: t("Tue–Sat 13:00–22:30, Sun closed"),
      });
    if (!closed.length) return DAYS.every((day) => read.open[day]) ? t("Open every day") : "";
    return t("Closed on: {days}", { days: names(closed.map((day) => dayName(day, locale()))) });
  };
  return (
    <label>
      {t("Hours")}
      <input
        id="f-hours"
        dir={textDir(form.hours)}
        maxLength={longest("hours")}
        value={form.hours}
        placeholder={t("Tue–Sat 13:00–22:30, Sun closed")}
        aria-describedby="f-hours-hint"
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        onChange={onField("hours")}
      />
      <span className="small" id="f-hours-hint" role="status">
        {hint()}
      </span>
    </label>
  );
}

/** The part that most places have. (The day of a place that was begun from one stands above: NewPlaceForm.tsx.) */
export function UsualFields({ form: whole }: { form: PlaceForm }) {
  const t = useT();
  const { values, change, onField, photos, problem, clearProblem } = whole;
  const { f: form, extra, img, imgs } = values;
  const isStay = form.cat === "stay";
  return (
    <>
      {!isStay && !whole.hasDay && <PlanFields form={whole} />}
      {!isStay && SUBS[form.cat] && (
        <label>
          {t("Sub-category")}
          <select id="f-sub" value={form.sub} onChange={onField("sub")}>
            <option value="">—</option>
            {SUBS[form.cat].map(([key]) => (
              <option key={key} value={key}>
                {subName(form.cat, key)}
              </option>
            ))}
          </select>
        </label>
      )}
      {(form.cat ? fieldsFor(form.cat) : []).map((field) => (
        <OwnField
          key={field.key}
          field={field}
          value={extra[field.key] ?? ""}
          wrong={problem?.why === "unreadable" && problem.field === field.key}
          onChange={(typed) => {
            change((now) => ({ extra: { ...now.extra, [field.key]: typed } }));
            clearProblem(field.key);
          }}
        />
      ))}
      <label>
        {t("Address")}
        <input
          id="f-addr"
          dir={textDir(form.address)}
          maxLength={longest("address")}
          value={form.address}
          onChange={onField("address")}
          placeholder={TRIP.city ? t("Street and number, {city}", { city: tripCity() }) : t("Street and number, city")}
        />
      </label>
      <label>
        {isStay ? t("About this place") : t("Description")}
        <textarea
          id="f-about"
          dir={textDir(form.about)}
          maxLength={longest("about")}
          value={form.about}
          onChange={onField("about")}
        />
      </label>
      {isStay ? (
        <label>
          {t("Dates and check-in")}
          <input
            id="f-hours"
            dir={textDir(form.hours)}
            maxLength={longest("hours")}
            value={form.hours}
            onChange={onField("hours")}
          />
        </label>
      ) : (
        <HoursField form={form} onField={onField} />
      )}
      <label>
        {isStay ? t("Good to know") : t("Tips")}
        <textarea
          id="f-tips"
          dir={textDir(form.tips)}
          maxLength={longest("tips")}
          value={form.tips}
          onChange={onField("tips")}
        />
      </label>
      {/* (a group says what it has to say in comments, on the place's page: detail/Comments.tsx) */}
      {(whole.everyone.length < 2 || whole.opened.f.notes || form.notes) && (
        <NotesField form={form} onField={onField} />
      )}
      <MainPhotoField img={img} photos={photos} />
      {!isStay && (
        <GalleryField imgs={imgs} setImgs={(next) => change((now) => ({ imgs: next(now.imgs) }))} photos={photos} />
      )}
      {!isStay && <StatusBoxes form={form} onField={onField} />}
    </>
  );
}

/** How many of the rarely used fields hold something. */
export const rareFilled = ({ f: form, forList, links }: Values) =>
  [
    forList.length > 0,
    FOOD.includes(form.cat) && form.veg,
    form.crowd,
    form.tags.trim(),
    form.bookHow.trim(),
    form.bookUrl.trim(),
    form.bookRef.trim(),
    links.some(Boolean),
  ].filter(Boolean).length;

/** The part that is rarely used. Of a stay it is only the links. */
export function RareFields({ form: whole }: { form: PlaceForm }) {
  const t = useT();
  const { values, change, onField, everyone, problem, clearProblem } = whole;
  const { f: form, forList, links } = values;
  /** What was typed in this field can't be saved. */
  const isUnreadable = (field: string) => problem?.why === "unreadable" && problem.field === field;
  const setLink = (at: number, typed: string) =>
    change((now) => {
      const next = now.links.length ? now.links.map((link, i) => (i === at ? typed : link)) : [typed];
      return { links: next.some(Boolean) ? next : [] };
    });
  return (
    <>
      {form.cat !== "stay" && (
        <>
          {everyone.length > 1 && (
            <PeopleTicks
              id="f-for"
              title={t("Who would enjoy it?")}
              everyone={everyone}
              chosen={forList}
              setChosen={(next) => change((now) => ({ forList: next(now.forList) }))}
            />
          )}
          {FOOD.includes(form.cat) && (
            <label>
              {t("For vegetarians")}
              <select id="f-veg" value={form.veg} onChange={onField("veg")}>
                <option value="">—</option>
                <option value="great">{t("Great (mostly vegetarian)")}</option>
                <option value="ok">{t("Good options")}</option>
                <option value="limited">{t("Little choice")}</option>
                <option value="no">{t("Not really")}</option>
              </select>
            </label>
          )}
          <label>
            {t("How crowded")}
            <select id="f-crowd" value={form.crowd} onChange={onField("crowd")}>
              <option value="">—</option>
              {CROWDS.map((key) => (
                <option key={key} value={key}>
                  {t(capital(key))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Keywords")}{" "}
            <span className="small">{t("(comma separated, for search: sushi, view, hot chocolate…)")}</span>
            <input id="f-tags" dir={textDir(form.tags)} value={form.tags} onChange={onField("tags")} />
          </label>
          <BookingFields
            form={form}
            onField={onField}
            wrong={isUnreadable("bookurl")}
            clearWrong={() => clearProblem("bookurl")}
          />
        </>
      )}
      {(links.length ? links : [""]).map((link, i) => (
        <LinkField
          key={i}
          id={`f-link-${i}`}
          label={links.length > 1 ? `${t("Link")} ${i + 1}` : t("Link")}
          value={link}
          wrong={isUnreadable(`link-${i}`)}
          onChange={(typed) => {
            setLink(i, typed);
            clearProblem(`link-${i}`);
          }}
        />
      ))}
    </>
  );
}

/** "More details", folded. hint: what is in there. isOpen: at the start. */
export function MoreDetails({
  form: { problem },
  isOpen,
  hint,
  children,
}: {
  form: PlaceForm;
  isOpen: boolean;
  hint: string;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(isOpen);
  // What can't be saved as it is typed is in there. (It is looked for right after this: focusOn in usePlaceForm.ts.)
  useEffect(() => {
    if (problem?.why === "unreadable") setOpen(true);
  }, [problem]);
  return (
    <details className="more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {t("More details")} <span className="small">{hint}</span>
      </summary>
      {/* (in a box of its own: browsers put what is in <details> into one of theirs, where a gap between the fields can't be set) */}
      {open && <div className="morefields">{children}</div>}
    </details>
  );
}
