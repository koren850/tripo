// The language of the person signed in: chosen on one device, it follows them to the others. The choice counts here at once,
// also without a connection, and the server hears of it as soon as it can. (The texts themselves: i18n/index.ts.)
import { deviceLang, isLang, lang, setLang } from "../i18n";
import { hasPack } from "../i18n/packs";
import { call } from "./calls";
import { local } from "./here";
import { docOf, memory } from "./memory";
import { publishInNewLanguage } from "./publish";
import { useApp } from "./store";
import { pull } from "./sync";

let chosenHere = false; // chosen on this device during this session: don't let a stale server value override it
/** The person chose a language: use it here now, and on their other devices too. */
export async function chooseLang(code: string) {
  if (!isLang(code)) return;
  chosenHere = true;
  local.set("lang", code);
  local.set("langChosen", "1");
  await setLang(code, true);
  publishInNewLanguage();
  pull(true).catch(() => {}); // this language's translations (and its dictionary)
  const { meId } = useApp.getState();
  if (!meId) return;
  oweLang(`${meId} ${code}`);
  if (memory.meConfirmed) tellLang(meId); // (else whoAmI does, once it is sure whose choice this is)
}

// The choice that the server doesn't have yet: "<person> <language>".
let unnoted = ""; // …when the phone can't note it
let declined = ""; // …that the server doesn't take
let telling = false;
const oweLang = (what: string) => {
  local.set("langOwed", what);
  unnoted = (local.get("langOwed") || "") === what ? "" : what;
};
const langOwed = () => unnoted || local.get("langOwed") || "";
/** Save the choice to the person, so their other devices follow. It is owed until the server has it: a choice made without
 *  a connection must not be undone by what the server still says. It may have been made in another tab, so the owed one is
 *  sent, not this tab's. One request at a time: of two choices the last one counts. Answers whether one is owed. */
export function tellLang(meId: string): boolean {
  const owed = langOwed();
  const [who, code] = owed.split(" ");
  if (!code) return false;
  if (who !== meId) {
    oweLang(""); // somebody else's, who was signed in here before
    return false;
  }
  if (code === lang()) chosenHere = true; // an answer asked for before this one arrived may still name the older language
  if (telling || declined === owed) return true;
  telling = true;
  call("POST", "me", { lang: code })
    .then(
      () => {
        if (langOwed() === owed) oweLang("");
      },
      ({ status, code: error }) => {
        const refused = status >= 400 && status < 500 && status !== 429 && error !== "unavailable";
        if (refused) declined = owed; // not again until the next start
      },
    )
    .finally(() => {
      telling = false;
      if (!memory.over && langOwed() !== owed) tellLang(meId);
    });
  return true;
}
/** Whether there are texts for it: the trip's own, or those that come with the app. */
const isOffered = (code: string) => code === "en" || !!docOf("i18n", code)?.data || hasPack(code);
/** The language to use, when the server says this one. English is also what it says of someone who never chose: then it is
 *  the one they chose on this device, in another trip or on the home page, if there are texts for it. (So a device where another
 *  language was chosen keeps it when they choose English on another one.) */
function wanted(theirs: string): string {
  const onDevice = theirs === "en" && local.get("langChosen") !== "1" ? deviceLang() : null;
  return onDevice && isOffered(onDevice) ? onDevice : theirs;
}
/** The person's language follows them across devices. One that there are no texts for (any more) is English, once the trip
 *  is here and can tell. Answers whether this device switches now; it then fetches the texts in it. */
export function followLang(theirs: string | undefined): boolean {
  if (!isLang(theirs) || chosenHere) return false;
  let code = wanted(theirs);
  if (!isOffered(code)) {
    if (!memory.docs.size) return false;
    code = "en";
  }
  if (code === lang()) return false;
  local.set("lang", code);
  setLang(code)
    .then(() => pull(true))
    .catch(() => {});
  return true;
}
