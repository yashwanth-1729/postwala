"use client";

// The real screen with pretend accounts, so anyone can try it without a single key. Nothing leaves the browser.
import { useState } from "react";
import type { SocialApi } from "@/components/social/api";
import { SocialScreen } from "@/components/social/social-screen";
import { useHydrated } from "@/lib/hooks";
import type { SocialOverview, SocialPost, SocialTarget } from "@/lib/social/types";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const HOUR = 3_600_000;

function pretend(): SocialApi {
  const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
  const target = (network: SocialTarget["network"], more: Partial<SocialTarget> = {}): SocialTarget => ({ network, status: "queued", url: null, note: null, postedAt: null, views: null, likes: null, comments: null, shares: null, ...more });
  const base = { tags: [], madeWithAi: false, durationMs: 8000, filePath: "demo.mp4", fileBytes: 1, videoUrl: "/demo.mp4", createdAt: at(-48) };
  const db: SocialOverview = {
    accounts: [
      { network: "instagram", configured: true, name: "@your.name", needsLogin: false },
      { network: "youtube", configured: true, name: "@yourchannel", needsLogin: false },
    ],
    posts: [
      { ...base, id: "a", caption: "Three stretches for a stiff back", title: "Three stretches for a stiff back", publishAt: at(20), coverMs: 6500, targets: [target("instagram"), target("youtube")] },
      {
        ...base, id: "b", caption: "What I cook on Sundays", title: "What I cook on Sundays", publishAt: at(-0.2), coverMs: 4200,
        targets: [target("instagram", { status: "working" }), target("youtube", { status: "failed", note: "The login has expired. Connect the account again, then try again." })],
      },
      {
        ...base, id: "c", caption: "My desk, one year later", title: "My desk, one year later", publishAt: at(-26), coverMs: 1500,
        targets: [target("instagram", { status: "posted", postedAt: at(-26), url: "https://www.instagram.com/", views: 12480, likes: 913, comments: 41, shares: 87 }), target("youtube", { status: "posted", postedAt: at(-26), url: "https://www.youtube.com/", views: 2264, likes: 118, comments: 9 })],
      },
    ],
  };
  const find = (id: string) => db.posts.find((p) => p.id === id)!;
  const load = async () => structuredClone(db);
  return {
    load,
    stats: load,
    async upload(id, _file, onProgress, signal) {
      for (let i = 0; i <= 20; i++) {
        if (signal.aborted) throw new DOMException("stopped", "AbortError");
        onProgress(i / 20);
        await wait(60);
      }
      return `${id}.mp4`;
    },
    async save(draft) {
      await wait(300);
      const post: SocialPost = { ...draft, createdAt: at(0), videoUrl: "/demo.mp4", targets: draft.networks.map((n) => target(n)) };
      db.posts = [post, ...db.posts.filter((p) => p.id !== draft.id)];
    },
    async unschedule(id) { find(id).publishAt = null; },
    async remove(id) { db.posts = db.posts.filter((p) => p.id !== id); },
    async retry(id, network) { Object.assign(find(id).targets.find((t) => t.network === network)!, { status: "queued", note: null }); },
    async connect(network) { db.accounts.find((a) => a.network === network)!.name = network === "youtube" ? "@yourchannel" : "@your.name"; },
    async disconnect(network) { db.accounts.find((a) => a.network === network)!.name = null; },
  };
}

function Screen() {
  const [api] = useState(pretend);
  return <SocialScreen api={api} />;
}

export function Demo() {
  return (
    <>
      <p className="bg-[#14213a] px-4 py-2.5 text-center text-[14px] font-medium text-white">This is a demo with pretend accounts. Nothing you do here is posted.</p>
      {useHydrated() && <Screen />}
    </>
  );
}
