// What a search result, a pasted link, "I'm here" or a point on the map fills in. It gives way to what the next one says; what
// the person typed or chose themselves stays.
import { useEffect, useRef, useState } from "react";
import { SUBS } from "../../lib/places";
import type { Form } from "./formValues";
import { guessCat } from "./guess";
import type { Change } from "./usePlaceValues";
import type { Chosen } from "./useFindPlace";

/** What was filled in last, to tell it from what was typed. catChosen: the person chose the category. catGuessed: the name
 *  that was typed says which it is. */
export type Filled = { name: string; address: string; catChosen: boolean; catGuessed?: boolean };

/** The form's fields after a place was chosen, and what of them was filled in. isEdit: the form is for a place that is on
 *  the map already. */
export function fillIn(form: Form, filled: Filled, chosen: Chosen, isEdit: boolean): { form: Form; filled: Filled } {
  const next = { ...form };
  const now = { ...filled };
  if (chosen.name && (!form.name.trim() || form.name === filled.name)) next.name = now.name = chosen.name.slice(0, 120);

  // In an edit a result's address replaces the old one: it is the same place, found again. A bare point has none to give.
  const isOurs = !!filled.address && form.address === filled.address;
  const mayReplace = chosen.address ? isEdit || !form.address.trim() || isOurs : isOurs;
  if (mayReplace) next.address = now.address = (chosen.address || "").slice(0, 200);

  const guess = isEdit || filled.catChosen ? null : guessCat(chosen.tag);
  if (guess) {
    Object.assign(next, guess);
    now.catGuessed = false; // (known better than by a name)
  }
  return { form: next, filled: now };
}
/** The category that a typed name speaks of ("Café Azul"), while nothing better says which it is. It goes again with the
 *  name. null: it stays as it is. */
export function catFromName(form: Form, filled: Filled, name: string) {
  if (filled.catChosen || (form.cat && !filled.catGuessed)) return null;
  return guessCat(name) ?? { cat: "", sub: "" };
}

/** id null: a new place. hasCat: the form was opened for a category that was asked for. sought: the name it has from a
 *  search of the list; the real one takes its place. */
export function useFilledIn(
  form: Form,
  change: Change,
  { id, hasCat, sought }: { id: string | null; hasCat: boolean; sought: string },
) {
  const [spot, setSpot] = useState(""); // how the position was found, when it has no name of its own
  const filled = useRef<Filled>({ name: sought, address: "", catChosen: !id && hasCat });
  const latest = useRef(form); // (an answer comes later than the drawing that asked for it)
  latest.current = form;

  /** A place was chosen, with its position. */
  const choose = (chosen: Chosen) => {
    const next = fillIn(latest.current, filled.current, chosen, !!id);
    filled.current = next.filled;
    setSpot(chosen.label);
    change({ f: next.form, ll: { lat: chosen.lat, lng: chosen.lng } });
  };
  // The name may also be there from the start (a search that found nothing).
  useEffect(() => {
    if (id) return;
    const guess = catFromName(latest.current, filled.current, form.name);
    if (!guess || guess.cat === latest.current.cat) return;
    filled.current.catGuessed = !!guess.cat;
    change((now) => ({ f: { ...now.f, ...guess } }));
  }, [form.name]);
  /** A link gave a name, but no position. */
  const nameIt = (given: string) => {
    const now = latest.current.name;
    if (now.trim() && now !== filled.current.name) return;
    const name = given.slice(0, 120);
    filled.current.name = name;
    change((now) => ({ f: { ...now.f, name } }));
  };
  /** The person chose a category. The sub-category goes with the old one, unless the new one has it too. */
  const setCategory = (cat: string) => {
    filled.current.catChosen = true;
    change(({ f }) => ({ f: { ...f, cat, sub: SUBS[cat]?.some(([key]) => key === f.sub) ? f.sub : "" } }));
  };
  return { spot, choose, nameIt, setCategory };
}
