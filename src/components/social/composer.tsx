"use client";

import { FilmSlateIcon, InstagramLogoIcon, YoutubeLogoIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Sheet, Toggle } from "@/components/ui";
import { hashtags, MAX_BYTES, MAX_CAPTION, MAX_TITLE, NETWORK_NAME, NETWORKS, problems, type Network, type PostDraft, type SocialAccount, type SocialPost } from "@/lib/social/types";
import { cn } from "@/lib/utils";
import type { SocialApi } from "./api";
import { MADE_WITH_AI } from "./host";
import { fieldValue, nextEvening, whenLabel } from "./time";

export const NETWORK_ICON = { instagram: InstagramLogoIcon, youtube: YoutubeLogoIcon } as const;

type When = "evening" | "now" | "pick";
type Video = { url: string; durationMs: number; bytes: number; path: string | null };

const FIELD = "w-full rounded-2xl border border-line-strong/60 bg-surface px-4 py-3 text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/25";
const LABEL = "text-[14px] font-semibold";
const seconds = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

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

export function Composer({ api, accounts, post, now, onDone, onCancel }: { api: SocialApi; accounts: SocialAccount[]; post: SocialPost | null; now: number; onDone: (message: string) => void; onCancel?: () => void }) {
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
  const [networks, setNetworks] = useState<Network[]>(post ? post.targets.map((t) => t.network) : connected);
  const evening = nextEvening(new Date(now));
  const [when, setWhen] = useState<When>(post?.publishAt ? "pick" : "evening");
  const [picked, setPicked] = useState(() => fieldValue(post?.publishAt ? new Date(post.publishAt) : evening));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"post" | "draft" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [over, setOver] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploading = useRef<AbortController | null>(null);
  const ids = { caption: useId(), title: useId(), tags: useId(), cover: useId(), at: useId() };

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
  const draft = (publishAt: string | null): PostDraft | null =>
    video?.path
      ? { id, caption: caption.trim(), title: title.trim(), tags: tags.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean), coverMs, madeWithAi, filePath: video.path, fileBytes: video.bytes, durationMs: video.durationMs, publishAt, networks }
      : null;

  const check = (): string | null => {
    const d = draft(null);
    if (!video) return "Choose a video first.";
    if (!d) return "Wait for the video to finish uploading.";
    const off = networks.find((n) => !connected.includes(n));
    if (off) return `Connect ${NETWORK_NAME[off]} first, or switch it off for this post.`;
    if (when === "pick" && !(at.getTime() > now)) return "Pick a time that is still to come.";
    return problems(d)[0] ?? null;
  };

  const send = async (kind: "post" | "draft") => {
    const d = draft(kind === "draft" ? null : (when === "now" ? new Date() : at).toISOString());
    if (!d) return setError("Wait for the video to finish uploading.");
    setBusy(kind);
    setError(null);
    try {
      await api.save(d);
      onDone(kind === "draft" ? "Saved as a draft." : when === "now" ? "On its way. Instagram takes a few minutes." : `It goes out ${whenLabel(at, new Date(now)).replace(/^T/, "t")}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Try again.");
    } finally {
      setBusy(null);
      setConfirm(false);
    }
  };

  const press = () => {
    const wrong = check();
    setError(wrong);
    if (wrong) return;
    if (when === "now") setConfirm(true);
    else void send("post");
  };

  const seek = (ms: number) => {
    setCoverMs(ms);
    const v = player.current;
    if (!v) return;
    v.pause();
    v.currentTime = ms / 1000;
  };

  const tagCount = hashtags(caption).length;
  const names = networks.map((n) => accounts.find((a) => a.network === n)?.name).filter(Boolean).join(" and ");

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] sm:gap-7">
      <div className="mx-auto w-full max-w-[240px]">
        <input ref={input} type="file" accept="video/mp4,video/quicktime" className="sr-only" tabIndex={-1} aria-label="Video file" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
        {video ? (
          <>
            <div className="relative overflow-hidden rounded-3xl bg-ink">
              <video ref={player} src={post?.coverMs ? `${video.url}#t=${post.coverMs / 1000}` : video.url} playsInline controls preload="metadata" className="aspect-[9/16] w-full object-contain" aria-label="Your video" />
              {!video.path && (
                <div className="absolute inset-x-0 bottom-0 bg-ink/80 px-4 py-3 text-surface" role="status">
                  <p className="text-[13px] font-semibold tabular">Uploading {Math.round(share * 100)}%</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface/25">
                    <div className="h-full origin-left bg-accent transition-transform" style={{ transform: `scaleX(${share})` }} />
                  </div>
                </div>
              )}
            </div>
            <label htmlFor={ids.cover} className={cn(LABEL, "mt-4 flex justify-between")}>
              Cover picture <span className="font-normal text-ink-2 tabular">{seconds(coverMs)}</span>
            </label>
            <input id={ids.cover} type="range" min={0} max={video.durationMs} step={33} value={coverMs} onChange={(e) => seek(Number(e.target.value))} className="mt-2 h-8 w-full accent-[var(--accent)]" />
            <p className="text-[13px] leading-snug text-ink-2">Slide to the picture people see first. Instagram uses this one. YouTube picks its own.</p>
            {!post && (
              <button type="button" onClick={() => input.current?.click()} className="mt-1 min-h-11 text-[14px] font-semibold text-accent-text">
                Choose another video
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
            className={cn("grid aspect-[9/12] w-full place-content-center justify-items-center gap-3 rounded-3xl border-2 border-dashed px-6 text-center transition-colors sm:aspect-[9/16]", over ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-2/60 hover:bg-surface-2")}
          >
            <FilmSlateIcon size={36} weight="bold" className="text-accent" aria-hidden />
            <span className="text-[16px] font-semibold">Choose a video</span>
            <span className="text-[13px] leading-snug text-ink-2">Standing up (9:16), up to 3 minutes and 50 MB</span>
          </button>
        )}
      </div>

      <div className="min-w-0 space-y-5">
        <div>
          <label htmlFor={ids.caption} className={LABEL}>Caption</label>
          <textarea id={ids.caption} rows={6} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={"First line people see\n\n#yourtopic"} className={cn(FIELD, "mt-2 resize-y")} />
          <p className={cn("mt-1 flex justify-between text-[13px] text-ink-2 tabular", caption.length > MAX_CAPTION && "font-semibold text-danger")}>
            <span>{tagCount} hashtags</span>
            <span>{caption.length} / {MAX_CAPTION}</span>
          </p>
        </div>

        <fieldset>
          <legend className={LABEL}>Where it goes</legend>
          <div className="mt-2 grid gap-2">
            {NETWORKS.map((n) => {
              const a = accounts.find((x) => x.network === n);
              const Icon = NETWORK_ICON[n];
              return (
                <div key={n} className="flex min-h-14 items-center gap-3 rounded-2xl bg-surface-2/70 px-4">
                  <Icon size={22} weight="bold" className="shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                    {NETWORK_NAME[n]} <span className="font-normal text-ink-2">{a?.name && !a.needsLogin ? a.name : "not connected"}</span>
                  </span>
                  <Toggle checked={networks.includes(n)} onChange={(on) => setNetworks((all) => (on ? [...all, n] : all.filter((x) => x !== n)))} label={`Post to ${NETWORK_NAME[n]}`} />
                </div>
              );
            })}
          </div>
        </fieldset>

        {networks.includes("youtube") && (
          <div className="grid gap-4">
            <div>
              <label htmlFor={ids.title} className={LABEL}>YouTube title</label>
              <input id={ids.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Taken from your caption" className={cn(FIELD, "mt-2")} />
              <p className={cn("mt-1 text-right text-[13px] text-ink-2 tabular", title.length > MAX_TITLE && "font-semibold text-danger")}>{title.length} / {MAX_TITLE}</p>
            </div>
            <div>
              <label htmlFor={ids.tags} className={LABEL}>YouTube tags <span className="font-normal text-ink-2">with commas between, optional</span></label>
              <input id={ids.tags} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comedy, gym" className={cn(FIELD, "mt-2")} />
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className={LABEL}>Made with AI</p>
            <p className="text-[13px] leading-snug text-ink-2">Shows the AI label. Both networks ask for it on made-up scenes that look real.</p>
          </div>
          <Toggle checked={madeWithAi} onChange={setMadeWithAi} label="Made with AI" />
        </div>

        <fieldset>
          <legend className={LABEL}>When</legend>
          <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="When">
            {([["evening", whenLabel(evening, new Date(now)).split(", ")], ["now", ["Now"]], ["pick", ["Other time"]]] as const).map(([value, lines]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={when === value}
                onClick={() => setWhen(value)}
                className={cn("min-h-12 rounded-2xl px-2 text-[14px] leading-tight font-semibold transition-colors", when === value ? "bg-ink text-surface" : "bg-surface-2 text-ink hover:bg-surface-3")}
              >
                {lines.map((line) => <span key={line} className="block">{line}</span>)}
              </button>
            ))}
          </div>
          {when === "pick" && (
            <div className="mt-3">
              <label htmlFor={ids.at} className="sr-only">Day and time</label>
              <input id={ids.at} type="datetime-local" value={picked} min={fieldValue(new Date(now))} onChange={(e) => setPicked(e.target.value)} className={FIELD} />
            </div>
          )}
        </fieldset>

        {error && <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[14px] font-medium text-danger">{error}</p>}

        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Button size="xl" block onClick={press} loading={busy === "post"} disabled={busy !== null}>
            {when === "now" ? "Post now" : `Schedule for ${Number.isNaN(at.getTime()) ? "…" : whenLabel(at, new Date(now)).replace(/^T/, "t")}`}
          </Button>
          <Button size="xl" variant="secondary" onClick={() => void send("draft")} loading={busy === "draft"} disabled={busy !== null || !video?.path}>
            Save draft
          </Button>
        </div>
        {onCancel && <button type="button" onClick={onCancel} className="min-h-11 text-[14px] font-semibold text-ink-2 hover:text-ink">Close without changes</button>}
      </div>

      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Post this now?">
        <p className="text-[16px] leading-relaxed text-ink-2">It goes public on {names}. It cannot be taken back from here.</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="lg" variant="secondary" onClick={() => setConfirm(false)}>Not yet</Button>
          <Button size="lg" onClick={() => void send("post")} loading={busy === "post"}>Post now</Button>
        </div>
      </Sheet>
    </div>
  );
}
