import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * File storage for payment slips (spec §18). Local disk driver: a Docker volume on the VPS.
 * Keys are random and never contain personal data. (S3/R2 driver: later, same interface.)
 */
function root(): string {
  return path.resolve(process.env.STORAGE_LOCAL_DIR || "./.storage");
}

function safePath(key: string): string {
  if (!/^[a-z]+\/\d{4}\/\d{2}\/[0-9a-f-]{36}(\.[a-z]+)?\.(webp|png|jpg)$/.test(key)) throw new Error("Bad storage key");
  return path.join(root(), key);
}

export function newKey(prefix: string, ext: string, suffix = ""): string {
  const d = new Date();
  return `${prefix}/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}${suffix}.${ext}`;
}

export async function putObject(key: string, data: Buffer): Promise<void> {
  const p = safePath(key);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, data, { flag: "wx", mode: 0o640 });
}

export async function getObject(key: string): Promise<Buffer> {
  return readFile(safePath(key));
}
