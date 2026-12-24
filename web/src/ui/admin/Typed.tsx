// A text box for a value that is stored otherwise than it is typed.
import { useState, type InputHTMLAttributes } from "react";

/** A box for a value like a list ("a, b") or a number ("7,5"). It shows what is typed for as long as that stands for the
 *  value: a comma or space just typed stays, and a value set from elsewhere (Undo) is shown.
 *  show: the value as text. read: the value that a text stands for. */
export function Typed<V>({
  value,
  show,
  read,
  onValue,
  ...input
}: {
  value: V;
  show: (value: V) => string;
  read: (text: string) => V;
  onValue: (value: V) => void;
} & InputHTMLAttributes<HTMLInputElement>) {
  const [text, setText] = useState(() => show(value));
  const stillStands = JSON.stringify(read(text)) === JSON.stringify(value);
  return (
    <input
      {...input}
      value={stillStands ? text : show(value)}
      onChange={(e) => {
        setText(e.target.value);
        onValue(read(e.target.value));
      }}
    />
  );
}
