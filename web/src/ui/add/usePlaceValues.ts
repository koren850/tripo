// What the place form holds, as one object (formValues.ts says what is in it), and how its parts are changed.
import { useCallback, useState } from "react";
import type { Form, Values } from "./formValues";

type Part = Partial<Values>;
/** Change a part of what the form holds: change({ ll: null }). For a change that depends on what is there now, also when
 *  several come at once: change((now) => ({ imgs: [...now.imgs, photo] })). */
export type Change = (part: Part | ((now: Values) => Part)) => void;

type FieldEvent = { target: { value: string; checked?: boolean; type?: string } };
/** What to give a simple field's onChange: onField("name"). */
export type OnField = (key: keyof Form) => (e: FieldEvent) => void;

/** first: what the form starts with. */
export function usePlaceValues(first: Values) {
  const [values, setValues] = useState(first);
  const change: Change = useCallback(
    (part) => setValues((now) => ({ ...now, ...(typeof part === "function" ? part(now) : part) })),
    [],
  );
  const onField: OnField = (key) => (e) => {
    const { type, checked, value } = e.target;
    change((now) => ({ f: { ...now.f, [key]: type === "checkbox" ? !!checked : value } }));
  };
  return { values, change, onField };
}
