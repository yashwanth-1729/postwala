// Server-only: moves one post on one network one step forward. Pure apart from the calls it is handed, so every awkward moment
// (an answer lost half way, a run that dies, a token that expired) is tested in __tests__/run.test.ts.
//
// The rule everything here serves: a reel never goes out twice. Before anything is published, the network's own handle for it (the
// Instagram container, the YouTube upload) is saved. A retry asks about that handle first and never makes a second one while the
// first could still have gone out.
import { NetworkFailure, type Fetch } from "./http";
import * as instagram from "./instagram";
import * as youtube from "./youtube";
import type { Network } from "./types";

export interface TargetRow {
  post_id: string;
  network: Network;
  status: "queued" | "working" | "posted" | "failed";
  handle: string | null;
  handle_at: string | null;
  errors: number;
}
export interface PostRow {
  id: string;
  caption: string;
  title: string;
  tags: string[];
  cover_ms: number;
  made_with_ai: boolean;
  file_path: string;
  file_bytes: number;
  publish_at: string | null;
}
export type Patch = Partial<{
  status: TargetRow["status"];
  handle: string | null;
  handle_at: string | null;
  remote_id: string;
  url: string | null;
  note: string | null;
  errors: number;
  next_try_at: string;
  posted_at: string;
}>;

export interface Tools {
  fetch: Fetch;
  now: () => number;
  /** Saves progress at once. Throws when it could not, and then nothing further may happen. */
  save: (patch: Patch) => Promise<void>;
  videoUrl: () => Promise<string>;
  videoBytes: () => Promise<Uint8Array<ArrayBuffer>>;
  instagram: () => Promise<{ id: string; token: instagram.InstagramToken }>;
  youtube: () => Promise<{ accessToken: string }>;
}

const MINUTE = 60_000;
/** A post this late has missed its evening. Nobody wants a surprise reel at 3 in the morning, so the owner decides. */
export const TOO_LATE_MS = 3 * 60 * MINUTE;
const WAITS_MIN = [1, 2, 5, 10, 20];
const PROCESSING_LIMIT_MS = 45 * MINUTE;

const iso = (ms: number) => new Date(ms).toISOString();

/** Runs one step and says what to store. Never throws for something a network did. */
export async function step(target: TargetRow, post: PostRow, tools: Tools): Promise<Patch & { login?: true }> {
  const due = post.publish_at ? Date.parse(post.publish_at) : Infinity;
  try {
    if (!post.publish_at) return { status: "queued" };
    if (!target.handle && target.errors === 0 && tools.now() - due > TOO_LATE_MS) return { status: "failed", note: "This missed its time by over 3 hours, so I held it back. Post it now or pick a new time." };
    return target.network === "instagram" ? await instagramStep(target, post, due, tools) : await youtubeStep(target, post, tools);
  } catch (error) {
    if (!(error instanceof NetworkFailure)) throw error;
    if (error.kind === "login") return { status: "failed", note: "The login has expired. Connect the account again, then try again.", login: true };
    const errors = target.errors + 1;
    if (error.kind === "fatal" || errors > WAITS_MIN.length) return { status: "failed", errors, note: error.message };
    return { errors, note: error.message, next_try_at: iso(tools.now() + WAITS_MIN[errors - 1] * MINUTE) };
  }
}

async function instagramStep(target: TargetRow, post: PostRow, due: number, tools: Tools): Promise<Patch> {
  const account = await tools.instagram();
  const posted = async (id: string, url?: string | null): Promise<Patch> => ({
    status: "posted",
    remote_id: id,
    // The reel is out. Not getting its link is no reason to call that a failure.
    url: url ?? (await instagram.permalink(tools.fetch, account.token, id).catch(() => null)),
    note: null,
    posted_at: iso(tools.now()),
  });

  if (!target.handle) {
    const handle = await instagram.createContainer(tools.fetch, account, { videoUrl: await tools.videoUrl(), caption: post.caption, coverMs: post.cover_ms, madeWithAi: post.made_with_ai });
    return { status: "working", handle, handle_at: iso(tools.now()), next_try_at: iso(tools.now() + MINUTE) };
  }

  const since = Date.parse(target.handle_at ?? "") || tools.now();
  const { status, detail } = await instagram.containerStatus(tools.fetch, account.token, target.handle);
  if (status === "PUBLISHED") {
    // It went out, but the answer never reached us.
    const found = await instagram.findPublished(tools.fetch, account, post.caption, since);
    return found ? posted(found.id, found.url) : { status: "posted", note: "It is out. The link did not come back, so open Instagram to see it.", posted_at: iso(tools.now()) };
  }
  if (status === "EXPIRED") return { status: "queued", handle: null, handle_at: null, next_try_at: iso(tools.now()) };
  // Dropping the handle lets "Try again" start fresh. This container never went public, so that cannot make a second reel.
  if (status === "ERROR") return { status: "failed", handle: null, handle_at: null, note: detail || "Instagram could not read this video." };
  if (status !== "FINISHED") {
    if (tools.now() - since > PROCESSING_LIMIT_MS) return { status: "failed", handle: null, handle_at: null, note: "Instagram is stuck on this video. Try again." };
    return { next_try_at: iso(tools.now() + MINUTE) };
  }
  if (tools.now() < due) return { next_try_at: iso(due) };
  const already = () => instagram.findPublished(tools.fetch, account, post.caption, since);
  if (target.errors > 0) {
    // An earlier try may have worked although we heard nothing, and Instagram can be slow to say so. Look before trying again.
    const found = await already();
    if (found) return posted(found.id, found.url);
  }
  try {
    return posted(await instagram.publish(tools.fetch, account, target.handle));
  } catch (error) {
    const found = error instanceof NetworkFailure && error.kind === "fatal" ? await already() : null;
    if (found) return posted(found.id, found.url);
    throw error;
  }
}

async function youtubeStep(target: TargetRow, post: PostRow, tools: Tools): Promise<Patch> {
  const { accessToken } = await tools.youtube();
  const size = post.file_bytes;
  let session = target.handle;
  let state: youtube.UploadState = { done: false, received: 0 };
  if (session) {
    state = await youtube.uploadState(tools.fetch, accessToken, session, size);
    // YouTube forgot the upload. It may have finished first, so starting over could put the video up twice.
    if (!state.done && "gone" in state) return { status: "failed", handle: null, handle_at: null, note: "YouTube lost track of this upload. Check your channel first. If it is not there, try again." };
  } else {
    session = await youtube.startUpload(tools.fetch, accessToken, { title: post.title, description: post.caption, tags: post.tags, madeWithAi: post.made_with_ai, bytes: size });
    await tools.save({ status: "working", handle: session, handle_at: iso(tools.now()) });
  }
  if (!state.done) {
    const file = await tools.videoBytes();
    if (file.length !== size) return { status: "failed", note: "The stored video is not complete. Upload it again." };
    state = await youtube.sendBytes(tools.fetch, accessToken, session, file, "received" in state ? state.received : 0);
  }
  if (!state.done) return { next_try_at: iso(tools.now() + MINUTE) };
  return {
    status: "posted",
    remote_id: state.id,
    url: `https://www.youtube.com/shorts/${state.id}`,
    note: state.privacy && state.privacy !== "public" ? `YouTube set it to ${state.privacy}. Open YouTube Studio to make it public.` : null,
    posted_at: iso(tools.now()),
  };
}
