"use client";

import { ArrowSquareOutIcon, CheckCircleIcon, ClockIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { NETWORK_NAME, type Network, type SocialPost, type SocialTarget } from "@/lib/social/types";
import { cn } from "@/lib/utils";
import { NETWORK_ICON } from "./composer";
import { whenLabel } from "./time";

const n = (x: number) => x.toLocaleString("en-IN");

function state(t: SocialTarget, publishAt: string | null, now: number): string {
  if (t.status === "posted") return "Posted";
  if (t.status === "failed") return "Did not go out";
  if (!publishAt) return "Draft";
  if (t.note) return "Trying again";
  return t.status === "working" || Date.parse(publishAt) <= now ? "Getting it ready" : "Waiting";
}

export function PostCard({ post, now, onEdit, onUnschedule, onDelete, onRetry }: { post: SocialPost; now: number; onEdit: () => void; onUnschedule: () => Promise<void>; onDelete: () => Promise<void>; onRetry: (network: Network) => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const run = (key: string, work: () => Promise<void>) => {
    setBusy(key);
    void work().finally(() => setBusy(null));
  };
  const waiting = post.targets.every((t) => t.status === "queued");
  const isDraft = !post.publishAt;
  const first = post.caption.split("\n")[0] || post.title || "No caption yet";

  return (
    <li className="flex gap-4 rounded-3xl bg-surface p-4 shadow-card">
      <div className="aspect-[9/16] w-[76px] shrink-0 self-start overflow-hidden rounded-2xl bg-surface-2">
        {/* The time in the address shows the cover without playing anything. */}
        {post.videoUrl && <video src={`${post.videoUrl}#t=${Math.max(0.05, post.coverMs / 1000)}`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden className="size-full object-cover" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15px] leading-snug font-semibold">{first}</p>
        <p className="mt-0.5 text-[13px] text-ink-2 tabular">{isDraft ? "Draft" : whenLabel(new Date(post.publishAt!), new Date(now))}</p>
        <ul className="mt-3 space-y-2.5">
          {post.targets.map((t) => {
            const Icon = NETWORK_ICON[t.network];
            const Mark = t.status === "posted" ? CheckCircleIcon : t.status === "failed" ? WarningCircleIcon : ClockIcon;
            const numbers = [t.views !== null && `${n(t.views)} views`, t.likes !== null && `${n(t.likes)} likes`, t.comments !== null && `${n(t.comments)} comments`, t.shares !== null && `${n(t.shares)} shares`].filter(Boolean);
            return (
              <li key={t.network} className="text-[14px]">
                <p className="flex items-center gap-2">
                  <Icon size={18} weight="bold" className="shrink-0" aria-label={NETWORK_NAME[t.network]} />
                  <Mark size={16} weight="fill" className={cn("shrink-0", t.status === "posted" ? "text-ok" : t.status === "failed" ? "text-danger" : "text-ink-3")} aria-hidden />
                  <span className={cn("min-w-0 truncate", t.status === "failed" && "font-semibold text-danger")}>{state(t, post.publishAt, now)}</span>
                  {t.url && (
                    <a href={t.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex min-h-8 shrink-0 items-center gap-1 font-semibold text-accent-text">
                      Open <ArrowSquareOutIcon size={14} weight="bold" aria-hidden />
                    </a>
                  )}
                </p>
                {numbers.length > 0 && <p className="mt-0.5 pl-[42px] text-[13px] text-ink-2 tabular">{numbers.join(" · ")}</p>}
                {t.note && <p className="mt-1 pl-[42px] text-[13px] leading-snug text-ink-2">{t.note}</p>}
                {t.status === "failed" && (
                  <Button size="sm" variant="secondary" className="mt-2 ml-[42px]" loading={busy === t.network} onClick={() => run(t.network, () => onRetry(t.network))}>
                    Try again
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {(waiting || isDraft) && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={onEdit}>{isDraft ? "Open" : "Change"}</Button>
            {!isDraft && <Button size="sm" variant="ghost" loading={busy === "off"} onClick={() => run("off", onUnschedule)}>Do not post</Button>}
            {isDraft && (
              <Button size="sm" variant={sure ? "danger" : "ghost"} loading={busy === "delete"} onBlur={() => setSure(false)} onClick={() => (sure ? run("delete", onDelete) : setSure(true))}>
                {sure ? "Delete for good?" : "Delete"}
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
