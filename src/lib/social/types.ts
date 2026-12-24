// The posting tool's shapes and rules, shared by the screen and the server. No secrets here. See docs/SOCIAL_POSTING.md.

export const NETWORKS = ["instagram", "youtube"] as const;
export type Network = (typeof NETWORKS)[number];
export const NETWORK_NAME: Record<Network, string> = { instagram: "Instagram", youtube: "YouTube" };

export type TargetStatus = "queued" | "working" | "posted" | "failed";

export interface SocialTarget {
  network: Network;
  status: TargetStatus;
  url: string | null;
  note: string | null;
  postedAt: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
}

export interface SocialPost {
  id: string;
  caption: string;
  title: string;
  tags: string[];
  coverMs: number;
  madeWithAi: boolean;
  filePath: string;
  fileBytes: number;
  durationMs: number;
  publishAt: string | null;
  createdAt: string;
  /** A private link that stops working after an hour. Null once the stored video has been cleared. */
  videoUrl: string | null;
  targets: SocialTarget[];
}

export interface SocialAccount {
  network: Network;
  /** The keys for this network are set on the server, so it can be connected. */
  configured: boolean;
  name: string | null;
  needsLogin: boolean;
}

export interface SocialOverview {
  accounts: SocialAccount[];
  posts: SocialPost[];
}

export interface PostDraft {
  id: string;
  caption: string;
  title: string;
  tags: string[];
  coverMs: number;
  madeWithAi: boolean;
  filePath: string;
  fileBytes: number;
  durationMs: number;
  /** ISO time, or null for a draft. */
  publishAt: string | null;
  networks: Network[];
}

/** The storage plan's limit for one file. */
export const MAX_BYTES = 50 * 1024 * 1024;
export const MAX_CAPTION = 2200;
export const MAX_TITLE = 100;
export const MAX_HASHTAGS = 30;
const MAX_MENTIONS = 20;
/** Instagram takes reels from 3 seconds to 15 minutes. Longer than 3 minutes, YouTube shows a normal video, not a Short. */
const MIN_MS = 3000;
const MAX_MS = 3 * 60_000;

export const hashtags = (text: string): string[] => text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
/** YouTube counts all tags together, and a tag with a space also costs two quotation marks. */
export const tagsLength = (tags: string[]): number => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0) + 1, 0);

/** What stops this post from going out, in the order to fix it. Empty when it is ready. */
export function problems(d: PostDraft): string[] {
  const out: string[] = [];
  if (!d.networks.length) out.push("Choose Instagram, YouTube or both.");
  if (d.fileBytes > MAX_BYTES) out.push("The video is over 50 MB. Export it a little smaller.");
  if (d.durationMs < MIN_MS) out.push("The video is shorter than 3 seconds.");
  if (d.durationMs > MAX_MS) out.push("The video is longer than 3 minutes.");
  if (d.coverMs > d.durationMs) out.push("Pick the cover again.");
  if (d.caption.length > MAX_CAPTION) out.push(`The caption is ${d.caption.length - MAX_CAPTION} characters too long.`);
  if (d.networks.includes("instagram")) {
    if (hashtags(d.caption).length > MAX_HASHTAGS) out.push(`Instagram allows ${MAX_HASHTAGS} hashtags.`);
    if ((d.caption.match(/@[\w.]+/g) ?? []).length > MAX_MENTIONS) out.push(`Instagram allows ${MAX_MENTIONS} tagged people.`);
  }
  if (d.networks.includes("youtube")) {
    if (!d.title.trim()) out.push("YouTube needs a title.");
    if (d.title.length > MAX_TITLE) out.push(`The YouTube title is ${d.title.length - MAX_TITLE} characters too long.`);
    if (/[<>]/.test(d.title + d.caption)) out.push("YouTube does not allow < or >.");
    if (tagsLength(d.tags) > 500) out.push("Too many YouTube tags.");
  }
  return out;
}
