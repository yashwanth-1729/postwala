"use client";

// The posting app. Everything on it comes from /api/social, which checks who is asking.

import { ArrowSquareOutIcon, PlusIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useHydrated, useNow } from "@/lib/hooks";
import { NETWORK_NAME, type Network, type SocialAccount, type SocialOverview, type SocialPost, type SocialTarget } from "@/lib/social/types";
import { cn } from "@/lib/utils";
import { NotOwner, type SocialApi } from "./api";
import { Composer } from "./composer";
import { BACK } from "./host";
import { Btn, Cover, NetworkIcon, Postmark, Stamp } from "./kit";
import { Footer, Frame, PageHead } from "./shell";
import { whenLabel } from "./time";

type Tab = "out" | "posted" | "drafts";
type Page = { kind: "new"; post: SocialPost | null; step: number; key: string } | { kind: "post"; id: string } | { kind: "accounts" };

const SOON_MS = 20 * 60_000;
const n = (x: number) => x.toLocaleString("en-IN");
const lower = (label: string) => label.replace(/^[TY]/, (c) => c.toLowerCase());
const nameOf = (p: SocialPost) => p.caption.split("\n")[0] || p.title || "No words yet";
const failed = (p: SocialPost) => p.targets.filter((t) => t.status === "failed");
const isOut = (p: SocialPost) => p.targets.length > 0 && p.targets.every((t) => t.status === "posted");

export function SocialScreen({ api, onLogOut }: { api: SocialApi; onLogOut?: () => void }) {
  const hydrated = useHydrated();
  const now = useNow(15_000);
  const [data, setData] = useState<SocialOverview | "denied" | "error" | null>(null);
  const [tab, setTab] = useState<Tab>("out");
  const [pages, setPages] = useState<Page[]>([]);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const leaving = useRef(false);

  // Each page is one step in the browser's history, so the phone's own back button does what people expect.
  const open = (page: Page) => {
    window.history.pushState({ postwala: true }, "");
    setPages((all) => [...all, page]);
    setMessage(null);
    window.scrollTo(0, 0);
  };
  const back = () => window.history.back();
  const home = (to?: Tab) => {
    if (to) setTab(to);
    if (pages.length) {
      leaving.current = true;
      window.history.go(-pages.length);
    }
    setPages([]);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const pop = () => {
      if (leaving.current) leaving.current = false;
      else setPages((all) => all.slice(0, -1));
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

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

  const act = async (work: () => Promise<void>, done?: string): Promise<boolean> => {
    let ok = true;
    try {
      await work();
      if (done) setMessage({ text: done });
    } catch (e) {
      ok = false;
      setMessage({ text: e instanceof Error && e.message ? e.message : "That did not work. Try again.", bad: true });
    }
    await load("load");
    return ok;
  };

  if (!hydrated || data === null) return <Loading />;
  if (data === "denied") return <Nothing />;
  if (!loaded)
    return (
      <Notice title="Could not load your posts">
        <Btn onClick={() => void load("load")}>Try again</Btn>
      </Notice>
    );

  const page = pages.at(-1);
  const note = message && <p role="status" className={cn("mx-auto mt-4 max-w-[1116px] rounded-[8px] px-4 py-3 text-[16px] font-semibold", message.bad ? "bg-accent-soft text-danger" : "bg-surface")}>{message.text}</p>;
  const compose = (post: SocialPost | null, step = 0) => open({ kind: "new", post, step, key: post?.id ?? String(Date.now()) });

  if (page?.kind === "new")
    return (
      <Frame>
        <Composer
          key={page.key}
          api={api}
          accounts={loaded.accounts}
          post={page.post}
          now={now}
          step={page.step}
          onStep={(step) => open({ ...page, step })}
          onBack={back}
          onClose={() => home()}
          onDone={(text, draft) => {
            home(draft ? "drafts" : "out");
            setMessage({ text });
            void load("load");
          }}
        />
      </Frame>
    );

  if (page?.kind === "accounts")
    return (
      <Frame>
        <PageHead title="Your accounts" onBack={back} />
        <Accounts accounts={loaded.accounts} note={note} onLogOut={onLogOut} onConnect={(x) => act(() => api.connect(x))} onDisconnect={(x) => act(() => api.disconnect(x), `${NETWORK_NAME[x]} is disconnected.`)} />
      </Frame>
    );

  const shown = page?.kind === "post" ? loaded.posts.find((p) => p.id === page.id) : undefined;
  if (shown)
    return (
      <Frame>
        <OnePost
          post={shown}
          now={now}
          note={note}
          onBack={back}
          onChange={() => compose(shown)}
          onTakeOff={() => act(() => api.unschedule(shown.id), "Taken off. It is a draft again.").then((ok) => ok && home("drafts"))}
          onRetry={(x) => act(() => api.retry(shown.id, x), `Trying ${NETWORK_NAME[x]} again.`)}
          onAccounts={() => open({ kind: "accounts" })}
        />
      </Frame>
    );

  const time = (p: SocialPost) => Date.parse(p.publishAt ?? p.createdAt);
  const going = loaded.posts.filter((p) => p.publishAt && !isOut(p)).sort((a, b) => failed(b).length - failed(a).length || time(a) - time(b));
  const lists: Record<Tab, SocialPost[]> = {
    out: going,
    posted: loaded.posts.filter((p) => p.publishAt && isOut(p)).sort((a, b) => time(b) - time(a)),
    drafts: loaded.posts.filter((p) => !p.publishAt),
  };
  const next = going.find((p) => !failed(p).length);
  const rest = going.filter((p) => p !== next);
  const see = (p: SocialPost) => () => open({ kind: "post", id: p.id });

  return (
    <Frame>
      <header className="mx-auto w-full max-w-[1180px] px-5 pt-5 sm:px-8 sm:pt-7">
        {BACK && <Link href={BACK.href} className="mb-1 inline-flex min-h-11 items-center text-[15px] font-semibold text-ink-2 hover:text-ink">{BACK.label}</Link>}
        <div className="flex flex-wrap items-center justify-between gap-x-9 gap-y-3">
          <h1 className="pw-display text-[27px] sm:text-[34px]">Postwala</h1>
          <button type="button" onClick={() => open({ kind: "accounts" })} aria-label={loaded.accounts.some((a) => a.needsLogin) ? "Accounts. One needs a new login" : "Accounts"} className="relative flex min-h-11 items-center gap-2 rounded-[6px] bg-surface px-3.5 transition-colors hover:bg-surface-2 sm:order-3">
            {loaded.accounts.map((a) => <NetworkIcon key={a.network} network={a.network} size={22} className={a.name && !a.needsLogin ? "" : "opacity-45"} />)}
            {loaded.accounts.some((a) => a.needsLogin) && <span className="absolute -top-1 -right-1 size-3.5 rounded-full border-2 border-bg bg-accent" aria-hidden />}
          </button>
          <nav aria-label="Posts" className="flex w-full gap-[22px] border-b-2 border-line sm:order-2 sm:w-auto sm:flex-1 sm:gap-7 sm:border-0">
            {([["out", "Going out"], ["posted", "Posted"], ["drafts", "Drafts"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-current={tab === value ? "page" : undefined} onClick={() => { setTab(value); setMessage(null); }} className={cn("-mb-0.5 min-h-11 border-b-4 pt-1 text-[17px] transition-colors", tab === value ? "border-accent font-bold text-ink" : "border-transparent font-semibold text-ink-2 hover:text-ink")}>
                {label}
              </button>
            ))}
          </nav>
          <div className="hidden sm:order-4 sm:block"><Btn onClick={() => compose(null)}><PlusIcon size={20} weight="bold" aria-hidden />New post</Btn></div>
        </div>
      </header>
      <div key={tab} className="pw-page mx-auto w-full max-w-[1180px] px-5 pt-1 pb-36 sm:px-8 sm:pb-16">
        {note}
        {!loaded.accounts.some((a) => a.name) && (
          <div className="mt-5 rounded-[10px] bg-surface p-5">
            <p className="text-[18px] font-bold">Connect an account first</p>
            <p className="mt-1 mb-4 text-[16px] text-ink-2">Then your posts have somewhere to go.</p>
            <Btn small onClick={() => open({ kind: "accounts" })}>Open accounts</Btn>
          </div>
        )}
        {tab === "out" &&
          (going.length ? (
            <div className="mt-5 grid grid-cols-1 items-start gap-6 lg:grid-cols-2 lg:gap-12">
              {next && <NextOne post={next} now={now} onOpen={see(next)} />}
              {rest.length > 0 && <ul className="grid grid-cols-1 gap-4">{rest.map((p) => <li key={p.id}><Waiting post={p} now={now} onOpen={see(p)} /></li>)}</ul>}
            </div>
          ) : (
            <Empty>Nothing is going out. Your next post will wait here.</Empty>
          ))}
        {tab === "posted" && (lists.posted.length ? <ul className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-x-10">{lists.posted.map((p) => <li key={p.id}><Sent post={p} onOpen={see(p)} /></li>)}</ul> : <Empty>Nothing posted yet.</Empty>)}
        {tab === "drafts" && (lists.drafts.length ? <ul className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-x-10">{lists.drafts.map((p) => <li key={p.id}><Draft post={p} now={now} onFinish={() => compose(p, 0)} onDelete={() => act(() => api.remove(p.id), "Draft deleted.")} /></li>)}</ul> : <Empty>No drafts. A post you close half way is kept here.</Empty>)}
      </div>
      <Footer className="sm:hidden"><Btn className="w-full" onClick={() => compose(null)}><PlusIcon size={20} weight="bold" aria-hidden />New post</Btn></Footer>
    </Frame>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="mt-10 max-w-[30ch] text-[18px] leading-relaxed font-medium text-ink-2">{children}</p>;

function NextOne({ post, now, onOpen }: { post: SocialPost; now: number; onOpen: () => void }) {
  const at = new Date(post.publishAt!);
  return (
    <button type="button" onClick={onOpen} className="pw-blue flex w-full gap-[18px] rounded-[10px] bg-[var(--blue)] p-5 text-left text-white [--mark:var(--blue)] sm:gap-7 sm:p-8">
      <Stamp width={132} className="sm:!h-[276px] sm:!w-[168px]"><Cover url={post.videoUrl} ms={post.coverMs} /></Stamp>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] font-semibold text-surface-2 sm:text-[17px]">{state(post) ?? `Next, ${lower(whenLabel(at, new Date(now)))}`}</span>
        <span className="pw-display mt-1.5 line-clamp-3 text-[22px] sm:text-[30px]">{nameOf(post)}</span>
        <Postmark at={at} height={88} className="mt-auto -ml-[34px] sm:-ml-[44px]" />
      </span>
    </button>
  );
}

/** What is happening right now, when there is something to say beyond its time. */
function state(p: SocialPost): string | null {
  if (p.targets.some((t) => t.status === "queued" && t.note)) return "Trying again";
  return p.targets.some((t) => t.status === "working") ? "Getting it ready" : null;
}

function Waiting({ post, now, onOpen }: { post: SocialPost; now: number; onOpen: () => void }) {
  const bad = failed(post);
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-4 rounded-[8px] text-left">
      <Stamp width={72}><Cover url={post.videoUrl} ms={post.coverMs} /></Stamp>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[17px] leading-snug font-bold">{nameOf(post)}</span>
        <span className="mt-1 block text-[15px] text-ink-2">{whenLabel(new Date(post.publishAt!), new Date(now))}</span>
        <span className={cn("mt-1 flex items-center gap-2 text-[15px] font-semibold", bad.length > 0 && "text-danger")}>
          {(bad.length ? bad : post.targets).map((t) => <NetworkIcon key={t.network} network={t.network} />)}
          {bad.length ? "Did not go out. See why" : (state(post) ?? "Waiting")}
        </span>
      </span>
    </button>
  );
}

function Sent({ post, onOpen }: { post: SocialPost; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-[58px] rounded-[8px] text-left">
      <span className="relative">
        <Stamp width={96}><Cover url={post.videoUrl} ms={post.coverMs} /></Stamp>
        <Postmark at={new Date(post.publishAt!)} word="SENT" height={62} className="absolute -bottom-2 left-10" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[17px] leading-snug font-bold">{nameOf(post)}</span>
        {post.targets.map((t) => (
          <span key={t.network} className="mt-1.5 flex items-center gap-2 text-[15px] text-ink-2 tabular-nums">
            <NetworkIcon network={t.network} className="text-ink" />
            {t.views === null ? "No numbers yet" : <span><strong className="text-ink">{n(t.views)}</strong> views{t.likes !== null && `, ${n(t.likes)} likes`}</span>}
          </span>
        ))}
      </span>
    </button>
  );
}

function Draft({ post, now, onFinish, onDelete }: { post: SocialPost; now: number; onFinish: () => void; onDelete: () => Promise<boolean> }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-[18px]">
      <Stamp width={96}><Cover url={post.videoUrl} ms={post.coverMs} /></Stamp>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[17px] leading-snug font-bold">{nameOf(post)}</p>
        <p className="mt-1 text-[15px] text-ink-2">Started {lower(whenLabel(new Date(post.createdAt), new Date(now)))}</p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          <Btn small look="white" onClick={onFinish}>Finish it</Btn>
          <Btn small look={sure ? "red" : "line"} busy={busy} onBlur={() => setSure(false)} onClick={() => { if (!sure) return setSure(true); setBusy(true); void onDelete().finally(() => setBusy(false)); }}>{sure ? "Delete for good?" : "Delete"}</Btn>
        </div>
      </div>
    </div>
  );
}

function OnePost({ post, now, note, onBack, onChange, onTakeOff, onRetry, onAccounts }: { post: SocialPost; now: number; note: ReactNode; onBack: () => void; onChange: () => void; onTakeOff: () => Promise<unknown>; onRetry: (x: Network) => Promise<unknown>; onAccounts: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = (key: string, work: () => Promise<unknown>) => { setBusy(key); void work().finally(() => setBusy(null)); };
  const at = new Date(post.publishAt ?? post.createdAt);
  const untouched = post.targets.every((t) => t.status === "queued");
  const words = post.caption.split("\n").slice(1).join("\n").trim();
  return (
    <>
      <div className="mx-auto w-full max-w-[560px] px-5 pt-4">
        <button type="button" aria-label="Back" onClick={onBack} className="grid size-11 place-items-center rounded-[6px] bg-surface text-[22px] hover:bg-surface-2"><span aria-hidden>←</span></button>
      </div>
      <div className="pw-page mx-auto w-full max-w-[560px] px-5 pt-3.5 pb-12">
        <div className="flex items-center">
          <Stamp width={144}><Cover url={post.videoUrl} ms={post.coverMs} /></Stamp>
          <Postmark at={at} height={110} className="-ml-[34px]" />
        </div>
        <h1 className="pw-display mt-5 text-[25px]">{nameOf(post)}</h1>
        <p className="mt-1.5 text-[16px] text-ink-2">{whenLabel(at, new Date(now))}</p>
        {words && <p className="mt-3 text-[16px] leading-relaxed break-words whitespace-pre-line">{words}</p>}
        {note}
        <div className="mt-5 grid gap-3">
          {post.targets.map((t) => <Way key={t.network} t={t} busy={busy === t.network} onRetry={() => run(t.network, () => onRetry(t.network))} onAccounts={onAccounts} />)}
        </div>
        {untouched && <div className="mt-6 grid grid-cols-2 gap-2.5"><Btn look="white" onClick={onChange}>Change it</Btn><Btn look="line" busy={busy === "off"} onClick={() => run("off", onTakeOff)}>Do not post</Btn></div>}
      </div>
    </>
  );
}

function Way({ t, busy, onRetry, onAccounts }: { t: SocialTarget; busy: boolean; onRetry: () => void; onAccounts: () => void }) {
  const word = t.status === "posted" ? "Posted" : t.status === "failed" ? "Did not go out" : t.note ? "Trying again" : t.status === "working" ? "Getting it ready" : "Waiting";
  const numbers = [t.views !== null && `${n(t.views)} views`, t.likes !== null && `${n(t.likes)} likes`, t.comments !== null && `${n(t.comments)} comments`, t.shares !== null && `${n(t.shares)} shares`].filter(Boolean).join(", ");
  return (
    <section className="rounded-[10px] bg-surface p-4" aria-label={NETWORK_NAME[t.network]}>
      <div className="flex items-center gap-3">
        <NetworkIcon network={t.network} size={26} />
        <h2 className="flex-1 text-[17px] font-bold">{NETWORK_NAME[t.network]}</h2>
        <p className={cn("text-[15px] font-bold", t.status === "failed" && "text-danger")}>{word}</p>
      </div>
      {numbers && <p className="mt-2.5 text-[16px] text-ink-2 tabular-nums">{numbers}</p>}
      {t.note && <p className="mt-2.5 text-[15px] leading-relaxed text-ink-2">{t.note}</p>}
      {t.url && <a href={t.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-[16px] font-bold text-[var(--blue)] underline-offset-4 hover:underline">Open on {NETWORK_NAME[t.network]} <ArrowSquareOutIcon size={18} weight="bold" aria-hidden /></a>}
      {t.status === "failed" && (
        <div className="mt-3.5 flex flex-wrap gap-2.5">
          <Btn small busy={busy} onClick={onRetry}>Try again</Btn>
          {/login/i.test(t.note ?? "") && <Btn small look="line" onClick={onAccounts}>Open accounts</Btn>}
        </div>
      )}
    </section>
  );
}

function Accounts({ accounts, note, onConnect, onDisconnect, onLogOut }: { accounts: SocialAccount[]; note: ReactNode; onConnect: (x: Network) => Promise<unknown>; onDisconnect: (x: Network) => Promise<unknown>; onLogOut?: () => void }) {
  const [busy, setBusy] = useState<Network | null>(null);
  const run = (x: Network, work: (x: Network) => Promise<unknown>) => { setBusy(x); void work(x).finally(() => setBusy(null)); };
  return (
    <div className="pw-page mx-auto w-full max-w-[560px] px-5 pb-12">
      <p className="mt-2.5 text-[16px] leading-relaxed text-ink-2">Check the names. Everything you send goes here.</p>
      {note}
      <ul className="mt-5 grid gap-3">
        {accounts.map((a) => {
          const live = a.name && !a.needsLogin;
          const label = NETWORK_NAME[a.network];
          return (
            <li key={a.network} className={cn("rounded-[10px] p-[18px]", a.needsLogin ? "bg-accent-soft" : "bg-surface")}>
              <div className="flex items-center gap-3.5">
                <NetworkIcon network={a.network} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[18px] font-bold">{a.name ?? label}</p>
                  <p className={cn("text-[14px]", a.needsLogin ? "font-semibold text-danger" : "text-ink-2")}>{live ? `${label}, connected` : a.needsLogin ? `${label}, login expired` : a.configured ? "Not connected" : "Its two keys are not set yet"}</p>
                </div>
                {live && <Btn small look="text" className="-mr-2" busy={busy === a.network} onClick={() => run(a.network, onDisconnect)}>Disconnect</Btn>}
              </div>
              {!live && a.configured && <Btn className="mt-4" busy={busy === a.network} onClick={() => run(a.network, onConnect)}>{a.needsLogin ? `Connect ${label} again` : `Connect ${label}`}</Btn>}
            </li>
          );
        })}
      </ul>
      {onLogOut && <Btn look="text" className="mt-8 -ml-6" onClick={onLogOut}>Log out</Btn>}
    </div>
  );
}

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Frame>
      <div className="mx-auto max-w-[560px] px-5 pt-16">
        <h1 className="pw-display text-[28px]">{title}</h1>
        <div className="mt-5">{children}</div>
      </div>
    </Frame>
  );
}

export const Nothing = () => <Notice title="Nothing here" />;

export function Loading() {
  return (
    <Frame>
      <div className="mx-auto max-w-[1180px] animate-pulse px-5 pt-6 sm:px-8" aria-label="Loading" role="status">
        <div className="h-9 w-40 rounded-[6px] bg-surface-3" />
        <div className="mt-20 h-[250px] max-w-[540px] rounded-[10px] bg-surface-3" />
      </div>
    </Frame>
  );
}
