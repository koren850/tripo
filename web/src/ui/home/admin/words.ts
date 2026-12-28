// The site's log in words. The server writes down what happened in English (registry.log in worker/).
import { tk } from "../../../i18n";
import { own } from "../../../lib/own";

const ACTIONS: Record<string, string> = {
  "setup secret used": tk("Setup secret used"),
  "host signed in": tk("Signed in with a passkey"),
  "host passkey created with the setup secret": tk("New passkey made with the setup secret"),
  "host passkey added": tk("Passkey added"),
  "host passkey removed": tk("Passkey removed"),
  "host devices signed out": tk("Admin’s devices signed out"),
  "owner's invitation made": tk("Invitation for an owner made"),
  "trip opened as the host": tk("Trip opened as the admin"),
  "host joined a trip": tk("Joined a trip"),
  "trip created": tk("Trip created"),
  "assistant connected": tk("Assistant connected"),
  "assistant disconnected": tk("Assistant disconnected"),
  "assistant's address renewed": tk("New address for an assistant made"),
  "assistant may use every trip": tk("An assistant may work on every trip"),
  "assistant may use its own trips": tk("An assistant may only work on trips it made"),
  "assistant made a trip": tk("An assistant made a trip"),
  "trip active": tk("Trip brought back"),
  "trip archived": tk("Trip archived"),
  "owner set trip active": tk("Trip made active again by an owner"),
  "owner set trip archived": tk("Trip archived by an owner"),
  "trip deleted": tk("Trip deleted"),
};
/** What happened, in English for t(). One that this version doesn't know is shown as it was written. */
export const wordsOf = (action: string) => own(ACTIONS, action) || action;
