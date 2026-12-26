// The form of a member of the trip, who may change only the notes of a place and whether it is done. They write notes on the
// place's page (ui/detail/Notes.tsx); this is for who had the form open when they became a member: what they typed stays.
import { DraftNotice, GoneNotice, SaveBar, TranslationNotice } from "./FormBar";
import { DoneBox, NotesField } from "./parts";
import type { PlaceForm } from "./usePlaceForm";

/** Notes, and the tick "Done" (not for a stay). */
export function NotesOnlyForm({ form, startOver }: { form: PlaceForm; startOver: () => void }) {
  const { values, onField, submit } = form;
  return (
    <form className="form fill" id="f" onSubmit={submit}>
      <GoneNotice form={form} />
      <h3>{values.f.name}</h3>
      <DraftNotice form={form} startOver={startOver} />
      <TranslationNotice form={form} />
      <NotesField form={values.f} onField={onField} />
      {values.f.cat !== "stay" && (
        <div className="checks">
          <DoneBox form={values.f} onField={onField} />
        </div>
      )}
      <SaveBar form={form} />
    </form>
  );
}
