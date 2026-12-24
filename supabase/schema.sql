-- Postwala's whole database. Paste all of it into Supabase > SQL Editor and press Run, once.
--
-- Everything here is read and written by the server with the service role. There are no client policies.

begin;

-- One connected account for each network. The tokens are sealed by the server (AES-256-GCM) before they get here.
create table public.social_accounts (
  network      text primary key check (network in ('instagram', 'youtube')),
  external_id  text not null,
  name         text not null,
  sealed       text not null,
  expires_at   timestamptz,                             -- when the stored token stops working; null = it does not
  needs_login  boolean not null default false,          -- the network refused the token: the owner has to connect again
  connected_at timestamptz not null default now(),
  refreshed_at timestamptz not null default now()
);

create table public.social_posts (
  id              uuid primary key default gen_random_uuid(),
  caption         text not null default '' check (char_length(caption) <= 2200),
  title           text not null default '' check (char_length(title) <= 100),
  tags            text[] not null default '{}',
  cover_ms        integer not null default 0 check (cover_ms >= 0),
  made_with_ai    boolean not null default true,
  file_path       text not null unique,
  file_bytes      bigint not null check (file_bytes > 0),
  duration_ms     integer not null check (duration_ms > 0),
  publish_at      timestamptz,                          -- null = a draft
  created_at      timestamptz not null default now(),
  file_removed_at timestamptz
);
create index social_posts_publish_idx on public.social_posts (publish_at) where publish_at is not null;

-- One row for each network a post goes to. This row is the only record of how far the post got.
create table public.social_targets (
  post_id      uuid not null references public.social_posts (id) on delete cascade,
  network      text not null check (network in ('instagram', 'youtube')),
  status       text not null default 'queued' check (status in ('queued', 'working', 'posted', 'failed')),
  -- Instagram: the container id. YouTube: the upload session. Saved before anything is published, so a retry carries on with
  -- the same one and can never publish a second copy.
  handle       text,
  handle_at    timestamptz,
  remote_id    text,
  url          text,
  note         text,                                    -- shown to the owner: what went wrong, or what to check
  errors       integer not null default 0,
  next_try_at  timestamptz not null default now(),
  lease_until  timestamptz,                             -- a run is working on it until then
  posted_at    timestamptz,
  views        bigint,
  likes        bigint,
  comments     bigint,
  shares       bigint,
  stats_at     timestamptz,
  primary key (post_id, network)
);
create index social_targets_open_idx on public.social_targets (next_try_at) where status in ('queued', 'working');

-- One row: where the clock finds the site. The site writes it itself when the owner opens the posting page.
create table public.social_settings (
  id       boolean primary key default true check (id),
  site_url text not null check (site_url ~ '^https?://[^/\s]+$')
);

alter table public.social_settings enable row level security;
alter table public.social_accounts enable row level security;
alter table public.social_posts enable row level security;
alter table public.social_targets enable row level security;
revoke all on table public.social_settings, public.social_accounts, public.social_posts, public.social_targets from public, anon, authenticated;
grant all on table public.social_settings, public.social_accounts, public.social_posts, public.social_targets to service_role;

-- Instagram needs a few minutes to process a video, so it is handed over 10 minutes early and published on time.
create function public.social_starts_at(p_network text, p_publish_at timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select case when p_network = 'instagram' then p_publish_at - interval '10 minutes' else p_publish_at end;
$$;

create function public.social_due()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.social_targets t join public.social_posts p on p.id = t.post_id
    where t.status in ('queued', 'working') and t.next_try_at <= now()
      and (t.lease_until is null or t.lease_until < now())
      and public.social_starts_at(t.network, p.publish_at) <= now()
  );
$$;

-- Hands out work. Two runs at the same time never get the same row: the first one to lock it holds it for six minutes,
-- which is longer than a run is allowed to take.
create function public.social_claim(p_limit integer default 4)
returns setof public.social_targets language sql security definer set search_path = '' as $$
  update public.social_targets t set lease_until = now() + interval '6 minutes'
  from (
    select t2.post_id, t2.network
    from public.social_targets t2 join public.social_posts p on p.id = t2.post_id
    where t2.status in ('queued', 'working') and t2.next_try_at <= now()
      and (t2.lease_until is null or t2.lease_until < now())
      and public.social_starts_at(t2.network, p.publish_at) <= now()
    order by p.publish_at, t2.network
    limit greatest(1, least(p_limit, 10))
    for update of t2 skip locked
  ) due
  where t.post_id = due.post_id and t.network = due.network
  returning t.*;
$$;

-- Creates or changes a post and its networks in one step. Answers 'busy' once any network has started on it, because the
-- video or the words may already be on their way out.
create function public.social_save(p jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_networks text[] := array(select jsonb_array_elements_text(p->'networks'));
begin
  perform 1 from public.social_posts where id = v_id for update;
  if found then
    perform 1 from public.social_targets where post_id = v_id for update;
    if exists (select 1 from public.social_targets where post_id = v_id
               and (status <> 'queued' or handle is not null or lease_until > now())) then
      return 'busy';
    end if;
    update public.social_posts set
      caption = p->>'caption', title = p->>'title', tags = array(select jsonb_array_elements_text(p->'tags')),
      cover_ms = (p->>'coverMs')::integer, made_with_ai = (p->>'madeWithAi')::boolean, publish_at = (p->>'publishAt')::timestamptz
    where id = v_id;
  else
    insert into public.social_posts (id, caption, title, tags, cover_ms, made_with_ai, file_path, file_bytes, duration_ms, publish_at)
    values (v_id, p->>'caption', p->>'title', array(select jsonb_array_elements_text(p->'tags')), (p->>'coverMs')::integer,
            (p->>'madeWithAi')::boolean, p->>'filePath', (p->>'fileBytes')::bigint, (p->>'durationMs')::integer, (p->>'publishAt')::timestamptz);
  end if;
  delete from public.social_targets where post_id = v_id and network <> all (v_networks);
  insert into public.social_targets (post_id, network) select v_id, unnest(v_networks) on conflict do nothing;
  update public.social_targets set next_try_at = now(), errors = 0, note = null where post_id = v_id;
  return 'saved';
end;
$$;

-- Takes a post off the schedule, back to a draft. An Instagram video that is only waiting there can still be left unpublished.
-- A YouTube upload that has started cannot be called back.
create function public.social_unschedule(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.social_posts where id = p_id for update;
  if not found then return 'missing'; end if;
  perform 1 from public.social_targets where post_id = p_id for update;
  if exists (select 1 from public.social_targets where post_id = p_id
             and (status in ('posted', 'failed') or lease_until > now() or (network = 'youtube' and handle is not null))) then
    return 'busy';
  end if;
  update public.social_targets set status = 'queued', handle = null, handle_at = null, errors = 0, note = null where post_id = p_id;
  update public.social_posts set publish_at = null where id = p_id;
  return 'saved';
end;
$$;

revoke all on function public.social_starts_at(text, timestamptz), public.social_due(), public.social_claim(integer),
  public.social_save(jsonb), public.social_unschedule(uuid) from public, anon, authenticated;
grant execute on function public.social_starts_at(text, timestamptz), public.social_due(), public.social_claim(integer),
  public.social_save(jsonb), public.social_unschedule(uuid) to service_role;

-- Wrong passwords, counted for each address (stored as a hash). Eight tries in 15 minutes, then no more until they pass.
create table public.social_logins (
  from_hash text not null,
  tried_at  timestamptz not null default now()
);
create index social_logins_idx on public.social_logins (from_hash, tried_at);
alter table public.social_logins enable row level security;
revoke all on table public.social_logins from public, anon, authenticated;
grant all on table public.social_logins to service_role;

create function public.social_login_try(p_from text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  -- One at a time for each address, so many tries at the same moment cannot slip through together.
  perform pg_advisory_xact_lock(hashtextextended(p_from, 0));
  delete from public.social_logins where tried_at < now() - interval '15 minutes';
  if (select count(*) from public.social_logins where from_hash = p_from) >= 8 then return false; end if;
  insert into public.social_logins (from_hash) values (p_from);
  return true;
end;
$$;
revoke all on function public.social_login_try(text) from public, anon, authenticated;
grant execute on function public.social_login_try(text) to service_role;

commit;

-- ---------------------------------------------------------------- the clock and the video store
--
-- Vercel's free plan runs a timed job once a day, so the minute hand lives here. Every minute the database looks for due work and
-- calls the site only when there is some, plus once a day for upkeep. The password between the two is made here and never leaves
-- the vault and that one request: nobody has to copy it anywhere.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Videos wait here until they are posted. Private: only signed links that expire can open them. 50 MB is the free plan's limit.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social', 'social', false, 52428800, array['video/mp4', 'video/quicktime'])
on conflict (id) do nothing;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'social_clock', 'Password between the database clock and /api/social/clock')
where not exists (select 1 from vault.secrets where name = 'social_clock');

create or replace function public.social_clock_ok(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'social_clock' and decrypted_secret = p_token);
$$;

create or replace function public.social_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_site text := (select site_url from public.social_settings);
begin
  if v_site is null then return; end if;
  if public.social_due() or to_char(now(), 'HH24:MI') = '22:10' then
    perform net.http_post(
      url := v_site || '/api/social/clock',
      body := jsonb_build_object('daily', to_char(now(), 'HH24:MI') = '22:10'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'social_clock')),
      timeout_milliseconds := 5000
    );
  end if;
end;
$$;

revoke all on function public.social_clock_ok(text), public.social_tick() from public, anon, authenticated;
grant execute on function public.social_clock_ok(text) to service_role;

select cron.schedule('social-clock', '* * * * *', 'select public.social_tick()');
