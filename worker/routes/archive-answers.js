// How the export and the import answer.
import { fail } from "../../lib/schema.js";

/** Unlike answer() in worker/http.js: here the body of an error has its status too. */
export const answer = (result) =>
  Response.json(result, { status: result.error ? result.status : 200, headers: { "Cache-Control": "no-store" } });
/** The answer for an error (ERRORS in lib/schema.js). @param {string} error @param {string} [message] */
export const refuse = (error, message) => answer(fail(error, message));
