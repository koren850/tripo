// The program of /setup, the host's own small page (the page itself: worker/host/page.ts). It is not part of the app and
// loads nothing of it, because it must work when the app doesn't open. One section of the page shows at a time: "in"
// (signing in), "create" (the passkey) or "home" (the trips). What this browser may do is asked of the server each time.
"use strict";

const byId = (id) => document.getElementById(id);
/** Say what went wrong, above everything else. "" takes it away. */
function showMessage(text) {
  byId("msg").textContent = text;
}

/** What to say for an error that comes without a message of its own. */
const PROBLEMS = {
  unauthorized: "That didn't work. Check it and try again.",
  rate_limited: "Too many tries. Wait 15 minutes.",
  exists: "Another trip has this address.",
};
/** Ask the server. Throws an Error to show, with the server's word for it in `code`. */
async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  if (response.ok) return answer;
  const text = answer.message || PROBLEMS[answer.error] || `Something went wrong (${response.status}).`;
  throw Object.assign(new Error(text), { code: answer.error });
}

/* ---------- passkeys ---------- */
/** Throws when this browser can't take the server's options as JSON. */
function needPasskeys() {
  if (!window.PublicKeyCredential?.parseCreationOptionsFromJSON)
    throw new Error("This browser is too old for passkeys. Update it, or use another one.");
}
/** Have the browser make a passkey: its answer, for the server to check. */
async function makePasskey(options) {
  needPasskeys();
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const made = await navigator.credentials.create({ publicKey }).catch((error) => {
    if (error.name !== "NotAllowedError") throw error;
    throw new Error("No passkey was created: it was cancelled, or this device has no screen lock.");
  });
  return made.toJSON();
}
/** Have the browser ask for a passkey it has: its answer, for the server to check. */
async function usePasskey(options) {
  needPasskeys();
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
  return (await navigator.credentials.get({ publicKey })).toJSON();
}
/** Do something serious: when the server wants the passkey again first, ask for it and do it once more. */
async function withFreshPasskey(work) {
  try {
    return await work();
  } catch (error) {
    if (error.code !== "passkey_needed") throw error;
    const options = await api("POST", "/api/host/passkeys/options", { purpose: "confirm" });
    await api("POST", "/api/host/passkeys/confirm", { response: await usePasskey(options) });
    return work();
  }
}

/* ---------- what is on the page ---------- */
/** Run this when a button is pressed or a form is sent. Its button rests meanwhile, and what goes wrong is said. */
function when(element, event, work) {
  const button = event === "submit" ? element.querySelector("button") : element;
  element.addEventListener(event, async (sent) => {
    sent.preventDefault();
    showMessage("");
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      const wasCancelled = error.name === "NotAllowedError";
      showMessage(wasCancelled ? "Cancelled, or no passkey for this site here." : error.message);
    }
    button.disabled = false;
  });
}
/** Show an invitation, below everything else. The server keeps only its hash, so it can't be shown again. */
function showInvitation(whoFor, address) {
  const link = document.createElement("a");
  link.href = address;
  link.textContent = address;
  const box = byId("link");
  box.replaceChildren(`${whoFor} It works once, for 7 days, and is shown only now: `, link);
  box.hidden = false;
  box.scrollIntoView();
}
/** One trip of the list, with a way back in for its owner. */
function tripRow(trip) {
  const row = document.createElement("li");
  const address = `/${trip.slug}/`;
  const about = ` · ${address}${trip.status === "active" ? "" : ` · ${trip.status}`}`;
  if (trip.status === "deleted") {
    row.append(trip.name + about);
    return row;
  }
  const link = document.createElement("a");
  link.href = `/#open/${trip.id}`; // (the host may not be in it: web/src/ui/home/Visit.tsx)
  link.textContent = trip.name;

  const consequence = document.createElement("p");
  consequence.id = `rescue-${trip.id}`;
  consequence.textContent = "Makes an invitation for a new passkey, which replaces the owner's older ones.";
  const button = document.createElement("button");
  button.className = "quiet";
  button.textContent = "The owner can't get in";
  button.setAttribute("aria-describedby", consequence.id);
  when(button, "click", async () => {
    const made = await withFreshPasskey(() => api("POST", `/api/trips/${trip.id}/owner-link`, {}));
    showInvitation(`For ${made.person.name}, to make a new passkey (this replaces the older ones).`, made.join);
  });
  const rescue = document.createElement("div");
  rescue.className = "rescue";
  rescue.append(button, consequence);
  row.append(link, about, rescue);
  return row;
}
/** Who this browser is to the site: {passkey?: "create" | "confirm"}, or null when it isn't signed in as the host. */
async function askWhoIAm() {
  try {
    return await api("GET", "/api/host");
  } catch (error) {
    if (error.code !== "unauthorized") throw error;
    return null;
  }
}
/** What the app's home page remembers of who is the host here (web/src/ui/home/remembered.ts) may be over: it asks anew. */
function forgetHome() {
  try {
    localStorage.removeItem("tm.home");
  } catch {
    /* no storage */
  }
}
/** Show the section that fits, with the trips when the host is in. */
async function show() {
  forgetHome();
  const me = await askWhoIAm();
  const isIn = !!me && !me.passkey;
  // Before anything is shown, because the main button says "first trip" or not. Without the list the rest still works.
  let trips = [];
  let listFailed = false;
  if (isIn)
    try {
      ({ trips } = await api("GET", "/api/trips"));
    } catch (error) {
      listFailed = true;
      showMessage(`Your trips can't be listed now. ${error.message}`);
    }
  byId("wait").hidden = true;
  byId("in").hidden = !!me && me.passkey !== "confirm";
  byId("create").hidden = me?.passkey !== "create";
  byId("home").hidden = !isIn;
  if (!isIn) return;
  const isNew = !listFailed && trips.length === 0;
  if (!isNew) byId("title").textContent = "Admin"; // no longer "Set up your site"
  byId("first").hidden = !isNew;
  byId("newTrip").textContent = isNew ? "Make your first trip" : "New trip";
  byId("trips").replaceChildren(...trips.map(tripRow));
}

/* ---------- the buttons ---------- */
const secretForm = byId("secret"); // not there once the setup secret is used up
if (secretForm)
  when(secretForm, "submit", async () => {
    await api("POST", "/setup", { secret: byId("s").value.trim() });
    byId("s").value = "";
    await show();
  });
when(byId("make"), "click", async () => {
  const options = await api("POST", "/api/host/passkeys/options", { purpose: "create" });
  await api("POST", "/api/host/passkeys", { response: await makePasskey(options) });
  await show();
});
when(byId("signin"), "click", async () => {
  const options = await api("POST", "/api/passkey/options");
  const signedIn = await api("POST", "/api/passkey", { response: await usePasskey(options) });
  if (signedIn.host) await show();
  else location.href = signedIn.slug ? `/${signedIn.slug}/` : "/"; // the passkey of a trip's owner
});
when(byId("new"), "submit", async () => {
  const made = await api("POST", "/api/trips", {
    name: byId("name").value,
    owner: byId("owner").value,
    slug: byId("slug").value.trim() || undefined,
  });
  byId("new").reset();
  await show();
  showInvitation("Your trip is ready. Open this link to join it as its owner.", made.join);
});
when(byId("out"), "click", async () => {
  await api("DELETE", "/api/host");
  forgetHome();
  location.reload(); // the page may be from before the setup secret was used up: then it would still ask for it first
});
show().catch((error) => showMessage(error.message));
