import { connection } from "next/server";
import { z } from "zod";
import { ownerOf } from "@/lib/social/host";
import { beginConnect, deleteDraft, disconnect, overview, refreshStats, savePost, setClockAddress, tryAgain, unschedule, uploadAddress } from "@/lib/social/server";
import { NETWORKS, problems } from "@/lib/social/types";

export const maxDuration = 60;

const id = z.uuid();
const network = z.enum(NETWORKS);
const post = z.object({
  id,
  caption: z.string().max(5000),
  title: z.string().max(300),
  tags: z.array(z.string().trim().min(1).max(100)).max(40),
  coverMs: z.number().int().min(0),
  madeWithAi: z.boolean(),
  filePath: z.string().regex(/^[0-9a-f-]{36}\.(mp4|mov)$/),
  fileBytes: z.number().int().positive(),
  durationMs: z.number().int().positive(),
  publishAt: z.iso.datetime().nullable(),
  networks: z.array(network).max(2),
});
const action = z.discriminatedUnion("do", [
  z.object({ do: z.literal("upload"), id, bytes: z.number().int(), type: z.enum(["video/mp4", "video/quicktime"]) }),
  z.object({ do: z.literal("save"), post }),
  z.object({ do: z.literal("unschedule"), id }),
  z.object({ do: z.literal("delete"), id }),
  z.object({ do: z.literal("retry"), id, network }),
  z.object({ do: z.literal("connect"), network }),
  z.object({ do: z.literal("disconnect"), network }),
  z.object({ do: z.literal("stats") }),
]);

const BUSY = "This one is already on its way, so it cannot be changed.";
const PRIVATE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** Runs `work` for the owner. Anyone else gets a plain 404, so the route reveals nothing. */
async function asOwner(req: Request, work: (userId: string) => Promise<Response>): Promise<Response> {
  await connection();
  const owner = await ownerOf(req);
  if (!owner) return json({ error: "Not found" }, 404);
  try {
    return owner.finish(await work(owner.id));
  } catch {
    console.error("[social] an owner action failed");
    return owner.finish(json({ error: "That did not work. Try again." }, 502));
  }
}

export async function GET(req: Request) {
  return asOwner(req, async () => {
    await setClockAddress();
    return json(await overview());
  });
}

export async function POST(req: Request) {
  // Only our own page can send this type without the browser asking first, which stops another site from acting as the owner.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Not found" }, 404);
  return asOwner(req, async (userId) => {
    const parsed = action.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Something in this post is not right." }, 400);
    const a = parsed.data;
    switch (a.do) {
      case "upload": {
        const address = await uploadAddress(a.id, a.bytes, a.type);
        return address ? json(address) : json({ error: "The video has to be under 50 MB." }, 400);
      }
      case "save": {
        const wrong = a.post.publishAt ? problems(a.post) : [];
        if (wrong.length) return json({ error: wrong[0] }, 400);
        if (!a.post.filePath.startsWith(a.post.id)) return json({ error: "Upload the video again." }, 400);
        const result = await savePost(a.post);
        if (result === "no_video") return json({ error: "The video did not arrive. Upload it again." }, 400);
        return result === "saved" ? json({ ok: true }) : json({ error: BUSY }, 409);
      }
      case "unschedule":
        return (await unschedule(a.id)) === "saved" ? json({ ok: true }) : json({ error: BUSY }, 409);
      case "delete":
        return (await deleteDraft(a.id)) ? json({ ok: true }) : json({ error: "Only drafts can be deleted." }, 409);
      case "retry":
        return (await tryAgain(a.id, a.network)) ? json({ ok: true }) : json({ error: "This one is not waiting for another try." }, 409);
      case "connect": {
        const start = beginConnect(a.network, userId);
        if (!start) return json({ error: "The keys for this network are not set yet." }, 400);
        const res = json({ url: start.url });
        res.headers.append("Set-Cookie", start.cookie);
        return res;
      }
      case "disconnect":
        await disconnect(a.network);
        return json({ ok: true });
      case "stats":
        await refreshStats();
        return json(await overview());
    }
  });
}
