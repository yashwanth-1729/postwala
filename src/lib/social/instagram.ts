// Server-only: Instagram API with Instagram Login (graph.instagram.com). One professional account, owned by the app's owner, so
// Standard Access is enough. https://developers.facebook.com/documentation/instagram-platform/content-publishing
import { jsonOf, NetworkFailure, plain, send, type Fetch } from "./http";

const GRAPH = "https://graph.instagram.com";
const API = `${GRAPH}/v27.0`;
export const INSTAGRAM_SCOPES = ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_insights"];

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

export function authorizeUrl(appId: string, redirectUri: string, state: string): string {
  return `https://www.instagram.com/oauth/authorize?${query({ client_id: appId, redirect_uri: redirectUri, response_type: "code", scope: INSTAGRAM_SCOPES.join(","), state })}`;
}

export interface Connected<T> {
  externalId: string;
  name: string;
  token: T;
  expiresAt: string | null;
}

const inSeconds = (seconds: unknown, now: number) => new Date(now + (Number(seconds) || 0) * 1000).toISOString();

/** Trades the one-time code for a 60-day token, and reads whose account it is. */
export async function connect(fetcher: Fetch, app: { id: string; secret: string }, code: string, redirectUri: string, now: number): Promise<Connected<InstagramToken>> {
  const first = await call(
    fetcher,
    "https://api.instagram.com/oauth/access_token",
    form({ client_id: app.id, client_secret: app.secret, grant_type: "authorization_code", redirect_uri: redirectUri, code: code.replace(/#_$/, "") }),
  );
  const short = text(first.access_token) || text(((first.data as Record<string, unknown>[] | undefined) ?? [])[0]?.access_token);
  if (!short) throw new NetworkFailure("fatal", "Instagram did not give access.");
  const long = await call(fetcher, `${GRAPH}/access_token?${query({ grant_type: "ig_exchange_token", client_secret: app.secret, access_token: short })}`);
  const accessToken = text(long.access_token);
  if (!accessToken) throw new NetworkFailure("fatal", "Instagram did not give a lasting token.");
  const answer = await call(fetcher, `${API}/me?${query({ fields: "user_id,username", access_token: accessToken })}`);
  const me = ((answer.data as Record<string, unknown>[] | undefined) ?? [])[0] ?? answer;
  const externalId = text(me.user_id);
  if (!externalId) throw new NetworkFailure("fatal", "Instagram did not say which account this is.");
  return { externalId, name: `@${text(me.username)}`, token: { accessToken }, expiresAt: inSeconds(long.expires_in, now) };
}

/** Another 60 days. Only works while the token is alive and at least a day old. */
export async function refresh(fetcher: Fetch, token: InstagramToken, now: number): Promise<{ token: InstagramToken; expiresAt: string }> {
  const r = await call(fetcher, `${GRAPH}/refresh_access_token?${query({ grant_type: "ig_refresh_token", access_token: token.accessToken })}`);
  const accessToken = text(r.access_token);
  if (!accessToken) throw new NetworkFailure("retry", "Instagram did not renew the token.");
  return { token: { accessToken }, expiresAt: inSeconds(r.expires_in, now) };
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
