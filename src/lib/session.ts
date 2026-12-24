// Server-only: one owner, one password. The cookie holds only an end time and a signature, and both stop working when the password
// or APP_SECRET changes.
import "server-only";
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { appSecret, ownerPassword, siteUrl } from "./settings";

export const SESSION_COOKIE = "postwala";
const DAYS = 30;

const digest = (text: string) => createHash("sha256").update(text).digest();

export function passwordIsRight(given: unknown): boolean {
  const real = ownerPassword();
  return typeof given === "string" && real.length > 0 && timingSafeEqual(digest(given), digest(real));
}

function sign(until: string): Buffer | null {
  const secret = appSecret();
  if (!secret || !ownerPassword()) return null;
  const key = Buffer.from(hkdfSync("sha256", secret, digest(ownerPassword()), "session-v1", 32));
  return createHmac("sha256", key).update(until).digest();
}

export function sessionValue(now = Date.now()): string | null {
  const until = String(now + DAYS * 86_400_000);
  const signature = sign(until);
  return signature && `${until}.${signature.toString("base64url")}`;
}

export function sessionIsValid(value: string | undefined, now = Date.now()): boolean {
  const [until, given] = (value ?? "").split(".");
  if (!until || !given || !/^\d{13}$/.test(until) || Number(until) < now) return false;
  const expected = sign(until);
  const signature = Buffer.from(given, "base64url");
  return !!expected && signature.length === expected.length && timingSafeEqual(signature, expected);
}

/** `value` null logs out. */
export function sessionCookie(value: string | null): string {
  const secure = siteUrl().startsWith("https:") ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? DAYS * 86_400 : 0}${secure}`;
}

export function cookieOf(req: Request, name: string): string | undefined {
  const pair = (req.headers.get("cookie") ?? "").split(/;\s*/).find((p) => p.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}
