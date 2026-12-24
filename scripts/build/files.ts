// Small helpers for the steps of the build.
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Every file in a folder and in the folders below it. */
export const walk = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
/** The first `length` letters of a content's SHA-256: another content gets another version. */
export const shortHash = (content: string | Buffer, length: number) =>
  createHash("sha256").update(content).digest("hex").slice(0, length);
