// The host of the test install (test/local.sh runs it once): the setup secret, a passkey, and its sign-in for the tests.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { newHost } from "./api/helpers.mjs";

const host = await newHost();
writeFileSync(join(process.env.STATE, "host.json"), JSON.stringify(Object.fromEntries(host.jar)), { mode: 0o600 });
