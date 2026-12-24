"use client";

import { InstagramLogoIcon, YoutubeLogoIcon } from "@phosphor-icons/react";
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { Network } from "@/lib/social/types";
import { cn } from "@/lib/utils";
import { markTime } from "./time";

export const NETWORK_ICON = { instagram: InstagramLogoIcon, youtube: YoutubeLogoIcon } as const;

export function NetworkIcon({ network, size = 20, className }: { network: Network; size?: number; className?: string }) {
  const Icon = NETWORK_ICON[network];
  return <Icon size={size} weight="bold" className={cn("shrink-0", className)} aria-hidden />;
}

const LOOK = {
  red: "bg-accent text-accent-ink hover:brightness-110",
  white: "bg-surface text-ink hover:bg-surface-2",
  line: "bg-transparent text-ink shadow-[inset_0_0_0_2px_var(--ink)] hover:bg-surface",
  text: "bg-transparent text-ink-2 hover:text-ink",
};

export function Btn({ look = "red", small, busy, disabled, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof LOOK; small?: boolean; busy?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn("relative inline-flex items-center justify-center rounded-[6px] font-bold transition-[background-color,filter,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50", small ? "min-h-11 px-4 text-[15px]" : "min-h-14 px-6 text-[17px]", LOOK[look], className)}
      {...rest}
    >
      <span className={cn("inline-flex items-center gap-2.5", busy && "invisible")}>{children}</span>
      {busy && <span className="absolute size-5 animate-spin rounded-full border-[3px] border-current border-t-transparent" aria-hidden />}
    </button>
  );
}

/** The cover in its frame. `width` is rounded to the holes, and the height follows the picture's 9:16. */
export function Stamp({ width, children, className }: { width: number; children: ReactNode; className?: string }) {
  const w = Math.round(width / 12) * 12;
  const pad = Math.max(9, Math.round(w / 14));
  const h = Math.round(((w - 2 * pad) * (16 / 9) + 2 * pad) / 12) * 12;
  return (
    <span className={cn("pw-stamp block", className)} style={{ width: w, height: h, padding: pad }}>
      <span className="block size-full overflow-hidden bg-surface-3">{children}</span>
    </span>
  );
}

/** One still picture out of a stored video. The time in the address shows it without playing anything. */
export function Cover({ url, ms }: { url: string | null; ms: number }) {
  return url ? <video src={`${url}#t=${Math.max(0.05, ms / 1000)}`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden className="size-full object-cover" /> : null;
}

/** The round mark with the waves. Decoration: the same time is always written out next to it. */
export function Postmark({ at, word, height = 88, className }: { at: Date; word?: string; height?: number; className?: string }) {
  const { time, day } = markTime(at);
  const big = word ?? time;
  return (
    <svg key={big + day} viewBox="0 0 150 96" height={height} width={(height * 150) / 96} className={cn("pw-mark block -rotate-[10deg]", className)} aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="48" cy="48" r="44" fill="var(--mark, var(--bg))" />
        <circle cx="48" cy="48" r="37" />
        <path d="M96 30q9-7 18 0t18 0 18 0M98 42q9-7 18 0t18 0 16 0M98 54q9-7 18 0t18 0 16 0M96 66q9-7 18 0t18 0 18 0" />
      </g>
      <g textAnchor="middle" fill="currentColor" fontFamily="inherit">
        <text x="48" y="47" fontWeight="800" fontSize={big.length < 6 ? 21 : 16.5}>{big}</text>
        <text x="48" y="64" fontWeight="700" fontSize="12.5">{day}</text>
      </g>
    </svg>
  );
}

const FRAMES = 6;

/** Six pictures along the video, with a slider on top to pick the cover. */
export function Filmstrip({ url, durationMs, value, onChange }: { url: string; durationMs: number; value: number; onChange: (ms: number) => void }) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const canvases = [...(strip.current?.querySelectorAll("canvas") ?? [])];
    const v = document.createElement("video");
    let stopped = false;
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    const at = (seconds: number) =>
      new Promise<void>((done) => {
        v.addEventListener("seeked", () => done(), { once: true });
        v.currentTime = seconds;
      });
    v.addEventListener("loadeddata", () => {
      void (async () => {
        for (const [i, c] of canvases.entries()) {
          await at(((i + 0.5) / FRAMES) * v.duration);
          if (stopped) return;
          const side = Math.min(v.videoWidth, v.videoHeight * (c.width / c.height));
          c.getContext("2d")?.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side * (c.height / c.width)) / 2, side, side * (c.height / c.width), 0, 0, c.width, c.height);
        }
      })();
    }, { once: true });
    return () => {
      stopped = true;
      v.removeAttribute("src");
      v.load();
    };
  }, [url]);

  return (
    <div ref={strip} className="pw-strip rounded-[6px]">
      <div className="flex gap-px overflow-hidden rounded-[6px] bg-surface-3">
        {Array.from({ length: FRAMES }, (_, i) => <canvas key={i} width={116} height={144} className="h-[72px] min-w-0 flex-1 object-cover" aria-hidden />)}
      </div>
      <span className="pointer-events-none absolute inset-y-[-3px] w-[46px] rounded-[6px] border-4 border-accent" style={{ left: `calc(${(value / durationMs) * 100}% - ${(value / durationMs) * 46}px)` }} aria-hidden />
      <input type="range" min={0} max={durationMs} step={33} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Cover picture" aria-valuetext={`${(value / 1000).toFixed(1)} seconds into the video`} />
    </div>
  );
}
