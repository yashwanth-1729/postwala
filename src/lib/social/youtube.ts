// Server-only: YouTube Data API v3 with a resumable upload. One channel, owned by the app's owner.
// https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
import { jsonOf, NetworkFailure, plain, send, type Fetch } from "./http";
import type { Connected, Stats } from "./instagram";

const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";
const TOKEN = "https://oauth2.googleapis.com/token";
export const YOUTUBE_SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
/** YouTube's category for comedy. */
const COMEDY = "23";
const UPLOAD_TIMEOUT_MS = 200_000;

export interface YouTubeToken {
  refreshToken: string;
}
export interface GoogleApp {
  id: string;
  secret: string;
}

function failure(res: Response, body: Record<string, unknown>): NetworkFailure {
  const error = body.error as { message?: string; errors?: { reason?: string }[] } | string | undefined;
  const reason = typeof error === "string" ? error : (error?.errors?.[0]?.reason ?? "");
  const message = plain(typeof error === "string" ? body.error_description : error?.message, `YouTube answered ${res.status}.`);
  if (reason === "invalid_grant" || reason === "youtubeSignupRequired" || reason === "insufficientPermissions" || res.status === 401) return new NetworkFailure("login", message, res.status);
  if (reason === "uploadLimitExceeded" || reason === "quotaExceeded") return new NetworkFailure("fatal", "YouTube's limit for today is used up. Try again tomorrow.", res.status);
  const passing = res.status >= 500 || res.status === 429 || res.status === 408 || /rateLimit|backendError/i.test(reason);
  return new NetworkFailure(passing ? "retry" : "fatal", message, res.status);
}

async function call(fetcher: Fetch, url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await send(fetcher, url, init);
  const body = await jsonOf(res);
  if (!res.ok) throw failure(res, body);
  return body;
}

const bearer = (accessToken: string) => ({ Authorization: `Bearer ${accessToken}` });
const text = (v: unknown): string => (typeof v === "string" ? v : "");

export function authorizeUrl(appId: string, redirectUri: string, state: string): string {
  const params = { client_id: appId, redirect_uri: redirectUri, response_type: "code", scope: YOUTUBE_SCOPES.join(" "), access_type: "offline", prompt: "consent select_account", state };
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(params)}`;
}

export async function connect(fetcher: Fetch, app: GoogleApp, code: string, redirectUri: string): Promise<Connected<YouTubeToken>> {
  const r = await call(fetcher, TOKEN, { method: "POST", body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, code, grant_type: "authorization_code", redirect_uri: redirectUri }) });
  const refreshToken = text(r.refresh_token);
  if (!refreshToken) throw new NetworkFailure("fatal", "Google did not give lasting access. Connect once more.");
  const granted = text(r.scope).split(" ");
  if (!YOUTUBE_SCOPES.every((s) => granted.includes(s))) throw new NetworkFailure("fatal", "Tick both YouTube boxes on Google's screen, then connect again.");
  const mine = await call(fetcher, `${API}/channels?part=snippet&mine=true`, { headers: bearer(text(r.access_token)) });
  const channel = ((mine.items as { id?: string; snippet?: { title?: string; customUrl?: string } }[] | undefined) ?? [])[0];
  if (!channel?.id) throw new NetworkFailure("fatal", "This Google account has no YouTube channel.");
  return { externalId: channel.id, name: channel.snippet?.customUrl || channel.snippet?.title || channel.id, token: { refreshToken }, expiresAt: null };
}

export async function accessToken(fetcher: Fetch, app: GoogleApp, token: YouTubeToken): Promise<string> {
  const r = await call(fetcher, TOKEN, { method: "POST", body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, refresh_token: token.refreshToken, grant_type: "refresh_token" }) });
  return text(r.access_token);
}

/** Opens an upload and returns its address. No video exists on the channel until every byte has arrived. */
export async function startUpload(fetcher: Fetch, token: string, video: { title: string; description: string; tags: string[]; madeWithAi: boolean; bytes: number }): Promise<string> {
  const res = await send(fetcher, `${UPLOAD}?uploadType=resumable&part=snippet%2Cstatus`, {
    method: "POST",
    headers: { ...bearer(token), "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(video.bytes), "X-Upload-Content-Type": "video/mp4" },
    body: JSON.stringify({
      snippet: { title: video.title, description: video.description, tags: video.tags, categoryId: COMEDY },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: video.madeWithAi },
    }),
  });
  if (!res.ok) throw failure(res, await jsonOf(res));
  const session = res.headers.get("location");
  if (!session) throw new NetworkFailure("retry", "YouTube did not open the upload.");
  return session;
}

export type UploadState = { done: true; id: string; privacy: string } | { done: false; received: number } | { done: false; gone: true };

async function stateOf(res: Response): Promise<UploadState> {
  if (res.status === 200 || res.status === 201) {
    const body = await jsonOf(res);
    return { done: true, id: text(body.id), privacy: text((body.status as { privacyStatus?: string } | undefined)?.privacyStatus) };
  }
  if (res.status === 308) {
    const last = /bytes=0-(\d+)/.exec(res.headers.get("range") ?? "")?.[1];
    return { done: false, received: last ? Number(last) + 1 : 0 };
  }
  if (res.status === 404 || res.status === 410) return { done: false, gone: true };
  throw failure(res, await jsonOf(res));
}

/** Asks YouTube how much of this upload it has. Also how a finished upload is recognised when its answer got lost. */
export async function uploadState(fetcher: Fetch, token: string, session: string, bytes: number): Promise<UploadState> {
  return stateOf(await send(fetcher, session, { method: "PUT", redirect: "manual", headers: { ...bearer(token), "Content-Range": `bytes */${bytes}` } }));
}

export async function sendBytes(fetcher: Fetch, token: string, session: string, file: Uint8Array<ArrayBuffer>, from: number): Promise<UploadState> {
  return stateOf(
    await send(fetcher, session, {
      method: "PUT",
      redirect: "manual",
      timeoutMs: UPLOAD_TIMEOUT_MS,
      headers: { ...bearer(token), "Content-Type": "video/mp4", ...(from ? { "Content-Range": `bytes ${from}-${file.length - 1}/${file.length}` } : {}) },
      body: file.subarray(from),
    }),
  );
}

export async function stats(fetcher: Fetch, token: string, ids: string[]): Promise<Map<string, Stats>> {
  const r = await call(fetcher, `${API}/videos?part=statistics&id=${ids.map(encodeURIComponent).join(",")}`, { headers: bearer(token) });
  const n = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
  return new Map(
    ((r.items as { id: string; statistics?: Record<string, unknown> }[] | undefined) ?? []).map((i) => [i.id, { views: n(i.statistics?.viewCount), likes: n(i.statistics?.likeCount), comments: n(i.statistics?.commentCount), shares: null }]),
  );
}
