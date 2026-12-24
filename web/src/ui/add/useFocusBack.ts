// A question in place of the button that asked it ("Discard" → "Throw away what you typed?"): once it is closed, the focus
// goes back to that button. Without this it would be nowhere, and the Tab key would start at the top of the page.
import { useEffect, useRef } from "react";

/** The ref for the button that asks. asking: whether its question is open. */
export function useFocusBack(asking: boolean) {
  const button = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(asking);
  useEffect(() => {
    if (wasAsking.current && !asking) button.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  return button;
}
