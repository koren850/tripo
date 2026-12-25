// The form for a place that is on the map: all its fields at once, and Delete for the trip's owner. (Others read who can.)
import { useApp } from "../../data/store";
import { field, useT } from "../../i18n";
import { CATS, catName } from "../../lib/places";
import { removePlace } from "../detail/remove";
import { DeletePlace, DraftNotice, SaveBar, TranslationNotice } from "./FormBar";
import { MoreFields } from "./MoreFields";
import { NameField } from "./parts";
import { StayFields } from "./StayFields";
import type { PlaceForm } from "./usePlaceForm";
import { Where } from "./Where";

/** id: the place. startOver: throw the draft away and begin with the place as it is now. */
export function EditPlaceForm({ id, form, startOver }: { id: string; form: PlaceForm; startOver: () => void }) {
  const t = useT();
  const isOwner = useApp((s) => s.role === "owner");
  const { values, filledIn } = form;
  const name = field(form.start, "name");
  return (
    <form className="form fill" id="f" onSubmit={form.submit} noValidate>
      <DraftNotice form={form} startOver={startOver} />
      <TranslationNotice form={form} />
      <NameField form={form} />
      <label>
        {t("Category")}
        <select id="f-cat" value={values.f.cat} onChange={(e) => filledIn.setCategory(e.target.value)}>
          {Object.keys(CATS).map((key) => (
            <option key={key} value={key}>
              {key === "stay" ? t("Stay (where someone sleeps)") : catName(key)}
            </option>
          ))}
        </select>
      </label>
      <Where
        at={values.ll}
        label={filledIn.spot}
        address={values.f.address}
        onPick={filledIn.choose}
        onName={filledIn.nameIt}
      />
      {values.f.cat === "stay" && <StayFields form={form} />}
      <MoreFields form={form} />
      {isOwner ? (
        <DeletePlace
          name={name}
          onDelete={() => {
            if (removePlace(id, name)) form.settle();
          }}
        />
      ) : (
        <p className="small" id="f-nodel">
          {t("Only an owner can delete this place.")}
        </p>
      )}
      <SaveBar form={form} />
    </form>
  );
}
