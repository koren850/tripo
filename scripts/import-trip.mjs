#!/usr/bin/env node
// Send an archive (an exported trip, or what scripts/legacy-export.mjs made) into a new, empty trip:
//   node scripts/import-trip.mjs <site> <archive.zip> <token file>
//   node scripts/import-trip.mjs <site> --cancel <token file>      give up an import that can't be finished
// The token file holds the import token the trip's owner makes in the app (one import, one hour). It is never given on the
// command line, where other programs could read it. If it stops half-way, run the same command again: it goes on from there.
import { openAsBlob, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cancelImport, importTrip, openArchive } from "../lib/archive.js";
import { parseToken } from "../lib/schema.js";

/** request(path, init) for one trip, signed with the import token. No answer in three minutes: lib/archive.js sends it again. */
export function tripRequest(site, token) {
  const url = new URL(site);
  const trip = parseToken(token);
  if (!trip) throw new Error("the token file does not hold an import token");
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    throw new Error("the site's address must start with https://");
  return (path, init = {}) =>
    fetch(`${url.origin}/t/${trip.tripId}/api/${path}`, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(180_000),
      headers: { ...init.headers, authorization: `Bearer ${token}` },
    });
}

/** What the archive holds, by the names the server uses in its answer. */
function countsOf(archive) {
  const alive = (col) => archive.docs.filter((d) => d.col === col && !d.deleted).length;
  return {
    places: alive("places"),
    marks: alive("marks"),
    languages: alive("i18n"),
    docs: archive.docs.length,
    history: archive.history.length,
    media: archive.media.length,
    people: archive.people.length,
  };
}

/** Say what is in the trip now, line by line beside what is in the file. Gives whether all of it arrived. */
function compare(archive, result, isRepeated) {
  let complete = !archive.skipped.length;
  for (const [what, inFile] of Object.entries(countsOf(archive))) {
    const arrived = result[what] === inFile;
    if (!arrived) complete = false;
    console.log(
      `${arrived ? "ok " : "NOT"} ${what}: ${inFile} in the file, ${result[what]} ${isRepeated ? "imported then" : "in the trip"}`,
    );
  }
  return complete;
}

/** Import the file into the trip and say what arrived. Exit code 2: something in the file is not in the trip. */
async function sendArchive(request, file) {
  const archive = await openArchive(await openAsBlob(file));
  if (archive.skipped.length) {
    const list = archive.skipped.map((s) => `  ${s.col}/${s.id}: ${s.why}`).join("\n");
    console.warn(`${archive.skipped.length} documents in the file can't be imported:\n${list}`);
  }
  const result = await importTrip(request, archive, {
    onProgress: ({ done, total }) => console.log(`photos: ${done} of ${total}`),
  });
  const isRepeated = !!result.alreadyImported;
  if (isRepeated)
    console.log(
      `This file was already imported into this trip, at ${new Date(result.alreadyImported).toISOString()}. Nothing was sent now. The counts below are from that import, not of what the trip holds now.`,
    );
  const complete = compare(archive, result, isRepeated);
  console.log(
    `${(result.bytes / 1e6).toFixed(1)} MB used${isRepeated ? " then" : ""}. You are now ${result.owner.name} in this trip; the others need an invitation each.`,
  );
  if (!complete) {
    console.error(
      isRepeated ? "Not everything in the file was imported." : "Not everything in the file is in the trip.",
    );
    process.exitCode = 2;
  }
}

async function main() {
  const [site, file, tokenFile] = process.argv.slice(2);
  if (!site || !file || !tokenFile) {
    console.error(`node scripts/import-trip.mjs <site> <archive.zip> <token file>
node scripts/import-trip.mjs <site> --cancel <token file>      give up an unfinished import`);
    process.exit(1);
  }
  try {
    if (statSync(tokenFile).mode & 0o077) console.warn(`Others on this computer can read ${tokenFile}: chmod 600 it.`);
    const request = tripRequest(site, readFileSync(tokenFile, "utf8").trim());
    if (file !== "--cancel") return await sendArchive(request, file);
    const cancelled = await cancelImport(request);
    console.log(
      cancelled ? "The import was cancelled. The trip is as it was before it." : "There was no unfinished import.",
    );
    process.exit(0);
  } catch (e) {
    const expired = "The import token is not valid any more: make a new one in the app and run this again.";
    console.error(e.code === "unauthorized" ? expired : e.message);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
