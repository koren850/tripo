// The longer part of the place form, "More details" of a new place: when to go, who it is for, the trip's own fields, texts,
// booking and photos. Most of it isn't for a stay.
import type { TripField } from "../../../../lib/shared.js";
import { textDir, useT } from "../../i18n";
import { SUBS, fieldLabel, fieldsFor, optionLabel } from "../../lib/places";
import { TRIP, tripCity } from "../../lib/trip";
import { Icon } from "../icons";
import { slipIn } from "./check";
import { DoneBox, FieldWrong, NotesField, PeopleTicks, type FieldProps } from "./parts";
import { GalleryField, MainPhotoField } from "./PhotoFields";
import type { PlaceForm } from "./usePlaceForm";

/** The categories where it matters what a vegetarian can eat. */
const FOOD = ["food", "sweets", "drinks"];
const CROWDS = ["quiet", "moderate", "busy", "packed"];
const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

/** The day and time a place is planned for. */
function PlanFields({ form: { values, onField, problem, clearProblem } }: { form: PlaceForm }) {
  const t = useT();
  const form = values.f;
  const slip = slipIn(problem, "day", "time"); // which of them is only half typed
  const clearSlip = () => clearProblem("day", "time");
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
          maxLength={500}
          value={form.bookHow}
          onChange={onField("bookHow")}
          placeholder={t("Where and when to book")}
        />
      </label>
      <label>
        {t("Booking link")}
        <input
          id="f-bookurl"
          dir="ltr"
          maxLength={2000}
          value={form.bookUrl}
          aria-invalid={wrong}
          aria-describedby={wrong ? "f-bookurl-msg" : undefined}
          onChange={(e) => {
            onField("bookUrl")(e);
            clearWrong();
          }}
          placeholder="https://…"
          inputMode="url"
        />
        {wrong && (
          <FieldWrong id="f-bookurl-msg" text={t("That isn’t a link. A link starts like this: https://example.com")} />
        )}
      </label>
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

/** Wishlist, booking and done. */
function StatusBoxes({ form, onField }: FieldProps) {
  const t = useT();
  return (
    <div className="checks">
      <label>
        <input type="checkbox" id="f-must" checked={form.must} onChange={onField("must")} />
        <Icon n="star" size={18} />
        {t("Wishlist")}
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

/** Everything under "More details". */
export function MoreFields({ form: whole }: { form: PlaceForm }) {
  const t = useT();
  const { values, change, onField, everyone, photos, problem, clearProblem } = whole;
  const { f: form, forList, extra, img, imgs } = values;
  /** What was typed in this field can't be saved. */
  const isUnreadable = (field: string) => problem?.why === "unreadable" && problem.field === field;
  const isStay = form.cat === "stay";
  return (
    <>
      {!isStay && <PlanFields form={whole} />}
      {!isStay && SUBS[form.cat] && (
        <label>
          {t("Sub-category")}
          <select id="f-sub" value={form.sub} onChange={onField("sub")}>
            <option value="">—</option>
            {SUBS[form.cat].map(([key, name]) => (
              <option key={key} value={key}>
                {t(name)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!isStay && everyone.length > 1 && (
        <PeopleTicks
          id="f-for"
          title={t("Good for")}
          everyone={everyone}
          chosen={forList}
          setChosen={(next) => change((now) => ({ forList: next(now.forList) }))}
        />
      )}
      {!isStay && FOOD.includes(form.cat) && (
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
      {(form.cat ? fieldsFor(form.cat) : []).map((field) => (
        <OwnField
          key={field.key}
          field={field}
          value={extra[field.key] ?? ""}
          wrong={isUnreadable(field.key)}
          onChange={(typed) => {
            change((now) => ({ extra: { ...now.extra, [field.key]: typed } }));
            clearProblem(field.key);
          }}
        />
      ))}
      {!isStay && (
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
      )}
      <label>
        {t("Address")}
        <input
          id="f-addr"
          dir={textDir(form.address)}
          maxLength={200}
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
          maxLength={2000}
          value={form.about}
          onChange={onField("about")}
        />
      </label>
      {!isStay && (
        <label>
          {t("Keywords")}{" "}
          <span className="small">{t("(comma separated, for search: sushi, view, hot chocolate…)")}</span>
          <input id="f-tags" dir={textDir(form.tags)} value={form.tags} onChange={onField("tags")} />
        </label>
      )}
      <label>
        {isStay ? t("Dates and check-in") : t("Hours")}
        <input id="f-hours" dir={textDir(form.hours)} maxLength={500} value={form.hours} onChange={onField("hours")} />
      </label>
      <label>
        {isStay ? t("Good to know") : t("Tips")}
        <textarea id="f-tips" dir={textDir(form.tips)} maxLength={3000} value={form.tips} onChange={onField("tips")} />
      </label>
      <NotesField form={form} onField={onField} />
      {!isStay && (
        <BookingFields
          form={form}
          onField={onField}
          wrong={isUnreadable("bookurl")}
          clearWrong={() => clearProblem("bookurl")}
        />
      )}
      <MainPhotoField img={img} photos={photos} />
      {!isStay && (
        <GalleryField imgs={imgs} setImgs={(next) => change((now) => ({ imgs: next(now.imgs) }))} photos={photos} />
      )}
      {!isStay && <StatusBoxes form={form} onField={onField} />}
    </>
  );
}
