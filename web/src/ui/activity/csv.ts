// The history as a CSV file, for its owner's spreadsheet.
import { fetchActivity, type Entry } from "../../data/sync";
import { isMoment } from "./when";

const PAGE = 500;

/** Everything that fits the filters, newest first: up to 5,000 entries. */
export async function allEntries(filters: { who: string; kind?: string; q?: string }) {
  const all: Entry[] = [];
  let before: number | undefined;
  for (let page = 0; page < 10; page++) {
    const rows = await fetchActivity({ limit: PAGE, ...filters, before });
    all.push(...rows);
    if (rows.length < PAGE) break;
    before = rows[rows.length - 1].id;
  }
  return all;
}

/** A spreadsheet runs what starts with one of these as a formula, and names are typed by anyone: an apostrophe makes it
 *  text. */
const cell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^[=+\-@\t\r]/, "'$&")
    .replace(/"/g, '""')}"`;

/** The entries as the text of a CSV file. author: the name to write for who did it. */
export function csvOf(entries: Entry[], author: (entry: Entry) => string) {
  const lines = entries.map((entry) =>
    [
      isMoment(entry.at) ? new Date(entry.at).toISOString() : "",
      author(entry),
      entry.action,
      entry.name,
      entry.doc_id,
      JSON.stringify(entry.changes),
    ]
      .map(cell)
      .join(","),
  );
  return [["when", "who", "action", "what", "id", "changes"].join(","), ...lines].join("\n");
}

/** Hand the file to the person. The mark in front (\ufeff) tells Excel that it is UTF-8. */
export function saveCsv(text: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
