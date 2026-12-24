// What is in the file, before anything is added: how many places, the category of each group, and a tick for each place.
import { useT, tn } from "../../../i18n";
import { MAX_PLACES } from "../../../lib/importers";
import { CATS, SUBS, catName, hasPos, subName, type Place } from "../../../lib/places";
import type { Open } from "../page";
import { groupOf, type Cat, type Row } from "../plan";
import { PlaceLine } from "./PlaceLine";
import { places } from "./words";

/** A folder or type of the file, and the category its places get. */
function Group({ label, n, value, onChange }: { label: string; n: number; value: Cat; onChange: (c: Cat) => void }) {
  return (
    <label className="group">
      <span>
        <b>{label}</b> <span className="small">{places(n)}</span>
      </span>
      <select
        value={`${value.cat}/${value.sub}`}
        onChange={(e) => {
          const [cat, sub] = e.target.value.split("/");
          onChange({ cat, sub });
        }}
      >
        {Object.keys(CATS).map((cat) => [
          <option key={cat} value={`${cat}/`}>
            {catName(cat)}
          </option>,
          ...(SUBS[cat] || []).map(([sub]) => (
            <option key={sub} value={`${cat}/${sub}`}>
              {subName(cat, sub)} ({catName(cat)})
            </option>
          )),
        ])}
      </select>
    </label>
  );
}

/** What the file has, in numbers, and why some of it isn't ticked. */
function Sums({ open: { rows, lines, more } }: { open: Open }) {
  const t = useT();
  const twins = rows.filter((r) => r.twin).length;
  const again = rows.filter((r) => r.again).length;
  const withoutPin = rows.filter((r) => !hasPos(r.p as Place)).length;
  return (
    <ul className="sums" id="i-sums">
      <li>{t("{places} in the file", { places: places(rows.length) })}</li>
      {twins > 0 && (
        <li>
          {tn(
            twins,
            "{n} is already on the map, so it isn’t ticked",
            "{n} are already on the map, so they aren’t ticked",
          )}
        </li>
      )}
      {again > 0 && (
        <li>
          {tn(
            again,
            "{n} is in the file twice, so the second isn’t ticked",
            "{n} are in the file twice, so the second ones aren’t ticked",
          )}
        </li>
      )}
      {withoutPin > 0 && (
        <li>
          {tn(
            withoutPin,
            "{n} has no position: it comes into the list without a pin",
            "{n} have no position: they come into the list without a pin",
          )}
        </li>
      )}
      {lines > 0 && (
        <li>
          {tn(
            lines,
            "{n} line or area is left out: only points can come in",
            "{n} lines and areas are left out: only points can come in",
          )}
        </li>
      )}
      {more > 0 && (
        <li>{t("Only the first {n} are shown. Split the file to bring in the rest.", { n: MAX_PLACES })}</li>
      )}
    </ul>
  );
}

/** What is in the file, before it is added. cats: the category chosen for each group. onOther: another file is wanted. */
export function Review({
  open,
  cats,
  owner,
  setCats,
  setRows,
  onAdd,
  onOther,
}: {
  open: Open;
  cats: Record<string, Cat>;
  owner: boolean;
  setCats: (c: Record<string, Cat>) => void;
  setRows: (r: Row[]) => void;
  onAdd: () => void;
  onOther: () => void;
}) {
  const t = useT();
  const { rows, count } = open;
  const ticked = rows.filter((r) => r.on).length;
  const groups = Object.keys(cats).filter(Boolean);
  const rest = rows.filter((r) => !groupOf(r.p, cats)).length;
  const tick = (which: (r: Row) => boolean) => setRows(rows.map((r) => ({ ...r, on: which(r) })));
  return (
    <>
      <div className="fileline">
        <b>{open.file}</b>
        <button type="button" className="btn" id="i-other" onClick={onOther}>
          {t("Another file")}
        </button>
      </div>
      <Sums open={open} />
      <fieldset className="groups">
        <legend>{t("Category")}</legend>
        {groups.map((group) => (
          <Group
            key={group}
            label={group}
            n={count.get(group) || 0}
            value={cats[group]}
            onChange={(c) => setCats({ ...cats, [group]: c })}
          />
        ))}
        {rest > 0 && (
          <Group
            label={groups.length ? t("The others") : t("All of them")}
            n={rest}
            value={cats[""]}
            onChange={(c) => setCats({ ...cats, "": c })}
          />
        )}
      </fieldset>
      <div className="listhead">
        <h3>{t("Places")}</h3>
        <button type="button" className="btn" id="i-all" onClick={() => tick((r) => !r.twin && !r.again)}>
          {t("All new ones")}
        </button>
        <button type="button" className="btn" id="i-none" onClick={() => tick(() => false)}>
          {t("None")}
        </button>
      </div>
      <ul className="incoming" id="i-rows">
        {rows.map((r) => (
          <PlaceLine
            key={r.n}
            row={r}
            onChange={(yes) => setRows(rows.map((x) => (x.n === r.n ? { ...x, on: yes } : x)))}
          />
        ))}
      </ul>
      {!owner && (
        <p className="note" id="i-owner">
          {t("Only the trip’s owner can take an import back, so check the list first.")}
        </p>
      )}
      <div className="formbar">
        <span className="small" role="status">
          {ticked ? "" : t("Nothing is ticked.")}
        </span>
        <button type="button" className="btn primary" id="i-add" disabled={!ticked} onClick={onAdd}>
          {tn(ticked, "Add {n} place", "Add {n} places")}
        </button>
      </div>
    </>
  );
}
