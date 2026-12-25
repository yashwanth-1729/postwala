import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { open, seal } from "../crypto";
import { NetworkFailure, plain } from "../http";
import * as instagram from "../instagram";
import { problems, type PostDraft } from "../types";
import * as youtube from "../youtube";

vi.mock("server-only", () => ({}));
// The app around the tool: only its address and its master key matter here.
vi.mock("../host", () => ({
  host: {
    siteUrl: () => "https://site.example",
    masterKey: () => (process.env.TEST_KEY ? Buffer.from(process.env.TEST_KEY, "hex") : null),
  },
}));

beforeEach(() => {
  vi.stubEnv("TEST_KEY", "ab".repeat(32));
  vi.stubEnv("META_APP_ID", "11");
  vi.stubEnv("META_APP_SECRET", "s");
  vi.stubEnv("META_CONFIG_ID", "77");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const replies = (list: [RegExp, unknown, number?][]) => {
  const asked: { url: string; body: string }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, body: String(init?.body ?? "") });
    const hit = list.find(([re]) => re.test(url));
    if (!hit) throw new Error(`unexpected ${url}`);
    return Response.json(hit[1], { status: hit[2] ?? 200 });
  }) as typeof fetch;
  return { fetcher, asked };
};

describe("sealed tokens", () => {
  it("opens only for the purpose it was sealed for, and never when changed", () => {
    const sealed = seal({ accessToken: "secret" }, "token:instagram");
    expect(sealed).not.toContain("secret");
    expect(open(sealed, "token:instagram")).toEqual({ accessToken: "secret" });
    expect(open(sealed, "token:youtube")).toBeNull();
    expect(open(sealed.slice(0, -2) + "xx", "token:instagram")).toBeNull();
    vi.stubEnv("TEST_KEY", "cd".repeat(32));
    expect(open(sealed, "token:instagram")).toBeNull();
    vi.stubEnv("TEST_KEY", "");
    expect(() => seal({}, "x")).toThrow();
  });
});

describe("the way back from Instagram and Google", () => {
  it("is trusted once, for ten minutes, for the network and the person who started it", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { beginConnect, connectStartedBy, STATE_COOKIE } = await import("../server");
    const start = beginConnect("instagram", "owner")!;
    const url = new URL(start.url);
    const nonce = url.searchParams.get("state");
    const cookie = start.cookie.slice(STATE_COOKIE.length + 1).split(";")[0];
    expect(url.searchParams.get("redirect_uri")).toBe("https://site.example/api/social/callback/instagram");
    expect(url.searchParams.get("config_id")).toBe("77");
    expect(start.cookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    expect(connectStartedBy(cookie, "instagram", nonce)).toBe("owner");
    expect(connectStartedBy(cookie, "youtube", nonce)).toBeNull();
    expect(connectStartedBy(cookie, "instagram", "guess")).toBeNull();
    expect(connectStartedBy(cookie, "instagram", null)).toBeNull();
    expect(connectStartedBy(undefined, "instagram", nonce)).toBeNull();
    vi.advanceTimersByTime(11 * 60_000);
    expect(connectStartedBy(cookie, "instagram", nonce)).toBeNull();
    // Without keys there is nothing to connect to.
    expect(beginConnect("youtube", "owner")).toBeNull();
    vi.stubEnv("META_CONFIG_ID", "");
    expect(beginConnect("instagram", "owner")).toBeNull();
  });

  describe("Meta's code", () => {
    const app = { id: "11", secret: "s", config: "77" };
    const meta = (accounts: unknown[], token: object = { access_token: "long" }) => replies([[/oauth\/access_token/, token], [/assigned_instagram_accounts/, { data: accounts }]]);
    it("becomes a lasting token for the one account that was shared", async () => {
      const { fetcher, asked } = meta([{ id: "178", username: "your.name" }]);
      expect(await instagram.connect(fetcher, app, "abc#_", "https://x/y", 0)).toEqual({ externalId: "178", name: "@your.name", token: { accessToken: "long" }, expiresAt: null });
      const first = new URL(asked[0].url).searchParams;
      expect([first.get("code"), first.get("redirect_uri")]).toEqual(["abc", "https://x/y"]);
    });
    it("keeps the end date when the login has one", async () => {
      const c = await instagram.connect(meta([{ id: "178", username: "a" }], { access_token: "long", expires_in: 5184000 }).fetcher, app, "c", "u", 0);
      expect(c.expiresAt).toBe(new Date(5184000_000).toISOString());
    });
    it("never guesses between accounts", async () => {
      await expect(instagram.connect(meta([]).fetcher, app, "c", "u", 0)).rejects.toThrow(/No Instagram account/);
      await expect(instagram.connect(meta([{ id: "1" }, { id: "2" }]).fetcher, app, "c", "u", 0)).rejects.toThrow(/choose only one/);
    });
  });

  it("refuses Google access with a box left unticked, and an account without a channel", async () => {
    const all = youtube.YOUTUBE_SCOPES.join(" ");
    const some = replies([[/token/, { refresh_token: "r", access_token: "a", scope: youtube.YOUTUBE_SCOPES[0] }]]);
    await expect(youtube.connect(some.fetcher, { id: "1", secret: "2" }, "c", "u")).rejects.toThrow(/both YouTube boxes/);
    const none = replies([[/token/, { refresh_token: "r", access_token: "a", scope: all }], [/channels/, {}]]);
    await expect(youtube.connect(none.fetcher, { id: "1", secret: "2" }, "c", "u")).rejects.toThrow(/no YouTube channel/);
    const good = replies([[/token/, { refresh_token: "r", access_token: "a", scope: all }], [/channels/, { items: [{ id: "UC1", snippet: { title: "Your channel", customUrl: "@yourchannel" } }] }]]);
    expect(await youtube.connect(good.fetcher, { id: "1", secret: "2" }, "c", "u")).toMatchObject({ externalId: "UC1", name: "@yourchannel", token: { refreshToken: "r" } });
  });
});

describe("what a refusal means", () => {
  const kind = async (work: Promise<unknown>) => work.then(() => "ok", (e: NetworkFailure) => e.kind);
  it.each([[{ error: { code: 190 } }, 400, "login"], [{ error: { code: 4 } }, 400, "retry"], [{ error: { code: 100 } }, 400, "fatal"], [{}, 503, "retry"]] as const)("Instagram %j %i: %s", async (body, status, want) => {
    expect(await kind(instagram.publish(replies([[/./, body, status]]).fetcher, { id: "1", token: { accessToken: "t" } }, "c"))).toBe(want);
  });
  it.each([[{ error: "invalid_grant" }, 400, "login"], [{ error: { errors: [{ reason: "uploadLimitExceeded" }] } }, 400, "fatal"], [{ error: { errors: [{ reason: "backendError" }] } }, 503, "retry"]] as const)("YouTube %j %i: %s", async (body, status, want) => {
    expect(await kind(youtube.accessToken(replies([[/./, body, status]]).fetcher, { id: "1", secret: "2" }, { refreshToken: "r" }))).toBe(want);
  });
  it("never shows a token to anyone", () => {
    expect(plain("bad url https://x?access_token=SECRET&x=1", "")).not.toContain("SECRET");
  });
});

describe("numbers", () => {
  it("reads both networks, and leaves what is missing empty", async () => {
    const ig = replies([[/insights/, { data: [{ name: "views", values: [{ value: 3012 }] }, { name: "likes", total_value: { value: 72 } }] }]]);
    expect(await instagram.stats(ig.fetcher, { accessToken: "t" }, "1")).toEqual({ views: 3012, likes: 72, comments: null, shares: null });
    const yt = replies([[/videos/, { items: [{ id: "v", statistics: { viewCount: "412", likeCount: "12" } }] }]]);
    expect((await youtube.stats(yt.fetcher, "t", ["v"])).get("v")).toEqual({ views: 412, likes: 12, comments: null, shares: null });
  });
});

describe("problems", () => {
  const ok: PostDraft = { id: "1", caption: "hi #gym", title: "Hi", tags: [], coverMs: 0, madeWithAi: true, filePath: "a.mp4", fileBytes: 1e6, durationMs: 31400, publishAt: null, networks: ["instagram", "youtube"] };
  it("lets a normal reel through", () => expect(problems(ok)).toEqual([]));
  it.each([
    [{ networks: [] }, /Choose/],
    [{ fileBytes: 60 * 1024 * 1024 }, /50 MB/],
    [{ durationMs: 2000 }, /3 seconds/],
    [{ durationMs: 200_000 }, /3 minutes/],
    [{ caption: "x".repeat(2205) }, /5 characters too long/],
    [{ caption: Array.from({ length: 31 }, (_, i) => `#తెలుగు${i}`).join(" ") }, /30 hashtags/],
    [{ title: " " }, /needs a title/],
    [{ title: "a<b" }, /< or >/],
  ] as [Partial<PostDraft>, RegExp][])("%j", (change, want) => expect(problems({ ...ok, ...change }).join(" ")).toMatch(want));
  it("does not ask Instagram-only posts for a YouTube title", () => expect(problems({ ...ok, title: "", networks: ["instagram"] })).toEqual([]));
});
