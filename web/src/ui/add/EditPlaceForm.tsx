// The form for a place that is on the map: its fields, the rarely used ones folded, and Delete for who may. (Others read who can.)
import { field, useT } from "../../i18n";
import { CATS, catName } from "../../lib/places";
import { useMayDelete } from "../../lib/roster";
import { removePlace } from "../detail/remove";
import { DeletePlace, DraftNotice, GoneNotice, SaveBar, TranslationNotice } from "./FormBar";
import { MoreDetails, RareFields, UsualFields, rareFilled } from "./MoreFields";
import { NameField } from "./parts";
import { StayFields } from "./StayFields";
import type { PlaceForm } from "./usePlaceForm";
import { Where } from "./Where";

/** id: the place. startOver: throw the draft away and begin with the place as it is now. */
export function EditPlaceForm({ id, form, startOver }: { id: string; form: PlaceForm; startOver: () => void }) {
  const t = useT();
  const mayDelete = useMayDelete(form.start);
  const { values, change, filledIn } = form;
  const filled = rareFilled(values);
  const name = field(form.start, "name");
  return (
    <form className="form fill" id="f" onSubmit={form.submit} noValidate>
      <GoneNotice form={form} />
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
        links={values.links}
        setLinks={(next) => change((now) => ({ links: next(now.links) }))}
        hasName={!!values.f.name.trim()}
        onPick={filledIn.choose}
        onName={filledIn.nameIt}
      />
      {values.f.cat === "stay" && <StayFields form={form} />}
      <UsualFields form={form} />
      {values.f.cat === "stay" ? (
        <RareFields form={form} />
      ) : (
        <MoreDetails
          form={form}
          isOpen={!!form.draft && rareFilled(values) !== rareFilled(form.opened)}
          hint={filled ? t("filled in: {n}", { n: filled }) : t("good for, keywords, booking…")}
        >
          <RareFields form={form} />
        </MoreDetails>
      )}
      {form.isGone ? null : mayDelete ? (
        <DeletePlace
          name={name}
          onDelete={() => {
            if (removePlace(id, name)) form.settle();
          }}
        />
      ) : (
        <p className="small" id="f-nodel">
          {t("Only an owner, or who added it, can delete this place.")}
        </p>
      )}
      <SaveBar form={form} />
    </form>
  );
}
