// How the export and the import answer.
import { fail } from "../../lib/schema.ts";

/** Unlike answer() in worker/http.ts: here the body of an error has its status too. */
export const answer = (result: { error?: string; status?: number; [field: string]: unknown }) =>
  Response.json(result, { status: result.error ? result.status : 200, headers: { "Cache-Control": "no-store" } });
/** The answer for an error (ERRORS in lib/schema.ts). */
export const refuse = (error: string, message?: string) => answer(fail(error, message));
