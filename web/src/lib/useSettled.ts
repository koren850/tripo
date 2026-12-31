import { useEffect, useState } from "react";

/** A text once it has stayed the same for a moment, for a screen reader: while somebody types a date, every digit makes
 *  another message. Nothing to say counts at once. */
export function useSettled(text: string, ms = 1000) {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    if (!text) return setSettled("");
    const timer = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(timer);
  }, [text, ms]);
  return text && settled;
}
