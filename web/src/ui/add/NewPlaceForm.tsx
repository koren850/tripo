// The form for a new place: where it is, its name and its category. The rest waits under "More details".
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { catOf } from "../../lib/places";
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
function Twin({ twin }: { twin: PlaceForm["twin"] }) {
  const t = useT();
  if (!twin) return null;
  return (
    <p className="twin">
      <span>{t("“{name}” is already on the map.", { name: twin.name })}</span>{" "}
      <button type="button" className="btn" id="f-twin" onClick={() => useApp.getState().openDetail(twin.id)}>
        {t("Open it")}
      </button>
    </p>
  );
}

/** startOver: throw the draft away and begin with an empty form. */
export function NewPlaceForm({ form, startOver }: { form: PlaceForm; startOver: () => void }) {
  const t = useT();
  const { values, change, filledIn, problem } = form;
  return (
    <form className="form fill" id="f" onSubmit={form.submit} noValidate>
      <DraftNotice form={form} startOver={startOver} />
      <Where
        at={values.ll}
        label={filledIn.spot}
        address={values.f.address}
        links={values.links}
        setLinks={(next) => change((now) => ({ links: next(now.links) }))}
        hasName={!!values.f.name.trim()}
        onPick={filledIn.choose}
        onName={filledIn.nameIt}
      >
        <Twin twin={form.twin} />
      </Where>
      <NameField form={form} />
      <CatPick
        value={values.f.cat && catOf(values.f.cat)}
        onChange={filledIn.setCategory}
        missing={problem?.field === "cat" && !values.f.cat}
      />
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
