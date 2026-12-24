// Server-only: the posting tool's storage, its clock and the owner's actions. Never import this from a client component.
import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { canSeal, open, seal } from "./crypto";
import { host } from "./host";
import { NetworkFailure } from "./http";
import * as instagram from "./instagram";
import { step, type Patch, type PostRow, type TargetRow } from "./run";
import { MAX_BYTES, NETWORK_NAME, NETWORKS, type Network, type PostDraft, type SocialOverview, type SocialPost, type SocialTarget } from "./types";
import * as youtube from "./youtube";

const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const BUCKET = "social";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Instagram fetches the video from this link, sometimes a while after it was asked to. */
const LINK_SECONDS = 6 * 3600;
const env = (name: string) => process.env[name]?.trim() ?? "";

function db(): SupabaseClient {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const url = host.supabaseUrl();
  if (!key || !url) throw new Error("no service key");
  return createClient(url, key, { auth: NO_SESSION });
}

function ok<T>(r: { data: T; error: unknown }): NonNullable<T> {
  if (r.error) throw new Error("the database refused");
  return r.data as NonNullable<T>;
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

type Tokens = { instagram: instagram.InstagramToken; youtube: youtube.YouTubeToken };
interface AccountRow {
  network: Network;
  external_id: string;
  name: string;
  sealed: string;
  expires_at: string | null;
  needs_login: boolean;
  refreshed_at: string;
}

export function appFor(network: Network): { id: string; secret: string } | null {
  const [id, secret] = network === "instagram" ? [env("INSTAGRAM_APP_ID"), env("INSTAGRAM_APP_SECRET")] : [env("YOUTUBE_CLIENT_ID"), env("YOUTUBE_CLIENT_SECRET")];
  return id && secret && canSeal() ? { id, secret } : null;
}

const redirectUri = (network: Network) => `${host.siteUrl()}/api/social/callback/${network}`;
const purpose = (network: Network) => `token:${network}`;
/** The page the owner is sent to is only trusted back with this cookie, sealed for one account and ten minutes. */
export const STATE_COOKIE = "social-state";
const STATE_MS = 10 * 60_000;
interface State {
  userId: string;
  network: Network;
  nonce: string;
  until: number;
}

export function beginConnect(network: Network, userId: string): { url: string; cookie: string } | null {
  const app = appFor(network);
  if (!app) return null;
  const nonce = crypto.randomUUID();
  const url = (network === "instagram" ? instagram : youtube).authorizeUrl(app.id, redirectUri(network), nonce);
  const value = seal({ userId, network, nonce, until: Date.now() + STATE_MS } satisfies State, "state");
  return { url, cookie: `${STATE_COOKIE}=${value}; Path=/api/social/callback; HttpOnly; ${host.siteUrl().startsWith("https:") ? "Secure; " : ""}SameSite=Lax; Max-Age=${STATE_MS / 1000}` };
}

/** Who started this, or null when the round trip was not ours, is too old, or came back for the other network. */
export function connectStartedBy(cookie: string | undefined, network: string, nonce: string | null): string | null {
  const state = cookie ? open<State>(cookie, "state") : null;
  return state && nonce && state.nonce === nonce && state.network === network && state.until > Date.now() ? state.userId : null;
}

export async function finishConnect(network: Network, code: string): Promise<void> {
  const app = appFor(network);
  if (!app) throw new NetworkFailure("fatal", "The keys are not set.");
  const c = network === "instagram" ? await instagram.connect(fetch, app, code, redirectUri(network), Date.now()) : await youtube.connect(fetch, app, code, redirectUri(network));
  const now = new Date().toISOString();
  const row = { network, external_id: c.externalId, name: c.name, sealed: seal(c.token, purpose(network)), expires_at: c.expiresAt, needs_login: false, connected_at: now, refreshed_at: now };
  ok(await db().from("social_accounts").upsert(row).select("network"));
}

async function account<N extends Network>(sb: SupabaseClient, network: N): Promise<{ row: AccountRow; token: Tokens[N] }> {
  const { data, error } = await sb.from("social_accounts").select("*").eq("network", network).maybeSingle();
  if (error) throw new Error("the database refused");
  const row = data as AccountRow | null;
  const token = row && !row.needs_login ? open<Tokens[N]>(row.sealed, purpose(network)) : null;
  if (!row || !token) throw new NetworkFailure("login", `${NETWORK_NAME[network]} is not connected.`);
  return { row, token };
}

async function youtubeAccess(sb: SupabaseClient): Promise<string> {
  const app = appFor("youtube");
  if (!app) throw new NetworkFailure("login", "The keys are not set.");
  return youtube.accessToken(fetch, app, (await account(sb, "youtube")).token);
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

/** The database's own clock is the only caller, with a password only it knows (the social_clock database change). */
export async function clockAllowed(authorization: string | null): Promise<boolean> {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(authorization ?? "")?.[1];
  if (!token) return false;
  const { data, error } = await db().rpc("social_clock_ok", { p_token: token });
  return !error && data === true;
}

/** Works through whatever is due now. Each network on its own: YouTube failing never holds Instagram back. */
export async function runDue(): Promise<{ worked: number }> {
  const sb = db();
  const targets = ok(await sb.rpc("social_claim", { p_limit: 4 })) as TargetRow[];
  await Promise.all(targets.map((t) => runOne(sb, t)));
  return { worked: targets.length };
}

async function runOne(sb: SupabaseClient, target: TargetRow): Promise<void> {
  const store = async (patch: Patch & { lease_until?: null }) =>
    void ok(await sb.from("social_targets").update(patch).eq("post_id", target.post_id).eq("network", target.network).select("post_id"));
  try {
    const post = ok(await sb.from("social_posts").select("*").eq("id", target.post_id).single()) as PostRow;
    const { login, ...patch } = await step(target, post, {
      fetch,
      now: Date.now,
      save: store,
      videoUrl: async () => ok(await sb.storage.from(BUCKET).createSignedUrl(post.file_path, LINK_SECONDS)).signedUrl,
      videoBytes: async () => new Uint8Array(await ok(await sb.storage.from(BUCKET).download(post.file_path)).arrayBuffer()),
      instagram: async () => {
        const { row, token } = await account(sb, "instagram");
        return { id: row.external_id, token };
      },
      youtube: async () => ({ accessToken: await youtubeAccess(sb) }),
    });
    await store({ ...patch, lease_until: null });
    if (login) await sb.from("social_accounts").update({ needs_login: true }).eq("network", target.network);
    if (patch.status === "failed") await tellOwner(target.network, patch.note ?? "It did not work.");
  } catch {
    // Our own side failed, most likely the database. The lease runs out by itself and the next run asks the network where it stands.
    console.error(`[social] a ${target.network} step could not be stored`);
  }
}

async function tellOwner(network: Network, note: string): Promise<void> {
  const to = host.ownerEmail();
  if (!env("RESEND_API_KEY") || !to) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: host.mailFrom(),
      to: [to],
      subject: `A reel did not go out on ${NETWORK_NAME[network]}`,
      text: `${note}\n\nOpen the posting page: ${host.siteUrl()}${host.page}\n`,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

/** Once a day: renew Instagram's 60-day token in good time, and clear videos that went out over a week ago. */
export async function dailyUpkeep(): Promise<void> {
  const sb = db();
  await renewInstagram(sb).catch(() => console.warn("[social] could not renew the Instagram token"));
  await clearLeftovers(sb).catch(() => console.warn("[social] could not clear leftover videos"));
  const { data } = await sb.from("social_posts").select("id, file_path, social_targets(status, posted_at)").is("file_removed_at", null).not("publish_at", "is", null);
  const old = Date.now() - 7 * DAY;
  const done = ((data ?? []) as { id: string; file_path: string; social_targets: { status: string; posted_at: string | null }[] }[]).filter(
    (p) => p.social_targets.length > 0 && p.social_targets.every((t) => t.status === "posted" && Date.parse(t.posted_at ?? "") < old),
  );
  if (!done.length) return;
  const { error } = await sb.storage.from(BUCKET).remove(done.map((p) => p.file_path));
  if (!error) await sb.from("social_posts").update({ file_removed_at: new Date().toISOString() }).in("id", done.map((p) => p.id));
}

/** Videos that were uploaded but never saved with a post, once they are a day old. */
async function clearLeftovers(sb: SupabaseClient): Promise<void> {
  const files = ok(await sb.storage.from(BUCKET).list("", { limit: 1000, sortBy: { column: "created_at", order: "asc" } }));
  const old = files.filter((f) => f.created_at && Date.now() - Date.parse(f.created_at) > DAY).map((f) => f.name);
  if (!old.length) return;
  const rows = ok(await sb.from("social_posts").select("file_path").in("file_path", old)) as { file_path: string }[];
  const kept = new Set(rows.map((r) => r.file_path));
  const leftover = old.filter((name) => !kept.has(name));
  if (leftover.length) await sb.storage.from(BUCKET).remove(leftover);
}

async function renewInstagram(sb: SupabaseClient): Promise<void> {
  const { row, token } = await account(sb, "instagram");
  const left = Date.parse(row.expires_at ?? "") - Date.now();
  if (!(left < 30 * DAY) || Date.now() - Date.parse(row.refreshed_at) < DAY) return;
  const next = await instagram.refresh(fetch, token, Date.now());
  ok(await sb.from("social_accounts").update({ sealed: seal(next.token, purpose("instagram")), expires_at: next.expiresAt, refreshed_at: new Date().toISOString() }).eq("network", "instagram").select("network"));
}

// ---------------------------------------------------------------------------
// The owner's page
// ---------------------------------------------------------------------------

interface FullTarget extends TargetRow {
  url: string | null;
  note: string | null;
  posted_at: string | null;
  remote_id: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  stats_at: string | null;
}
type FullPost = PostRow & { duration_ms: number; created_at: string; file_removed_at: string | null; social_targets: FullTarget[] };

export async function overview(): Promise<SocialOverview> {
  const sb = db();
  const [accounts, rows] = await Promise.all([
    sb.from("social_accounts").select("network, name, needs_login"),
    sb.from("social_posts").select("*, social_targets(*)").order("created_at", { ascending: false }).limit(60),
  ]);
  const connected = ok(accounts) as Pick<AccountRow, "network" | "name" | "needs_login">[];
  const posts = ok(rows) as unknown as FullPost[];
  const paths = posts.filter((p) => !p.file_removed_at).map((p) => p.file_path);
  const links = paths.length ? ((await sb.storage.from(BUCKET).createSignedUrls(paths, 3600)).data ?? []) : [];
  const linkOf = new Map(links.map((l) => [l.path, l.signedUrl]));
  return {
    accounts: NETWORKS.map((network) => {
      const row = connected.find((a) => a.network === network);
      return { network, configured: appFor(network) !== null, name: row?.name ?? null, needsLogin: row?.needs_login ?? false };
    }),
    posts: posts.map(
      (p): SocialPost => ({
        id: p.id,
        caption: p.caption,
        title: p.title,
        tags: p.tags,
        coverMs: p.cover_ms,
        madeWithAi: p.made_with_ai,
        filePath: p.file_path,
        fileBytes: p.file_bytes,
        durationMs: p.duration_ms,
        publishAt: p.publish_at,
        createdAt: p.created_at,
        videoUrl: linkOf.get(p.file_path) || null,
        targets: p.social_targets
          .map((t): SocialTarget => ({ network: t.network, status: t.status, url: t.url, note: t.note, postedAt: t.posted_at, views: t.views, likes: t.likes, comments: t.comments, shares: t.shares }))
          .sort((a, b) => a.network.localeCompare(b.network)),
      }),
    ),
  };
}

/** A one-time address the browser sends the video to, straight into the private store. */
export async function uploadAddress(id: string, bytes: number, type: string): Promise<{ path: string; url: string } | null> {
  if (bytes <= 0 || bytes > MAX_BYTES) return null;
  const path = `${id}.${type === "video/quicktime" ? "mov" : "mp4"}`;
  const made = ok(await db().storage.from(BUCKET).createSignedUploadUrl(path));
  return { path: made.path, url: made.signedUrl };
}

export async function savePost(draft: PostDraft): Promise<"saved" | "busy" | "no_video"> {
  const sb = db();
  // The size decides how the upload to YouTube is cut, so it comes from the stored file and not from the browser.
  const { data: file, error } = await sb.storage.from(BUCKET).info(draft.filePath);
  if (error || !file?.size) return "no_video";
  return ok(await sb.rpc("social_save", { p: { ...draft, fileBytes: file.size } })) as "saved" | "busy";
}

export async function unschedule(id: string): Promise<string> {
  return ok(await db().rpc("social_unschedule", { p_id: id })) as string;
}

/** Only drafts. A post that went out keeps its record, and one on its way has to be taken off the schedule first. */
export async function deleteDraft(id: string): Promise<boolean> {
  const sb = db();
  const gone = ok(await sb.from("social_posts").delete().eq("id", id).is("publish_at", null).select("file_path")) as { file_path: string }[];
  if (gone.length) await sb.storage.from(BUCKET).remove(gone.map((g) => g.file_path));
  return gone.length > 0;
}

/** Another try for a failed network. The handle stays, so whatever already went out is found and not sent again. */
export async function tryAgain(id: string, network: Network): Promise<boolean> {
  const sb = db();
  const now = new Date().toISOString();
  const rows = ok(await sb.from("social_targets").update({ status: "queued", errors: 0, note: null, next_try_at: now }).eq("post_id", id).eq("network", network).eq("status", "failed").select("post_id")) as unknown[];
  // The time moves to now only if it was missed, or the "too late" rule would stop it again.
  if (rows.length) await sb.from("social_posts").update({ publish_at: now }).eq("id", id).lt("publish_at", now);
  return rows.length > 0;
}

/** Fresh numbers for the last month's posts, at most every 15 minutes for each. */
export async function refreshStats(): Promise<void> {
  const sb = db();
  const rows = ok(await sb.from("social_targets").select("post_id, network, remote_id, stats_at").eq("status", "posted").not("remote_id", "is", null).gte("posted_at", new Date(Date.now() - 30 * DAY).toISOString()).limit(60)) as (Pick<FullTarget, "post_id" | "network" | "stats_at"> & { remote_id: string })[];
  const stale = rows.filter((r) => !r.stats_at || Date.now() - Date.parse(r.stats_at) > HOUR / 4);
  const store = (r: (typeof stale)[number], s: instagram.Stats) => sb.from("social_targets").update({ ...s, stats_at: new Date().toISOString() }).eq("post_id", r.post_id).eq("network", r.network);
  const quietly = (work: Promise<unknown>) => work.catch(() => undefined);
  const onYouTube = stale.filter((r) => r.network === "youtube").slice(0, 50);
  const onInstagram = stale.filter((r) => r.network === "instagram");
  await Promise.all([
    onYouTube.length &&
      quietly(
        (async () => {
          const found = await youtube.stats(fetch, await youtubeAccess(sb), onYouTube.map((r) => r.remote_id));
          await Promise.all(onYouTube.map((r) => found.has(r.remote_id) && store(r, found.get(r.remote_id)!)));
        })(),
      ),
    onInstagram.length &&
      quietly(
        (async () => {
          const { token } = await account(sb, "instagram");
          await Promise.all(onInstagram.map((r) => quietly(instagram.stats(fetch, token, r.remote_id).then((s) => store(r, s)))));
        })(),
      ),
  ]);
}

/** Tells the database's clock where this site lives. Cheap, so it runs whenever the owner opens the page. */
export async function setClockAddress(): Promise<void> {
  await db().from("social_settings").upsert({ id: true, site_url: host.siteUrl() });
}

export async function disconnect(network: Network): Promise<void> {
  ok(await db().from("social_accounts").delete().eq("network", network).select("network"));
}
