import { describe, expect, it } from "vitest";
import { step, TOO_LATE_MS, type Patch, type PostRow, type TargetRow, type Tools } from "../run";
import { NetworkFailure } from "../http";

const T0 = Date.UTC(2026, 11, 24, 14, 30);
const MIN = 60_000;
const BYTES = 1000;

const POST: PostRow = { id: "p", caption: "Monday nunchi", title: "Monday", tags: ["gym"], cover_ms: 1667, made_with_ai: true, file_path: "p.mp4", file_bytes: BYTES, publish_at: new Date(T0).toISOString() };
const fresh = (network: TargetRow["network"]): TargetRow & Patch => ({ post_id: "p", network, status: "queued", handle: null, handle_at: null, errors: 0 });

/** Both networks in memory, with their real answers. `trouble` can lose a request, or do the work and lose the answer. */
class World {
  now = T0 - 10 * MIN;
  containers = new Map<string, { ready: number; state: string; caption: string }>();
  reels: { id: string; caption: string; at: number }[] = [];
  uploads = new Map<string, { got: number; video?: string }>();
  videos: { id: string; privacy: string; body: Record<string, unknown> }[] = [];
  asked: { url: string; form: URLSearchParams }[] = [];
  trouble: (url: string) => "none" | "lost" | "silent" | "500" = () => "none";
  /** Instagram sometimes still says FINISHED for a while after it published. */
  lag = 0;
  processing = 2 * MIN;
  n = 0;

  fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const t = this.trouble(url);
    if (t === "lost") throw new TypeError("fetch failed");
    if (t === "500") return Response.json({ error: { message: "try later", code: 2 } }, { status: 500 });
    const res = this.answer(url, init ?? {});
    if (t === "silent") throw new TypeError("fetch failed");
    return res;
  };

  answer(url: string, init: RequestInit): Response {
    const u = new URL(url);
    const form = init.body instanceof URLSearchParams ? init.body : u.searchParams;
    this.asked.push({ url, form });
    const path = u.pathname;
    if (u.host === "graph.instagram.com") {
      if (path.endsWith("/media_publish")) {
        const c = this.containers.get(form.get("creation_id")!)!;
        if (c.state === "PUBLISHED") return Response.json({ error: { message: "Already published", code: 9007 } }, { status: 400 });
        c.state = "PUBLISHED";
        c.ready = this.now + this.lag;
        const id = `reel${++this.n}`;
        this.reels.push({ id, caption: c.caption, at: this.now });
        return Response.json({ id });
      }
      if (path.endsWith("/media") && init.method === "POST") {
        const id = `box${++this.n}`;
        this.containers.set(id, { ready: this.now + this.processing, state: "FINISHED", caption: form.get("caption")! });
        return Response.json({ id });
      }
      if (path.endsWith("/media")) return Response.json({ data: this.reels.map((r) => ({ id: r.id, caption: r.caption, permalink: `https://ig/${r.id}`, timestamp: new Date(r.at).toISOString().replace(/\.\d+Z$/, "+0000") })) });
      const id = path.split("/").pop()!;
      const c = this.containers.get(id);
      if (c) return Response.json({ status_code: this.now < c.ready ? (c.state === "PUBLISHED" ? "FINISHED" : "IN_PROGRESS") : c.state });
      return Response.json({ permalink: `https://ig/${id}` });
    }
    if (!u.searchParams.get("session")) {
      const id = `s${++this.n}`;
      this.uploads.set(id, { got: 0 });
      this.videos.push({ id: "", privacy: "public", body: JSON.parse(String(init.body)) });
      this.videos.pop();
      return new Response(null, { status: 200, headers: { location: `https://www.googleapis.com/upload?session=${id}` } });
    }
    const up = this.uploads.get(u.searchParams.get("session")!);
    if (!up) return new Response(null, { status: 404 });
    const range = new Headers(init.headers).get("content-range") ?? "";
    if (init.body && !up.video) {
      const from = Number(/bytes (\d+)-/.exec(range)?.[1] ?? 0);
      if (from === up.got) up.got += (init.body as Uint8Array).length;
      if (up.got >= BYTES) {
        up.video = `v${++this.n}`;
        this.videos.push({ id: up.video, privacy: "public", body: {} });
      }
    }
    if (up.video) return Response.json({ id: up.video, status: { privacyStatus: "public" } }, { status: 201 });
    return new Response(null, { status: 308, headers: up.got ? { range: `bytes=0-${up.got - 1}` } : {} });
  }

  tools(row: TargetRow & Patch, over: Partial<Tools> = {}): Tools {
    return {
      fetch: this.fetch,
      now: () => this.now,
      save: async (patch) => void Object.assign(row, patch),
      videoUrl: async () => "https://store/p.mp4?token=x",
      videoBytes: async () => new Uint8Array(BYTES),
      instagram: async () => ({ id: "17", token: { accessToken: "ig" } }),
      youtube: async () => ({ accessToken: "yt" }),
      ...over,
    };
  }

  /** The clock: once a minute, whenever the row says it may be tried. `dies` throws the result of a step away. */
  async run(row: TargetRow & Patch, minutes: number, dies: () => boolean = () => false, post = POST) {
    for (let i = 0; i < minutes && (row.status === "queued" || row.status === "working"); i++, this.now += MIN) {
      if (row.next_try_at && Date.parse(row.next_try_at) > this.now) continue;
      if (row.network === "youtube" && this.now < T0) continue;
      const { login: _login, ...patch } = await step(row, post, this.tools(row));
      void _login;
      if (!dies()) Object.assign(row, patch);
      else i += 6; // the lease has to run out first
    }
    return row;
  }
}

describe("Instagram", () => {
  it("hands the video over early and publishes on time, not before", async () => {
    const w = new World();
    const row = await w.run(fresh("instagram"), 30);
    expect(row).toMatchObject({ status: "posted", remote_id: "reel2", url: "https://ig/reel2", note: null });
    expect(w.reels[0].at).toBeGreaterThanOrEqual(T0);
    expect(w.reels[0].at).toBeLessThan(T0 + 2 * MIN);
    const made = w.asked.find((a) => a.url.endsWith("/17/media"))!.form;
    expect(Object.fromEntries(made)).toMatchObject({ media_type: "REELS", caption: "Monday nunchi", thumb_offset: "1667", is_ai_generated: "true", video_url: "https://store/p.mp4?token=x" });
  });

  it("finds the reel when it went out but the answer got lost", async () => {
    const w = new World();
    let once = true;
    w.trouble = (url) => (url.endsWith("media_publish") && once ? ((once = false), "silent") : "none");
    const row = await w.run(fresh("instagram"), 40);
    expect(row).toMatchObject({ status: "posted", url: "https://ig/reel2" });
    expect(w.reels).toHaveLength(1);
  });

  it("does not publish again while Instagram is slow to say it is out", async () => {
    const w = new World();
    w.lag = 30 * MIN;
    let once = true;
    w.trouble = (url) => (url.endsWith("media_publish") && once ? ((once = false), "silent") : "none");
    expect((await w.run(fresh("instagram"), 40)).status).toBe("posted");
    expect(w.asked.filter((a) => a.url.endsWith("media_publish"))).toHaveLength(1);
  });

  it("starts again when a container has expired, and says why when the video cannot be read", async () => {
    const w = new World();
    const row = fresh("instagram");
    await w.run(row, 1);
    w.containers.get(row.handle!)!.state = "EXPIRED";
    w.now += 5 * MIN;
    expect((await w.run(row, 40)).status).toBe("posted");
    const bad = new World();
    const r2 = fresh("instagram");
    await bad.run(r2, 1);
    bad.containers.get(r2.handle!)!.state = "ERROR";
    expect(await bad.run(r2, 40)).toMatchObject({ status: "failed", handle: null });
    expect(bad.reels).toHaveLength(0);
  });

  it("asks for a new login instead of trying forever", async () => {
    const w = new World();
    const out = await step(fresh("instagram"), POST, w.tools(fresh("instagram"), { instagram: async () => Promise.reject(new NetworkFailure("login", "no")) }));
    expect(out).toMatchObject({ status: "failed", login: true });
  });
});

describe("YouTube", () => {
  it("uploads at the time and links the Short", async () => {
    const w = new World();
    const row = await w.run(fresh("youtube"), 30);
    expect(row).toMatchObject({ status: "posted", remote_id: "v2", url: "https://www.youtube.com/shorts/v2", note: null });
    expect(w.now).toBeGreaterThanOrEqual(T0);
  });

  it("recognises a finished upload when the answer got lost, and does not upload twice", async () => {
    const w = new World();
    let calls = 0;
    w.trouble = (url) => (url.includes("session=") && ++calls === 1 ? "silent" : "none");
    expect((await w.run(fresh("youtube"), 40)).status).toBe("posted");
    expect(w.videos).toHaveLength(1);
  });

  it("stops and asks when YouTube forgot the upload", async () => {
    const w = new World();
    const row = { ...fresh("youtube"), status: "working" as const, handle: "https://www.googleapis.com/upload?session=gone" };
    w.now = T0;
    expect(await w.run(row, 5)).toMatchObject({ status: "failed", handle: null });
    expect(w.videos).toHaveLength(0);
  });

  it("does not upload when the address of the upload could not be saved", async () => {
    const w = new World();
    const row = fresh("youtube");
    await expect(step(row, POST, w.tools(row, { save: () => Promise.reject(new Error("db")) }))).rejects.toThrow();
    expect(w.videos).toHaveLength(0);
  });

  it("tells the owner when YouTube kept it private", async () => {
    const w = new World();
    const real = w.answer.bind(w);
    w.answer = (url, init) => {
      const res = real(url, init);
      return res.status === 201 ? Response.json({ id: "v2", status: { privacyStatus: "private" } }, { status: 201 }) : res;
    };
    expect((await w.run(fresh("youtube"), 30)).note).toMatch(/private/);
  });
});

describe("both", () => {
  it.each(["instagram", "youtube"] as const)("%s: holds a post that missed its time, and never sends a draft", async (network) => {
    const w = new World();
    w.now = T0 + TOO_LATE_MS + MIN;
    expect(await step(fresh(network), POST, w.tools(fresh(network)))).toMatchObject({ status: "failed" });
    expect(await step(fresh(network), { ...POST, publish_at: null }, w.tools(fresh(network)))).toEqual({ status: "queued" });
    expect(w.asked).toHaveLength(0);
  });

  it.each(["instagram", "youtube"] as const)("%s: gives up after a while and keeps the reason", async (network) => {
    const w = new World();
    w.trouble = () => "500";
    expect(await w.run(fresh(network), 200)).toMatchObject({ status: "failed", errors: 6 });
  });

  it.each(["instagram", "youtube"] as const)("%s: never goes out twice, whatever goes wrong", async (network) => {
    let out = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      let x = seed * 2654435761;
      const chance = () => ((x = (Math.imul(x ^ (x >>> 15), 2246822507) + 0x9e3779b9) | 0), (x >>> 0) / 2 ** 32);
      const w = new World();
      w.lag = chance() < 0.3 ? 15 * MIN : 0;
      const rough = chance() * 0.6;
      w.trouble = () => (chance() < rough ? (["lost", "silent", "500"] as const)[Math.floor(chance() * 3)] : "none");
      const row = fresh(network);
      // The owner taps "Try again" up to three times, the way the server does it.
      for (let tap = 0; tap < 4; tap++) {
        await w.run(row, 90, () => chance() < rough / 3);
        if (row.status !== "failed") break;
        Object.assign(row, { status: "queued", errors: 0, note: null, next_try_at: undefined });
      }
      const count = network === "instagram" ? w.reels.length : w.videos.length;
      expect(count, `seed ${seed}`).toBeLessThanOrEqual(1);
      if (row.status === "posted") expect(count, `seed ${seed}`).toBe(1);
      out += count;
    }
    expect(out).toBeGreaterThan(1200);
  });
});
