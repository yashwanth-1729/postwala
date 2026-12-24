"use client";

import { FilmSlateIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { hashtags, MAX_BYTES, MAX_CAPTION, MAX_TITLE, NETWORK_NAME, NETWORKS, problems, type Network, type PostDraft, type SocialAccount, type SocialPost } from "@/lib/social/types";
import { cn } from "@/lib/utils";
import type { SocialApi } from "./api";
import { MADE_WITH_AI } from "./host";
import { Btn, Cover, Filmstrip, NetworkIcon, Postmark, Stamp } from "./kit";
import { Footer, PageHead } from "./shell";
import { fieldValue, nextEvening, whenLabel } from "./time";

type When = "evening" | "now" | "pick";
type Video = { url: string; durationMs: number; bytes: number; path: string | null };

export const STEPS = 3;
const TITLES = ["Pick the picture people see first", "What does it say?", "Where does it go, and when?"];
const FIELD = "w-full rounded-[8px] border-2 border-line bg-surface px-4 py-3 text-[17px] leading-relaxed font-medium text-ink outline-none placeholder:text-ink-3 focus:border-ink";
const LABEL = "text-[15px] font-bold";
const lower = (label: string) => label.replace(/^T/, "t");

/** The first line of the caption without hashtags, cut at a word if it is too long for YouTube. */
function titleFrom(caption: string): string {
  const line = caption.split("\n")[0].replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  return line.length <= MAX_TITLE ? line : line.slice(0, MAX_TITLE + 1).replace(/\s+\S*$/, "").slice(0, MAX_TITLE);
}

/** Reads the length without uploading anything. Also proves this browser, and so most phones, can play it. */
function measure(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => (Number.isFinite(v.duration) && v.videoWidth > 0 ? resolve(Math.round(v.duration * 1000)) : reject(new Error()));
    v.onerror = () => reject(new Error());
    v.src = url;
  });
}

/** One post in three steps. It stays mounted from step to step, so nothing typed is lost on the way back. */
export function Composer({ api, accounts, post, now, step, onStep, onBack, onClose, onDone }: {
  api: SocialApi;
  accounts: SocialAccount[];
  post: SocialPost | null;
  now: number;
  step: number;
  onStep: (step: number) => void;
  onBack: () => void;
  onClose: () => void;
  onDone: (message: string, draft: boolean) => void;
}) {
  const [id] = useState(() => post?.id ?? crypto.randomUUID());
  const [video, setVideo] = useState<Video | null>(post?.videoUrl ? { url: post.videoUrl, durationMs: post.durationMs, bytes: post.fileBytes, path: post.filePath } : null);
  const [share, setShare] = useState(0);
  const [caption, setCaption] = useState(post?.caption ?? "");
  // Until it is typed in, the title follows the first line of the caption.
  const [ownTitle, setTitle] = useState<string | null>(post?.title || null);
  const title = ownTitle ?? titleFrom(caption);
  const [tags, setTags] = useState(post?.tags.join(", ") ?? "");
  const [coverMs, setCoverMs] = useState(post?.coverMs ?? 0);
  const [madeWithAi, setMadeWithAi] = useState(post?.madeWithAi ?? MADE_WITH_AI);
  const connected = accounts.filter((a) => a.name && !a.needsLogin).map((a) => a.network);
  const [networks, setNetworks] = useState<Network[]>(post?.targets.length ? post.targets.map((t) => t.network) : connected);
  const evening = nextEvening(new Date(now));
  const [when, setWhen] = useState<When>(post?.publishAt ? "pick" : "evening");
  const [picked, setPicked] = useState(() => fieldValue(post?.publishAt ? new Date(post.publishAt) : evening));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"post" | "draft" | null>(null);
  const [asking, setAsking] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const uploading = useRef<AbortController | null>(null);
  const ids = { caption: useId(), title: useId(), tags: useId(), at: useId() };

  useEffect(() => () => uploading.current?.abort(), []);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!["video/mp4", "video/quicktime"].includes(file.type)) return setError("Choose an MP4 or MOV video.");
    if (file.size > MAX_BYTES) return setError(`This video is ${Math.ceil(file.size / 1024 / 1024)} MB. The limit is 50 MB, so export it a little smaller.`);
    const url = URL.createObjectURL(file);
    let durationMs: number;
    try {
      durationMs = await measure(url);
    } catch {
      return setError("This video cannot be played here. Export it as a normal MP4.");
    }
    uploading.current?.abort();
    const stop = (uploading.current = new AbortController());
    setShare(0);
    setCoverMs(0);
    setVideo({ url, durationMs, bytes: file.size, path: null });
    try {
      const path = await api.upload(id, file, setShare, stop.signal);
      if (!stop.signal.aborted) setVideo({ url, durationMs, bytes: file.size, path });
    } catch (e) {
      if (stop.signal.aborted) return;
      setVideo(null);
      setError(e instanceof Error ? e.message : "The video did not upload. Try again.");
    }
  };

  const at = when === "now" ? new Date(now) : when === "evening" ? evening : new Date(picked);
  const atOk = !Number.isNaN(at.getTime());
  const draft = (publishAt: string | null): PostDraft | null =>
    video?.path
      ? { id, caption: caption.trim(), title: title.trim().slice(0, MAX_TITLE), tags: tags.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean), coverMs, madeWithAi, filePath: video.path, fileBytes: video.bytes, durationMs: video.durationMs, publishAt, networks }
      : null;

  const next = () => {
    const wrong =
      step === 0
        ? !video && "Choose a video first."
        : (caption.length > MAX_CAPTION && `The caption is ${caption.length - MAX_CAPTION} characters too long.`) || (title.length > MAX_TITLE && `The YouTube title is ${title.length - MAX_TITLE} characters too long.`);
    setError(wrong || null);
    if (!wrong) onStep(step + 1);
  };

  const finish = () => {
    const d = draft(null);
    const off = networks.find((n) => !connected.includes(n));
    const wrong = !d
      ? "Wait for the video to finish uploading."
      : off
        ? `Connect ${NETWORK_NAME[off]} first, or switch it off for this post.`
        : when === "pick" && !(at.getTime() > now)
          ? "Pick a time that is still to come."
          : problems(d)[0];
    setError(wrong ?? null);
    if (wrong) return;
    if (when === "now") setAsking(true);
    else void send("post");
  };

  const send = async (kind: "post" | "draft") => {
    const d = draft(kind === "draft" ? null : (when === "now" ? new Date() : at).toISOString());
    if (!d) return setError("Wait for the video to finish uploading.");
    setBusy(kind);
    setError(null);
    try {
      await api.save(d);
      onDone(kind === "draft" ? "Saved as a draft." : when === "now" ? "On its way. Instagram takes a few minutes." : `It goes out ${lower(whenLabel(at, new Date(now)))}.`, kind === "draft");
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Try again.");
      setBusy(null);
      setAsking(false);
    }
  };

  // A new post with an uploaded video is work worth keeping. A change to an older one is dropped, and the old one stays.
  const close = () => (!post && video?.path ? void send("draft") : onClose());
  const names = networks.map((n) => accounts.find((a) => a.network === n)?.name).filter(Boolean).join(" and ");

  let body: ReactNode;
  if (step === 0) {
    body = (
      <>
        <input ref={input} type="file" accept="video/mp4,video/quicktime" className="sr-only" tabIndex={-1} aria-label="Video file" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
        {video ? (
          <>
            <Preview key={video.url} url={video.url} coverMs={coverMs} />
            <div className="mx-auto mt-6 max-w-[440px]"><Filmstrip url={video.url} durationMs={video.durationMs} value={coverMs} onChange={setCoverMs} /></div>
            <p className="mx-auto mt-3 max-w-[440px] text-[15px] leading-snug text-ink-2">Slide the red frame. Instagram uses this picture. YouTube picks its own.</p>
            {!post && <div className="mx-auto max-w-[440px]"><Btn look="text" small className="-ml-4" onClick={() => input.current?.click()}>Choose another video</Btn></div>}
          </>
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
            className="mx-auto block rounded-[4px]"
          >
            <Stamp width={240}>
              <span className={cn("grid size-full place-content-center justify-items-center gap-3 px-4 text-center transition-colors", over ? "bg-accent-soft" : "bg-surface-2")}>
                <FilmSlateIcon size={40} weight="bold" className="text-accent" aria-hidden />
                <span className="text-[18px] font-bold">Choose a video</span>
                <span className="text-[14px] leading-snug text-ink-2">Upright, up to 3 minutes and 50 MB</span>
              </span>
            </Stamp>
          </button>
        )}
      </>
    );
  } else if (step === 1) {
    body = (
      <div className="space-y-6">
        <div>
          <label htmlFor={ids.caption} className={LABEL}>Caption</label>
          <textarea id={ids.caption} rows={7} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={"First line people see\n\n#yourtopic"} className={cn(FIELD, "mt-2 block resize-y")} />
          <p className={cn("mt-2 flex justify-between text-[14px] text-ink-2 tabular-nums", caption.length > MAX_CAPTION && "font-bold text-danger")}>
            <span>{hashtags(caption).length} hashtags</span>
            <span>{caption.length} of 2,200</span>
          </p>
        </div>
        {networks.includes("youtube") && (
          <>
            <div>
              <label htmlFor={ids.title} className={LABEL}>YouTube title</label>
              <input id={ids.title} value={title} onChange={(e) => setTitle(e.target.value)} className={cn(FIELD, "mt-2 h-14")} />
              <p className={cn("mt-2 text-[14px] text-ink-2 tabular-nums", title.length > MAX_TITLE && "font-bold text-danger")}>{ownTitle === null ? "Taken from your first line. Change it if you like." : `${title.length} of ${MAX_TITLE}`}</p>
            </div>
            <div>
              <label htmlFor={ids.tags} className={LABEL}>YouTube tags</label>
              <input id={ids.tags} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comedy, gym" className={cn(FIELD, "mt-2 h-14")} />
              <p className="mt-2 text-[14px] text-ink-2">Optional. Put a comma between them.</p>
            </div>
          </>
        )}
        <label className="flex min-h-11 items-start gap-3.5">
          <input type="checkbox" checked={madeWithAi} onChange={(e) => setMadeWithAi(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-[var(--accent)]" />
          <span>
            <span className="text-[16px] font-bold">Made with AI</span>
            <span className="block text-[14px] leading-snug text-ink-2">Adds the AI label. Both networks ask for it on made-up scenes that look real.</span>
          </span>
        </label>
      </div>
    );
  } else {
    body = (
      <div className="space-y-6">
        <div className="space-y-2.5">
          {NETWORKS.map((n) => {
            const a = accounts.find((x) => x.network === n);
            const live = !!a?.name && !a.needsLogin;
            return (
              <label key={n} className="flex min-h-16 items-center gap-3.5 rounded-[8px] bg-surface px-4">
                <NetworkIcon network={n} size={26} />
                <span className="min-w-0 flex-1 text-[17px] font-bold">
                  {NETWORK_NAME[n]}
                  <span className={cn("block truncate text-[14px] font-medium", live ? "text-ink-2" : "text-danger")}>{live ? a.name : "Not connected"}</span>
                </span>
                <input type="checkbox" checked={networks.includes(n)} onChange={(e) => setNetworks((all) => (e.target.checked ? [...all, n] : all.filter((x) => x !== n)))} className="size-[26px] accent-[var(--accent)]" aria-label={`Send to ${NETWORK_NAME[n]}`} />
              </label>
            );
          })}
        </div>
        <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="When">
          {([["evening", "8 PM", whenLabel(evening, new Date(now)).split(",")[0]], ["now", "Now", "Right away"], ["pick", "Other", "Pick a time"]] as const).map(([value, big, small]) => {
            const on = when === value;
            return (
              <button key={value} type="button" role="radio" aria-checked={on} onClick={() => { setWhen(value); setAsking(false); setError(null); }} className={cn("min-h-[76px] rounded-[8px] border-2 px-2 text-[18px] font-bold transition-colors", on ? "border-ink bg-ink text-white" : "border-line bg-surface hover:border-ink")}>
                {big}
                <span className={cn("mt-0.5 block text-[14px] font-medium", on ? "text-surface-2" : "text-ink-2")}>{small}</span>
              </button>
            );
          })}
        </div>
        {when === "pick" && (
          <div>
            <label htmlFor={ids.at} className={LABEL}>Day and time</label>
            <input id={ids.at} type="datetime-local" value={picked} min={fieldValue(new Date(now))} onChange={(e) => setPicked(e.target.value)} className={cn(FIELD, "mt-2 h-14")} />
          </div>
        )}
        {video && atOk && (
          <div className="flex items-center gap-1 rounded-[10px] bg-surface p-4 [--mark:var(--surface)]">
            <Stamp width={96} className="!bg-surface-2"><Cover url={video.url} ms={coverMs} /></Stamp>
            <div className="min-w-0 flex-1">
              <Postmark at={at} height={88} className="-ml-6 text-accent" />
              <p className="mt-2.5 ml-3 text-[16px] leading-snug font-semibold">{networks.length ? `Goes out ${when === "now" ? "right away" : lower(whenLabel(at, new Date(now)))}${networks.length > 1 ? ", on both" : ` on ${NETWORK_NAME[networks[0]]}`}.` : "Choose at least one place."}</p>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <PageHead title={step === 0 && !video ? "Choose your video" : TITLES[step]} onBack={step > 0 ? onBack : undefined} onClose={close} closing={busy === "draft"} step={step} />
      <div className="mx-auto w-full max-w-[560px] px-5 pt-6 pb-44">{body}</div>
      <Footer>
        {error && <p role="alert" className="mb-3 text-[15px] font-bold text-danger">{error}</p>}
        {video && !video.path && (
          <div className="mb-3" role="status">
            <p className="text-[14px] font-bold tabular-nums">Uploading, {Math.round(share * 100)}%</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full origin-left bg-[var(--blue)] transition-transform" style={{ transform: `scaleX(${share})` }} /></div>
          </div>
        )}
        {asking ? (
          <>
            <p className="mb-3 text-[16px] leading-snug font-semibold">This goes public on {names} right away. It cannot be taken back from here.</p>
            <div className="grid grid-cols-2 gap-2.5"><Btn look="line" onClick={() => setAsking(false)}>Not yet</Btn><Btn busy={busy === "post"} onClick={() => void send("post")}>Yes, post it</Btn></div>
          </>
        ) : step < STEPS - 1 ? (
          <Btn className="w-full" onClick={next}>{step === 0 ? "Next: the words" : "Next: when and where"}</Btn>
        ) : (
          <div className="grid grid-cols-[1fr_auto] gap-2.5"><Btn busy={busy === "post"} disabled={busy !== null} onClick={finish}>{when === "now" ? "Post now" : "Schedule it"}</Btn><Btn look="line" busy={busy === "draft"} disabled={busy !== null || !video?.path} onClick={() => void send("draft")}>Draft</Btn></div>
        )}
      </Footer>
    </>
  );
}

function Preview({ url, coverMs }: { url: string; coverMs: number }) {
  const v = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!v.current) return;
    v.current.pause();
    v.current.currentTime = Math.max(0.03, coverMs / 1000);
  }, [coverMs]);
  return (
    <div className="relative mx-auto w-fit">
      <Stamp width={204}>
        <video ref={v} src={url} playsInline preload="auto" className="size-full object-cover" aria-label="Your video" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { if (v.current) v.current.currentTime = coverMs / 1000; }} />
      </Stamp>
      <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={() => { const el = v.current; if (el) void (playing ? el.pause() : el.play().catch(() => {})); }} className="absolute right-6 bottom-6 grid size-12 place-items-center rounded-full bg-ink text-white">
        {playing ? <PauseIcon size={20} weight="fill" aria-hidden /> : <PlayIcon size={20} weight="fill" aria-hidden />}
      </button>
    </div>
  );
}
