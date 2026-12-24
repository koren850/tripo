// The import token for scripts/import-trip.mjs, made in the browser, because only a browser can ask for a passkey.
// Sign in as the trip's owner first (open the invitation, press Join). Then open <site>/setup in the same browser, paste
// this whole file into the console and press Enter: it adds two buttons to the page. The first creates the owner's passkey
// (or asks for the one there is) and makes the token; the second copies it. The token is never shown.
// It opens one import into one empty trip, for an hour. docs/MIGRATE.md has the whole move.
(() => {
  const add = (tag, text) => {
    const e = document.createElement(tag);
    e.textContent = text;
    box.append(e);
    return e;
  };
  const box = document.createElement("section");
  document.querySelector("main").prepend(box);
  add("h2", "Import token");
  const label = add("label", "Page address of the empty trip, without slashes");
  const slug = add("input", "");
  const go = add("button", "Make the token");
  const copy = add("button", "Copy the token");
  const said = add("p", ""); // what happened, or what went wrong
  label.htmlFor = slug.id = "import-slug";
  slug.placeholder = "lisbon-2027";
  copy.hidden = true;
  const call = async (path, body) => {
    const response = await fetch(
      path,
      body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    );
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${response.status} ${answer.error || ""} ${answer.message || ""}`);
    return answer;
  };
  go.onclick = async () => {
    copy.hidden = true;
    try {
      const at = await call(`/api/at/${slug.value.trim()}`).catch(() => {
        throw new Error(
          "This browser is not signed in to a trip with that address: open the owner's invitation here first.",
        );
      });
      const api = `/t/${at.id}/api`;
      const { me } = await call(`${api}/docs`);
      const create = me.passkey === "create";
      const options = await call(`${api}/passkeys/options`, { purpose: create ? "create" : "confirm" });
      const key = create
        ? await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) })
        : await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) });
      await call(`${api}/passkeys${create ? "" : "/confirm"}`, { response: key.toJSON() });
      const { token, until } = await call(`${api}/import/token`, {});
      copy.onclick = async () => {
        await navigator.clipboard.writeText(token);
        said.textContent = "Copied.";
      };
      copy.hidden = false;
      said.textContent = `${create ? "Passkey created. " : ""}The token is ready, until ${new Date(until).toLocaleTimeString()}.`;
    } catch (e) {
      said.textContent = e.message;
    }
  };
})();
