// Server-only: Instagram API with Unified Login (graph.facebook.com), the only one Meta gives new apps since October 2026.
// One professional account, owned by the app's owner, so Standard Access is enough.
// https://developers.facebook.com/documentation/instagram-platform/content-publishing
import { jsonOf, NetworkFailure, plain, send, type Fetch } from "./http";

const API = "https://graph.facebook.com/v27.0";

export interface InstagramToken {
  accessToken: string;
}

async function call(fetcher: Fetch, url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await send(fetcher, url, init);
  const body = await jsonOf(res);
  if (res.ok) return body;
  const error = (body.error ?? {}) as { code?: number; message?: string; error_user_msg?: string; is_transient?: boolean };
  const message = plain(error.error_user_msg ?? error.message ?? body.error_message, `Instagram answered ${res.status}.`);
  if (error.code === 190 || error.code === 10 || error.code === 200 || res.status === 401) throw new NetworkFailure("login", message, res.status);
  // 4, 17, 32 and 613 are "too many calls"; 1 and 2 are Instagram's own trouble.
  const passing = error.is_transient || res.status >= 500 || res.status === 429 || [1, 2, 4, 17, 32, 613].includes(error.code ?? 0);
  throw new NetworkFailure(passing ? "retry" : "fatal", message, res.status);
}

const query = (params: Record<string, string>) => new URLSearchParams(params).toString();
const form = (params: Record<string, string>): RequestInit => ({ method: "POST", body: new URLSearchParams(params) });
const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** `config` is the login configuration made in Meta's dashboard. It holds the permissions, so they are not listed here. */
export interface MetaApp {
  id: string;
  secret: string;
  config: string;
}

export function authorizeUrl(app: MetaApp, redirectUri: string, state: string): string {
  return `https://www.facebook.com/dialog/oauth?${query({ client_id: app.id, config_id: app.config, redirect_uri: redirectUri, response_type: "code", prompt: "login", state })}`;
}

export interface Connected<T> {
  externalId: string;
  name: string;
  token: T;
  expiresAt: string | null;
}

/** Trades the one-time code for a token that belongs to the owner's business portfolio, and reads which account it is for. */
export async function connect(fetcher: Fetch, app: MetaApp, code: string, redirectUri: string, now: number): Promise<Connected<InstagramToken>> {
  const r = await call(fetcher, `${API}/oauth/access_token?${query({ client_id: app.id, client_secret: app.secret, redirect_uri: redirectUri, code: code.replace(/#_$/, "") })}`);
  const accessToken = text(r.access_token);
  if (!accessToken) throw new NetworkFailure("fatal", "Meta did not give access.");
  const answer = await call(fetcher, `${API}/me/assigned_instagram_accounts?${query({ fields: "id,username", access_token: accessToken })}`);
  const accounts = (answer.data as Record<string, unknown>[] | undefined) ?? [];
  if (!accounts.length) throw new NetworkFailure("fatal", "No Instagram account was shared. Connect again and choose your account on Meta's screen.");
  // Guessing here could put a post on the wrong account.
  if (accounts.length > 1) throw new NetworkFailure("fatal", "More than one Instagram account was shared. Connect again and choose only one.");
  const externalId = text(accounts[0].id);
  if (!externalId) throw new NetworkFailure("fatal", "Meta did not say which account this is.");
  // With "Never" chosen in the login configuration there is no end date.
  const seconds = Number(r.expires_in) || 0;
  return { externalId, name: `@${text(accounts[0].username)}`, token: { accessToken }, expiresAt: seconds ? new Date(now + seconds * 1000).toISOString() : null };
}

/** Hands Instagram the video. Nothing is public yet. */
export async function createContainer(fetcher: Fetch, account: { id: string; token: InstagramToken }, reel: { videoUrl: string; caption: string; coverMs: number; madeWithAi: boolean }): Promise<string> {
  const r = await call(
    fetcher,
    `${API}/${account.id}/media`,
    form({
      media_type: "REELS",
      video_url: reel.videoUrl,
      caption: reel.caption,
      thumb_offset: String(reel.coverMs),
      share_to_feed: "true",
      is_ai_generated: String(reel.madeWithAi),
      access_token: account.token.accessToken,
    }),
  );
  const id = text(r.id);
  if (!id) throw new NetworkFailure("retry", "Instagram did not take the video.");
  return id;
}

export type ContainerStatus = "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED";

export async function containerStatus(fetcher: Fetch, token: InstagramToken, container: string): Promise<{ status: ContainerStatus; detail: string }> {
  const r = await call(fetcher, `${API}/${container}?${query({ fields: "status_code,status", access_token: token.accessToken })}`);
  return { status: text(r.status_code) as ContainerStatus, detail: plain(r.status, "") };
}

export async function publish(fetcher: Fetch, account: { id: string; token: InstagramToken }, container: string): Promise<string> {
  const r = await call(fetcher, `${API}/${account.id}/media_publish`, form({ creation_id: container, access_token: account.token.accessToken }));
  return text(r.id);
}

export async function permalink(fetcher: Fetch, token: InstagramToken, media: string): Promise<string | null> {
  const r = await call(fetcher, `${API}/${media}?${query({ fields: "permalink", access_token: token.accessToken })}`);
  return text(r.permalink) || null;
}

/** Finds a reel that did go out although its answer got lost: same words, published after the video was handed over. */
export async function findPublished(fetcher: Fetch, account: { id: string; token: InstagramToken }, caption: string, after: number): Promise<{ id: string; url: string | null } | null> {
  const r = await call(fetcher, `${API}/${account.id}/media?${query({ fields: "id,caption,permalink,timestamp", limit: "10", access_token: account.token.accessToken })}`);
  const same = ((r.data as Record<string, unknown>[] | undefined) ?? []).find((m) => text(m.caption).trim() === caption.trim() && Date.parse(text(m.timestamp).replace(/\+0000$/, "Z")) >= after - 60_000);
  return same ? { id: text(same.id), url: text(same.permalink) || null } : null;
}

export interface Stats {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
}

export async function stats(fetcher: Fetch, token: InstagramToken, media: string): Promise<Stats> {
  const r = await call(fetcher, `${API}/${media}/insights?${query({ metric: "views,likes,comments,shares", access_token: token.accessToken })}`);
  const of = (name: string) => {
    const row = ((r.data as { name?: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } }[] | undefined) ?? []).find((m) => m.name === name);
    const value = row?.values?.[0]?.value ?? row?.total_value?.value;
    return typeof value === "number" ? value : null;
  };
  return { views: of("views"), likes: of("likes"), comments: of("comments"), shares: of("shares") };
}
