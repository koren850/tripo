// The form for a new place: where it is, its name and its category. The rest waits under "More details".
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { catOf } from "../../lib/places";
import { isDate, longDay } from "../../lib/days";
import { Icon } from "../icons";
import { CatPick } from "./CatPick";
import { DraftNotice, SaveBar } from "./FormBar";
import { MoreDetails, PlanFields, RareFields, UsualFields, rareFilled } from "./MoreFields";
import { NameField } from "./parts";
import { StayFields } from "./StayFields";
import type { PlaceForm } from "./usePlaceForm";
import { Where } from "./Where";

/** Whether a draft holds anything that is shown under "More details". */
const hasDetails = ({ values, hasDay }: PlaceForm) => {
  const { f: form, img, imgs } = values;
  return !!(
    rareFilled(values) ||
    form.about ||
    form.tips ||
    form.notes ||
    form.hours ||
    (!hasDay && (form.day || form.time)) ||
    img ||
    imgs.length
  );
};

/** The place looks the same as one that is on the map already. */
function Twin({ twin, onOpen }: { twin: PlaceForm["twin"]; onOpen: () => void }) {
  const t = useT();
  if (!twin) return null;
  return (
    <p className="twin">
      <span>{t("“{name}” is already on the map.", { name: twin.name })}</span>{" "}
      <button type="button" className="btn" id="f-twin" onClick={onOpen}>
        {t("Open it")}
      </button>
    </p>
  );
}

/** The day this place will stand on, at the top: the form was begun from an open day, which is easily forgotten. One press
 *  takes it out. */
function OnDay({ form: { values, change } }: { form: PlaceForm }) {
  const t = useT();
  const { day } = values.f;
  if (!isDate(day)) return null;
  return (
    <p className="onday" id="f-onday">
      <Icon n="calendar" size={18} />
      <span>{t("Goes on {day}", { day: longDay(day) })}</span>
      <button
        type="button"
        className="btn small-btn"
        id="f-noday"
        onClick={() => {
          change(({ f }) => ({ f: { ...f, day: "", time: "" } }));
          document.getElementById("f-where")?.focus();
        }}
      >
        <Icon n="close" size={16} /> {t("No day")}
      </button>
    </p>
  );
}

/** startOver: throw the draft away and begin with an empty form. */
export function NewPlaceForm({ form, startOver }: { form: PlaceForm; startOver: () => void }) {
  const t = useT();
  const { values, change, filledIn, problem } = form;
  const asksForStay = useApp((s) => s.formCat === "stay"); // ("Add where you stay": there is nothing to choose)
  return (
    <form className="form fill" id="f" onSubmit={form.submit} noValidate>
      <DraftNotice form={form} startOver={startOver} />
      {values.f.cat !== "stay" && <OnDay form={form} />}
      <Where
        at={values.ll}
        label={filledIn.spot}
        address={values.f.address}
        links={values.links}
        setLinks={(next) => change((now) => ({ links: next(now.links) }))}
        hasName={!!values.f.name.trim()}
        sought={form.sought}
        onPick={filledIn.choose}
        onName={filledIn.nameIt}
      >
        <Twin
          twin={form.twin}
          onOpen={() => {
            const { id } = form.twin!;
            form.settle(); // (it is found: what was typed to find it is no draft)
            useApp.getState().openDetail(id);
          }}
        />
      </Where>
      <NameField form={form} />
      {!(asksForStay && values.f.cat === "stay") && (
        <CatPick
          value={values.f.cat && catOf(values.f.cat)}
          onChange={filledIn.setCategory}
          missing={problem?.field === "cat" && !values.f.cat}
        />
      )}
      {values.f.cat === "stay" && <StayFields form={form} />}
      {/* The day it was begun from, where one sees it and can take it out. */}
      {form.hasDay && values.f.cat !== "stay" && <PlanFields form={form} />}
      <MoreDetails
        form={form}
        isOpen={!!form.draft && hasDetails(form)}
        hint={form.hasDay ? t("address, notes, photos, booking…") : t("day, address, notes, photos, booking…")}
      >
        <UsualFields form={form} />
        <RareFields form={form} />
      </MoreDetails>
      <SaveBar form={form} />
    </form>
  );
}
