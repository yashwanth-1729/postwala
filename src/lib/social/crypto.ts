// Server-only: seals the network tokens before they are stored, and signs the "connect" round trip.
// The key is made from the host's master key with its own label, so nothing else locked with the master key shares it.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { host } from "./host";

function key(): Buffer | null {
  const master = host.masterKey();
  return master ? Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), "social-v1", 32)) : null;
}

export const canSeal = (): boolean => key() !== null;

/** `purpose` is bound in, so text sealed for one thing cannot be used as another. Throws without a key: never store it open. */
export function seal(value: unknown, purpose: string): string {
  const k = key();
  if (!k) throw new Error("no key to seal with");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["s1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function open<T>(sealed: string, purpose: string): T | null {
  const k = key();
  const [version, iv, tag, body] = sealed.split(".");
  if (!k || version !== "s1" || !iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")) as T;
  } catch {
    return null;
  }
}
