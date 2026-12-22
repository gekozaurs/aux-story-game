-- =====================================================================
-- Aux Stories · Music resolution pipeline (Phase 1)
--
-- Standalone snippet: run once in Supabase Dashboard → SQL Editor.
-- Safe to re-run (idempotent). Not part of setup_all.sql or migrations/.
--
--   1. public.music_resolutions  server-only cache of song → YouTube video
--   2. public.music_flags        server-only flags (yt_quota_exhausted)
--   3. public.submissions        + source, preview_url, alt_video_ids, itunes_id
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. music_resolutions (written/read only by the service role)
-- ---------------------------------------------------------------------
create table if not exists public.music_resolutions (
  cache_key     text        primary key,           -- normalized "artist::title"
  artist        text        not null,
  title         text        not null,
  duration_sec  integer,
  itunes_id     bigint,
  video_id      text        not null,
  alt_video_ids text[]      not null default '{}',
  resolver      text        not null,               -- which tier found it
  resolved_at   timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '30 days'),
  constraint music_resolutions_resolver_check
    check (resolver in ('ytmusic', 'youtube_api', 'yt_search')),
  constraint music_resolutions_ttl_max
    check (expires_at <= resolved_at + interval '30 days')
);

create index if not exists music_resolutions_itunes_id_idx
  on public.music_resolutions (itunes_id) where itunes_id is not null;
create index if not exists music_resolutions_expires_at_idx
  on public.music_resolutions (expires_at);

alter table public.music_resolutions enable row level security;
-- No policies on purpose: anon/authenticated get nothing, service_role bypasses RLS.
revoke all on table public.music_resolutions from anon, authenticated;
grant select, insert, update, delete on table public.music_resolutions to service_role;


-- ---------------------------------------------------------------------
-- 2. music_flags (server-only). yt_quota_exhausted is set with
--    active_until = next midnight America/Los_Angeles (YouTube quota reset).
-- ---------------------------------------------------------------------
create table if not exists public.music_flags (
  flag         text        primary key,
  active_until timestamptz not null,
  detail       jsonb       not null default '{}'::jsonb,
  updated_at   timestamptz not null default now()
);

alter table public.music_flags enable row level security;
revoke all on table public.music_flags from anon, authenticated;
grant select, insert, update, delete on table public.music_flags to service_role;


-- ---------------------------------------------------------------------
-- 3. submissions: where the audio comes from
--    source = 'youtube'  → video_id plays (alt_video_ids are backups)
--    source = 'preview'  → preview_url (iTunes 30s clip) plays; video_id = ''
-- ---------------------------------------------------------------------
alter table public.submissions
  add column if not exists source        text   not null default 'youtube',
  add column if not exists preview_url   text,
  add column if not exists alt_video_ids text[] not null default '{}',
  add column if not exists itunes_id     bigint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'submissions_source_check') then
    alter table public.submissions
      add constraint submissions_source_check check (source in ('youtube', 'preview'));
  end if;

  -- A preview submission needs a URL, and only Apple's preview CDN is allowed
  -- (clients write submissions directly, so don't let them point players anywhere).
  if not exists (select 1 from pg_constraint where conname = 'submissions_preview_url_check') then
    alter table public.submissions
      add constraint submissions_preview_url_check check (
        (source <> 'preview' or preview_url is not null)
        and (preview_url is null
             or preview_url ~ '^https://[a-z0-9.-]+\.(apple|mzstatic)\.com/')
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'submissions_alt_video_ids_len') then
    alter table public.submissions
      add constraint submissions_alt_video_ids_len check (cardinality(alt_video_ids) <= 10);
  end if;
end $$;

-- Let PostgREST see the new tables/columns right away
notify pgrst, 'reload schema';
