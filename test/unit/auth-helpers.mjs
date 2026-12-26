// For the auth tests: a trip's database in memory, and a passkey made in software (no browser, no device).
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { sqliteDb } from "../../worker/trip/db.js";
import { createTrip } from "../../worker/trip/migrations.js";

/** A trip's (or, with sql, the Registry's) database in memory. In auth-runtime.mjs it is a real object's storage. */
export function memoryDb(sql) {
  if (/** @type {any} */ (globalThis).runtimeDb) return /** @type {any} */ (globalThis).runtimeDb(sql);
  // Loaded only here: Node.js warns that this part of it is new, and `npm run demo` uses the passkey below, and no database.
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const db = sqliteDb(new DatabaseSync(":memory:"));
  if (sql) for (const s of sql) db.run(s);
  else createTrip(db);
  return db;
}

const b64 = (b) => Buffer.from(b).toString("base64url");
const hash = (b) => createHash("sha256").update(b).digest();
const head = (major, n) =>
  n < 24
    ? Buffer.from([(major << 5) | n])
    : n < 256
      ? Buffer.from([(major << 5) | 24, n])
      : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
/** Just enough CBOR for an attestation object and a public key. */
function cbor(v) {
  if (typeof v === "number") return v < 0 ? head(1, -1 - v) : head(0, v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (v instanceof Uint8Array) return Buffer.concat([head(2, v.length), v]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

/** alg: -7 (ES256) or -257 (RS256). Each call can lie about anything: origin, rpId, type, flags, counter. */
export function softPasskey({ alg = -7, origin = "https://trips.example", counter = 0 } = {}) {
  const { publicKey, privateKey } =
    alg === -7
      ? generateKeyPairSync("ec", { namedCurve: "P-256" })
      : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });
  const un = (s) => Buffer.from(s, "base64url");
  const id = randomBytes(16);
  const cose = cbor(
    new Map(
      alg === -7
        ? [
            [1, 2],
            [3, alg],
            [-1, 1],
            [-2, un(jwk.x)],
            [-3, un(jwk.y)],
          ]
        : [
            [1, 3],
            [3, alg],
            [-1, un(jwk.n)],
            [-2, un(jwk.e)],
          ],
    ),
  );
  const parts = (type, challenge, o) => {
    const site = o.origin || origin;
    const flags = (o.up === false ? 0 : 1) | (o.uv === false ? 0 : 4) | (type === "webauthn.create" ? 0x40 : 0);
    const n = Buffer.alloc(4);
    n.writeUInt32BE(o.counter ?? counter);
    return {
      client: Buffer.from(JSON.stringify({ type: o.type || type, challenge, origin: site, crossOrigin: false })),
      data: Buffer.concat([hash(o.rpId || new URL(origin).hostname), Buffer.from([flags]), n]),
    };
  };
  const answer = (response) => ({
    id: b64(id),
    rawId: b64(id),
    type: "public-key",
    clientExtensionResults: {},
    response,
  });
  return {
    id: b64(id),
    create(options, o = {}) {
      const { client, data } = parts("webauthn.create", options.challenge, o);
      const authData = Buffer.concat([data, Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]);
      return answer({
        clientDataJSON: b64(client),
        attestationObject: b64(
          cbor(
            new Map([
              ["fmt", "none"],
              ["attStmt", new Map()],
              ["authData", authData],
            ]),
          ),
        ),
        transports: ["internal"],
      });
    },
    get(options, o = {}) {
      const { client, data } = parts("webauthn.get", options.challenge, o);
      return answer({
        clientDataJSON: b64(client),
        authenticatorData: b64(data),
        signature: b64(sign("sha256", Buffer.concat([data, hash(client)]), privateKey)),
        userHandle: o.userHandle ?? null,
      });
    },
  };
}
