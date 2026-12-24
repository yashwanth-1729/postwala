import { connection } from "next/server";
import { clockAllowed, dailyUpkeep, runDue } from "@/lib/social/server";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Sending a video to YouTube takes a while. The database holds each job for six minutes, so a run must end before that. */
export const maxDuration = 300;

/** Called by the database's clock, every minute that something is due (docs/SOCIAL_POSTING.md). Returns counts only. */
export async function POST(req: Request) {
  await connection();
  try {
    if (!(await clockAllowed(req.headers.get("authorization")))) return json({ error: "Unauthorized" }, 401);
    const body = (await req.json().catch(() => null)) as { daily?: unknown } | null;
    if (body?.daily === true) await dailyUpkeep();
    return json({ ok: true, ...(await runDue()) });
  } catch {
    console.error("[social] the clock run failed");
    return json({ error: "Failed" }, 500);
  }
}
