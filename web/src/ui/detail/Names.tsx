// Some people by name: all of them when they are few, else the first ones and how many more, which opens the whole list.
import { useState } from "react";
import { names, useT } from "../../i18n";
import { FEW } from "../../lib/roster";

/** So many are named of a longer list. */
const FIRST = 2;

/** list: the names. say: puts them into their sentence. */
export function Names({ list, say }: { list: string[]; say: (names: string) => string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (list.length <= FEW) return <span>{say(names(list))}</span>;
  const short = t("{names} and {n} more", { names: list.slice(0, FIRST).join(", "), n: list.length - FIRST });
  return (
    <button type="button" className="namesbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
      {say(open ? names(list) : short)}
    </button>
  );
}
