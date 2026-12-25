// The form for a new place: where it is, its name and its category. The rest waits under "More details".
import { useEffect, useState } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { catOf } from "../../lib/places";
import { CatPick } from "./CatPick";
import { DraftNotice, SaveBar } from "./FormBar";
import type { Values } from "./formValues";
import { MoreFields } from "./MoreFields";
import { turnTo } from "./page";
import { NameField } from "./parts";
import { StayFields } from "./StayFields";
import type { PlaceForm } from "./usePlaceForm";
import { Where } from "./Where";

/** Whether a draft holds anything that is shown under "More details". */
const hasDetails = ({ f: form, img, imgs }: Values) =>
  !!(
    form.about ||
    form.tips ||
    form.notes ||
    form.hours ||
    form.tags ||
    form.bookHow ||
    form.bookUrl ||
    form.bookRef ||
    form.day ||
    form.time ||
    img ||
    imgs.length
  );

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
  const { values, filledIn, problem } = form;
  const [moreOpen, setMoreOpen] = useState(() => !!form.draft && hasDetails(values));
  // What can't be saved as it is typed is in there.
  useEffect(() => {
    if (problem?.why === "unreadable") setMoreOpen(true);
  }, [problem]);
  return (
    <form className="form fill" id="f" onSubmit={form.submit} noValidate>
      <DraftNotice form={form} startOver={startOver} />
      <Where
        at={values.ll}
        label={filledIn.spot}
        address={values.f.address}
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
      <details className="more" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
        <summary>
          {t("More details")} <span className="small">{t("day, address, notes, photos, booking…")}</span>
        </summary>
        {/* (in a box of its own: browsers put what is in <details> into one of theirs, where a gap between the fields can't be set) */}
        {moreOpen && (
          <div className="morefields">
            <MoreFields form={form} />
          </div>
        )}
      </details>
      <button type="button" className="linkbtn toimport" id="f-import" onClick={() => turnTo(true)}>
        {t("Import places from a file")}
      </button>
      <SaveBar form={form} />
    </form>
  );
}
