// Words that several screens of the import use.
import { tn } from "../../../i18n";

/** "1 place", "12 places" */
export const places = (n: number) => tn(n, "{n} place", "{n} places");
/** "Azul, Verde and 12 more" */
export function some(names: string[]) {
  const first = names.slice(0, 2).join(", ");
  const rest = names.length - 2;
  return rest > 0 ? tn(rest, "{names} and {n} more", "{names} and {n} more", { names: first }) : first;
}
