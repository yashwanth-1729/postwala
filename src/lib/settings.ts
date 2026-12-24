// Server-only: every setting is read here, so a missing one has a name and a reason instead of a crash somewhere.
import "server-only";

const env = (name: string): string => process.env[name]?.trim() ?? "";

export const MIN_PASSWORD = 12;

/** Where this runs. Vercel tells its own address, so there it can stay unset. */
export function siteUrl(): string {
  const own = env("APP_URL").replace(/\/+$/, "");
  if (own) return own;
  const vercel = env("VERCEL_PROJECT_PRODUCTION_URL");
  return vercel ? `https://${vercel}` : "http://localhost:3000";
}

export const supabaseUrl = (): string => env("SUPABASE_URL").replace(/\/+$/, "");
export const ownerPassword = (): string => env("OWNER_PASSWORD");

/** 32 bytes, written as 64 hex characters. */
export function appSecret(): Buffer | null {
  return /^[0-9a-f]{64}$/i.test(env("APP_SECRET")) ? Buffer.from(env("APP_SECRET"), "hex") : null;
}

export interface Missing {
  name: string;
  why: string;
}

/** What still has to be set before anyone can log in. Names only, never a value. */
export function missingSettings(): Missing[] {
  const out: Missing[] = [];
  if (!/^https?:\/\/[^/\s]+$/.test(supabaseUrl())) out.push({ name: "SUPABASE_URL", why: "Your Supabase project's address, like https://abcd.supabase.co" });
  if (!env("SUPABASE_SERVICE_ROLE_KEY")) out.push({ name: "SUPABASE_SERVICE_ROLE_KEY", why: "The service role key from the same page in Supabase" });
  if (!appSecret()) out.push({ name: "APP_SECRET", why: "64 hex characters. Make them with: openssl rand -hex 32" });
  if (ownerPassword().length < MIN_PASSWORD) out.push({ name: "OWNER_PASSWORD", why: `The password you log in with, ${MIN_PASSWORD} characters or more` });
  if (!/^https?:\/\/[^/\s]+$/.test(siteUrl())) out.push({ name: "APP_URL", why: "This site's address without a slash at the end, like https://post.example.com" });
  return out;
}
