import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { passwordIsRight, sessionCookie, sessionValue } from "@/lib/session";
import { missingSettings, supabaseUrl } from "@/lib/settings";

const json = (body: unknown, status = 200, cookie?: string) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) } });

/** Eight wrong tries from one address, then a quarter of an hour of nothing. The address is stored as a hash. */
async function mayTry(req: Request): Promise<boolean | null> {
  const from = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  const db = createClient(supabaseUrl(), process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("social_login_try", { p_from: createHash("sha256").update(from.trim()).digest("hex") });
  return error ? null : data === true;
}

export async function POST(req: Request) {
  // Only this site's own page can send this type without the browser asking first.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Not found" }, 404);
  if (missingSettings().length) return json({ error: "Finish the setup first." }, 503);
  const allowed = await mayTry(req);
  if (allowed === null) return json({ error: "The database is not ready. Run supabase/schema.sql, then try again." }, 503);
  if (!allowed) return json({ error: "Too many tries. Wait 15 minutes." }, 429);
  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  if (!passwordIsRight(body?.password)) return json({ error: "That is not the password." }, 401);
  return json({ ok: true }, 200, sessionCookie(sessionValue()));
}

export async function DELETE() {
  return json({ ok: true }, 200, sessionCookie(null));
}
