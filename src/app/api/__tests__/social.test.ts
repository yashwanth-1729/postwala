// /api/social and /api/social/clock: who gets in. The work behind them is mocked; it has its own tests in src/lib/social.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ owner: null as unknown, clock: true, calls: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/social/host", () => ({ ownerOf: async () => h.owner }));
vi.mock("@/lib/social/server", () => {
  const spy = (name: string, value: unknown) => async () => (h.calls.push(name), value);
  return {
    overview: spy("overview", { accounts: [], posts: [] }), savePost: spy("save", "saved"), unschedule: spy("unschedule", "busy"), deleteDraft: spy("delete", false), tryAgain: spy("retry", true),
    uploadAddress: spy("upload", { path: "p", url: "u" }), disconnect: spy("disconnect", undefined), refreshStats: spy("stats", undefined), setClockAddress: async () => {}, beginConnect: () => null,
    clockAllowed: async () => h.clock, runDue: spy("run", { worked: 1 }), dailyUpkeep: spy("daily", undefined),
  };
});

const ID = "11111111-1111-4111-8111-111111111111";
const POST_OK = { id: ID, caption: "hi", title: "Hi", tags: [], coverMs: 0, madeWithAi: true, filePath: `${ID}.mp4`, fileBytes: 1000, durationMs: 30000, publishAt: "2026-12-25T14:30:00.000Z", networks: ["instagram"] };
const send = async (body: unknown, type = "application/json") => (await import("@/app/api/social/route")).POST(new Request("https://site.example/api/social", { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body) }));

beforeEach(() => Object.assign(h, { owner: { id: "u", finish: (r: Response) => r }, clock: true, calls: [] }));

describe("/api/social", () => {
  it("is a plain 404 for everyone but the owner, and does nothing", async () => {
    const { GET } = await import("@/app/api/social/route");
    h.owner = null;
    expect((await GET(new Request("https://site.example"))).status).toBe(404);
    expect((await send({ do: "save", post: POST_OK })).status).toBe(404);
    expect((await send({ do: "disconnect", network: "instagram" })).status).toBe(404);
    expect(h.calls).toEqual([]);
  });

  it("does not take a form another website could send", async () => {
    expect((await send({ do: "disconnect", network: "instagram" }, "text/plain")).status).toBe(404);
    expect(h.calls).toEqual([]);
  });

  it("saves a good post, and stops a wrong one before it reaches the database", async () => {
    expect((await send({ do: "save", post: POST_OK })).status).toBe(200);
    expect(h.calls).toEqual(["save"]);
    for (const wrong of [{ networks: [] }, { filePath: "../secret.mp4" }, { filePath: "22222222-2222-4222-8222-222222222222.mp4" }, { networks: ["tiktok"] }, { publishAt: "tomorrow" }]) {
      expect((await send({ do: "save", post: { ...POST_OK, ...wrong } })).status, JSON.stringify(wrong)).toBe(400);
    }
    expect(h.calls).toEqual(["save"]);
  });

  it("lets an unfinished draft be saved", async () => {
    expect((await send({ do: "save", post: { ...POST_OK, publishAt: null, title: "", networks: [] } })).status).toBe(200);
  });

  it("says no to changing a post that is on its way", async () => {
    expect((await send({ do: "unschedule", id: ID })).status).toBe(409);
    expect((await send({ do: "delete", id: ID })).status).toBe(409);
  });
});

describe("/api/social/clock", () => {
  const tick = async (body: unknown) => (await import("@/app/api/social/clock/route")).POST(new Request("https://site.example/api/social/clock", { method: "POST", body: JSON.stringify(body) }));
  it("only works for the database's clock", async () => {
    h.clock = false;
    expect((await tick({})).status).toBe(401);
    expect(h.calls).toEqual([]);
  });
  it("does the due work, and the upkeep once a day", async () => {
    expect(await (await tick({ daily: false })).json()).toEqual({ ok: true, worked: 1 });
    await tick({ daily: true });
    expect(h.calls).toEqual(["run", "daily", "run"]);
  });
});
