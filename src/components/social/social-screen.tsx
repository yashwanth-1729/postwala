"use client";

// The posting page. Everything on it comes from /api/social, which checks who is asking.

import { ArrowLeftIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "@/components/ui";
import { useHydrated, useNow } from "@/lib/hooks";
import { NETWORK_NAME, type Network, type SocialAccount, type SocialOverview, type SocialPost } from "@/lib/social/types";
import { NotOwner, type SocialApi } from "./api";
import { Composer, NETWORK_ICON } from "./composer";
import { BACK } from "./host";
import { PostCard } from "./post-card";

const SOON_MS = 20 * 60_000;

export function SocialScreen({ api }: { api: SocialApi }) {
  const hydrated = useHydrated();
  const now = useNow(15_000);
  const [data, setData] = useState<SocialOverview | "denied" | "error" | null>(null);
  const [editing, setEditing] = useState<SocialPost | null>(null);
  // A new key gives an empty form after each post.
  const [round, setRound] = useState(0);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const form = useRef<HTMLElement>(null);

  const load = useCallback(async (how: "load" | "stats") => {
    try {
      setData(await api[how]());
    } catch (e) {
      // Fresh numbers are extra. Failing to get them must not hide a page that already loaded.
      setData((before) => (e instanceof NotOwner ? "denied" : how === "stats" && before ? before : "error"));
    }
  }, [api]);

  useEffect(() => {
    void load("load").then(() => load("stats"));
  }, [load]);

  // Instagram and Google send the owner back here with the result in the address.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const connected = q.get("connected");
    const problem = q.get("problem");
    if (!connected && !problem) return;
    const text = problem?.slice(0, 200) ?? `${connected === "youtube" ? "YouTube" : "Instagram"} is connected.`;
    window.history.replaceState(null, "", window.location.pathname);
    queueMicrotask(() => setMessage({ text, bad: !!problem }));
  }, []);

  const loaded = data && typeof data === "object" ? data : null;
  // Watch closely only while something is about to go out.
  const active = !!loaded?.posts.some((p) => p.publishAt && Date.parse(p.publishAt) < now + SOON_MS && p.targets.some((t) => t.status === "queued" || t.status === "working"));
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => !document.hidden && void load("load"), 15_000);
    return () => clearInterval(timer);
  }, [active, load]);

  const act = async (work: () => Promise<void>, done?: string) => {
    try {
      await work();
      if (done) setMessage({ text: done });
    } catch (e) {
      setMessage({ text: e instanceof Error && e.message ? e.message : "That did not work. Try again.", bad: true });
    }
    await load("load");
  };

  if (!hydrated || data === null) return <Shell><Loading /></Shell>;
  if (data === "denied") return <Shell><Nothing /></Shell>;
  if (!loaded)
    return (
      <Shell>
        <div className="rounded-3xl bg-surface p-6 shadow-card">
          <p className="text-[15px] text-ink-2">Could not load your posts right now.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void load("load")}>Try again</Button>
        </div>
      </Shell>
    );

  const open = (p: SocialPost) => p.targets.some((t) => t.status !== "posted");
  const upcoming = loaded.posts.filter((p) => p.publishAt && open(p)).sort((a, b) => Date.parse(a.publishAt!) - Date.parse(b.publishAt!));
  const drafts = loaded.posts.filter((p) => !p.publishAt);
  const posted = loaded.posts.filter((p) => p.publishAt && !open(p)).sort((a, b) => Date.parse(b.publishAt!) - Date.parse(a.publishAt!));

  const card = (p: SocialPost) => (
    <PostCard
      key={p.id}
      post={p}
      now={now}
      onEdit={() => {
        setEditing(p);
        setMessage(null);
        form.current?.scrollIntoView({ block: "start" });
      }}
      onUnschedule={() => act(() => api.unschedule(p.id), "Taken off. It is a draft again.")}
      onDelete={() => act(() => api.remove(p.id), "Draft deleted.")}
      onRetry={(network) => act(() => api.retry(p.id, network), `Trying ${NETWORK_NAME[network]} again.`)}
    />
  );

  return (
    <Shell>
      {message && (
        <p role="status" className={`rounded-2xl px-4 py-3 text-[15px] font-medium ${message.bad ? "bg-danger/10 text-danger" : "bg-accent-soft text-ink"}`}>{message.text}</p>
      )}
      <Accounts accounts={loaded.accounts} onConnect={(n) => act(() => api.connect(n))} onDisconnect={(n) => act(() => api.disconnect(n), `${NETWORK_NAME[n]} is disconnected.`)} />

      <section ref={form} className="scroll-mt-4 rounded-3xl bg-surface p-5 shadow-card sm:p-6" aria-labelledby="composer-title">
        <h2 id="composer-title" className="mb-4 text-[18px] font-semibold">{editing ? "Change this post" : "New post"}</h2>
        <Composer
          key={editing ? editing.id : `new-${round}`}
          api={api}
          accounts={loaded.accounts}
          post={editing}
          now={now}
          onCancel={editing ? () => setEditing(null) : undefined}
          onDone={(text) => {
            setMessage({ text });
            setEditing(null);
            setRound((r) => r + 1);
            window.scrollTo({ top: 0 });
            void load("load");
          }}
        />
      </section>

      <Group title="Going out" posts={upcoming} card={card} />
      <Group title="Drafts" posts={drafts} card={card} />
      <Group title="Posted" posts={posted} card={card} empty="Nothing posted from here yet." />
    </Shell>
  );
}

function Group({ title, posts, card, empty }: { title: string; posts: SocialPost[]; card: (p: SocialPost) => React.ReactNode; empty?: string }) {
  if (!posts.length && !empty) return null;
  return (
    <section className="pt-3">
      <h2 className="mb-3 text-[18px] font-semibold">{title} {posts.length > 0 && <span className="font-normal text-ink-3 tabular">{posts.length}</span>}</h2>
      {posts.length ? <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">{posts.map(card)}</ul> : <p className="text-[15px] text-ink-2">{empty}</p>}
    </section>
  );
}

function Accounts({ accounts, onConnect, onDisconnect }: { accounts: SocialAccount[]; onConnect: (n: Network) => Promise<void>; onDisconnect: (n: Network) => Promise<void> }) {
  const [busy, setBusy] = useState<Network | null>(null);
  const run = (n: Network, work: (n: Network) => Promise<void>) => {
    setBusy(n);
    void work(n).finally(() => setBusy(null));
  };
  return (
    <section aria-label="Accounts" className="grid gap-2 sm:grid-cols-2">
      {accounts.map((a) => {
        const Icon = NETWORK_ICON[a.network];
        const live = a.name && !a.needsLogin;
        return (
          <div key={a.network} className="flex min-h-[72px] items-center gap-3 rounded-3xl bg-surface px-5 py-3 shadow-card">
            <Icon size={26} weight="bold" className="shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold">{a.name ?? NETWORK_NAME[a.network]}</p>
              <p className="text-[13px] leading-snug text-ink-2">{live ? "Connected" : a.needsLogin ? "Login expired" : a.configured ? "Not connected" : "Keys not set yet"}</p>
            </div>
            {live ? (
              <Button size="sm" variant="ghost" loading={busy === a.network} onClick={() => run(a.network, onDisconnect)}>Disconnect</Button>
            ) : (
              <Button size="sm" loading={busy === a.network} disabled={!a.configured} onClick={() => run(a.network, onConnect)}>Connect</Button>
            )}
          </div>
        );
      })}
    </section>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-4xl px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-16 sm:px-6">
      {BACK && <Link href={BACK.href} className="-ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-[14px] font-semibold text-ink-2 hover:text-ink">
        <ArrowLeftIcon size={16} weight="bold" aria-hidden /> {BACK.label}
      </Link>}
      <h1 className="mt-1 mb-5 font-display text-[32px]">Post a reel</h1>
      <div className="space-y-3">{children}</div>
    </main>
  );
}

export const Nothing = () => <p className="rounded-3xl bg-surface p-6 text-[15px] text-ink-2 shadow-card">Nothing here.</p>;

export function Loading() {
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        <Skeleton className="h-[72px] rounded-3xl" />
        <Skeleton className="h-[72px] rounded-3xl" />
      </div>
      <Skeleton className="h-96 rounded-3xl" />
    </>
  );
}
