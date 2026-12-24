// Finds the handler for a method and path. Used for a trip's API (worker/trip/object.js) and the host's (worker/routes/setup.js).

/** {"PATCH doc/:col/:id": handler} → a list to search, most exact first: people/x before people/:id.
 *  @template H @param {Record<string, H>[]} modules */
export const table = (...modules) =>
  modules
    .flatMap((m) => Object.entries(m))
    .map(([key, handler]) => {
      const [method, path] = key.split(" ");
      return { method, parts: path.split("/"), handler };
    })
    .sort((a, b) => a.parts.filter(isName).length - b.parts.filter(isName).length);
const isName = (part) => part[0] === ":";

/** The route for a method and path, with its decoded parameters; null: none; "bad": not a well-formed path.
 *  @template H @param {{method: string, parts: string[], handler: H}[]} routes @param {string} method @param {string} path
 *  @returns {{handler: H, params: Record<string, string>} | null | "bad"} */
export function match(routes, method, path) {
  let sent;
  try {
    sent = path.split("/").map(decodeURIComponent);
  } catch {
    return "bad";
  }
  for (const { method: m, parts, handler } of routes)
    if (
      m === method &&
      parts.length === sent.length &&
      parts.every((p, i) => (isName(p) ? sent[i] !== "" : p === sent[i]))
    )
      return {
        handler,
        params: Object.fromEntries(parts.flatMap((p, i) => (isName(p) ? [[p.slice(1), sent[i]]] : []))),
      };
  return null;
}
