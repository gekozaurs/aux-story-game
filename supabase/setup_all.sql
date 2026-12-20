-- =====================================================================
-- Aux Stories: COMPLETE database + storage setup in one script.
--
-- Combines (in final form):
--   * the base tables (rooms, players, submissions)
--   * 20261221_hearts_stickers_boards.sql
--   * 20261222_story_look_custom_images.sql
--   * 20261223_unlimited_private_images_sticker_rotation.sql
--
-- Safe to run more than once, on an empty project OR on one where some or
-- all of the migrations above already ran. It only creates or adds what is
-- missing and never deletes data (the old `votes` table is left alone).
--
-- Supabase Dashboard -> SQL Editor -> New query -> paste all -> Run.
-- =====================================================================


-- =====================================================================
-- 1. BASE TABLES (no-ops if they already exist)
-- =====================================================================
create table if not exists public.rooms (
  code          text        primary key,
  host_id       uuid        not null,
  phase         text        not null default 'LOBBY',
  settings      jsonb       not null default '{}'::jsonb,
  round         integer     not null default 0,
  image_url     text,
  phase_ends_at timestamptz,
  skips_used    integer     not null default 0,
  history       jsonb       not null default '[]'::jsonb,   -- legacy
  created_at    timestamptz not null default now()
);

create table if not exists public.players (
  id        uuid        primary key default gen_random_uuid(),
  room_code text        not null references public.rooms (code) on delete cascade,
  name      text        not null,
  color     text        not null default '#ffffff',
  score     integer     not null default 0,                 -- legacy
  joined_at timestamptz not null default now()
);
create index if not exists players_room_code_idx on public.players (room_code);

create table if not exists public.submissions (
  id           uuid        primary key default gen_random_uuid(),
  room_code    text        not null references public.rooms (code) on delete cascade,
  round        integer     not null,
  player_id    uuid        not null,
  video_id     text        not null,
  title        text        not null,
  artist       text        not null default '',
  thumbnail    text        not null default '',
  duration_sec integer     not null default 0,
  start_sec    integer     not null default 0,
  created_at   timestamptz not null default now(),
  constraint submissions_one_per_round unique (room_code, round, player_id)
);
create index if not exists submissions_room_code_idx on public.submissions (room_code);


-- =====================================================================
-- 2. NEW COLUMNS
-- =====================================================================

-- rooms: story-by-story playback, skip votes, image de-dup, sources
alter table public.rooms
  add column if not exists current_story_index integer     not null default 0,
  add column if not exists story_order         jsonb       not null default '[]'::jsonb,
  add column if not exists story_started_at    timestamptz,
  add column if not exists round_started_at    timestamptz,
  add column if not exists skip_votes          jsonb       not null default '[]'::jsonb,
  add column if not exists used_images         jsonb       not null default '[]'::jsonb,
  add column if not exists ended_reason        text,
  add column if not exists image_sources       jsonb       not null
    default '{"default": true, "boards": true, "custom": true}'::jsonb;

-- players: leaving marks a player inactive instead of deleting them (rejoin)
alter table public.players
  add column if not exists active  boolean     not null default true,
  add column if not exists left_at timestamptz;

-- submissions: sticker preset, placement (x/y in % of frame, scale,
-- rotation in degrees), photo filter, and database-stamped times
alter table public.submissions
  add column if not exists sticker          text        not null default 'pill',
  add column if not exists image_url        text,
  add column if not exists submitted_at     timestamptz not null default now(),
  add column if not exists round_started_at timestamptz,
  add column if not exists sticker_x        real,                       -- 0..100, null = preset default
  add column if not exists sticker_y        real,                       -- 0..100, null = preset default
  add column if not exists sticker_scale    real        not null default 1,
  add column if not exists sticker_rotation real        not null default 0,
  add column if not exists filter           text        not null default 'normal';

-- Constraints (dropped and recreated so the final rules always apply)
alter table public.submissions drop constraint if exists submissions_sticker_check;
alter table public.submissions add constraint submissions_sticker_check
  check (sticker in ('vinyl', 'album', 'pill', 'none'));

alter table public.submissions drop constraint if exists submissions_sticker_pos_check;
alter table public.submissions add constraint submissions_sticker_pos_check
  check ((sticker_x is null or sticker_x between 0 and 100)
     and (sticker_y is null or sticker_y between 0 and 100)
     and sticker_scale between 0.4 and 2.2
     and sticker_rotation between -360 and 360);

alter table public.submissions drop constraint if exists submissions_filter_check;
alter table public.submissions add constraint submissions_filter_check
  check (filter in ('normal', 'clarendon', 'golden', 'vintage', 'moody', 'matte', 'noir'));


-- =====================================================================
-- 3. NEW TABLES
-- =====================================================================

-- ratings: 1..10 hearts per (story, rater); replaces the old `votes`
create table if not exists public.ratings (
  id            uuid        primary key default gen_random_uuid(),
  room_code     text        not null references public.rooms (code) on delete cascade,
  round         integer     not null,
  submission_id uuid        not null,
  author_id     uuid        not null,
  rater_id      uuid        not null,
  hearts        smallint    not null check (hearts between 1 and 10),
  created_at    timestamptz not null default now(),
  constraint ratings_one_per_rater unique (submission_id, rater_id),
  constraint ratings_no_self_rating check (author_id <> rater_id)
);
create index if not exists ratings_room_code_idx on public.ratings (room_code);

-- room_boards: shared custom Pinterest boards (max 5 per room, see trigger)
create table if not exists public.room_boards (
  id         uuid        primary key default gen_random_uuid(),
  room_code  text        not null references public.rooms (code) on delete cascade,
  url        text        not null,  -- what the player pasted (normalized)
  rss_url    text        not null,  -- https://www.pinterest.com/<user>/<board>.rss
  label      text        not null,  -- <user>/<board>
  added_by   uuid        not null,
  enabled    boolean     not null default true,
  created_at timestamptz not null default now(),
  constraint room_boards_unique_board unique (room_code, rss_url)
);
create index if not exists room_boards_room_code_idx on public.room_boards (room_code);

-- room_images: each player's custom images (pasted URLs + uploads).
-- Unlimited; the app only ever loads the current player's own rows.
create table if not exists public.room_images (
  id           uuid        primary key default gen_random_uuid(),
  room_code    text        not null references public.rooms (code) on delete cascade,
  added_by     uuid        not null,
  url          text        not null,
  kind         text        not null check (kind in ('url', 'upload')),
  storage_path text,                       -- uploads: <ROOM>/<player>/<file>
  created_at   timestamptz not null default now(),
  constraint room_images_unique_per_player unique (room_code, added_by, url)
);
create index if not exists room_images_room_code_idx on public.room_images (room_code);


-- =====================================================================
-- 4. TRIGGERS
-- =====================================================================

-- Max 5 boards per room (row lock stops two inserts racing past the limit)
create or replace function public.room_boards_limit()
returns trigger language plpgsql as $$
begin
  perform 1 from public.rooms where code = new.room_code for update;
  if (select count(*) from public.room_boards where room_code = new.room_code) >= 5 then
    raise exception 'This room already has 5 boards (the maximum).'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists room_boards_limit on public.room_boards;
create trigger room_boards_limit
  before insert on public.room_boards
  for each row execute function public.room_boards_limit();

-- No cap on custom images (removes the old 10-per-player limit if present)
drop trigger if exists room_images_limit on public.room_images;
drop function if exists public.room_images_limit();

-- Times come from the database clock, not players' phones (fair Speed Demon)
create or replace function public.rooms_stamp_times()
returns trigger language plpgsql as $$
begin
  if new.phase = 'SUBMISSION' and (
       old.phase is distinct from new.phase
    or old.round is distinct from new.round
    or old.image_url is distinct from new.image_url   -- photo skipped: clock restarts
  ) then
    new.round_started_at := now();
  end if;

  if new.phase = 'VOTING' and (
       old.phase is distinct from new.phase
    or old.current_story_index is distinct from new.current_story_index
  ) then
    new.story_started_at := now();
  end if;
  return new;
end $$;

drop trigger if exists rooms_stamp_times on public.rooms;
create trigger rooms_stamp_times
  before update on public.rooms
  for each row execute function public.rooms_stamp_times();

create or replace function public.submissions_stamp()
returns trigger language plpgsql as $$
begin
  new.submitted_at := now();
  select r.round_started_at, r.image_url
    into new.round_started_at, new.image_url
    from public.rooms r
   where r.code = new.room_code;
  return new;
end $$;

drop trigger if exists submissions_stamp on public.submissions;
create trigger submissions_stamp
  before insert or update on public.submissions
  for each row execute function public.submissions_stamp();


-- =====================================================================
-- 5. FUNCTIONS THE APP CALLS (atomic updates)
-- =====================================================================

-- Add/remove one player's "skip this photo" vote without lost updates
create or replace function public.toggle_skip_vote(p_code text, p_player text, p_on boolean)
returns jsonb language sql as $$
  update public.rooms
     set skip_votes = case
           when p_on and not (skip_votes ? p_player) then skip_votes || to_jsonb(p_player)
           when not p_on then skip_votes - p_player
           else skip_votes
         end
   where code = p_code
     and phase = 'SUBMISSION'
  returning skip_votes;
$$;

-- Flip one photo source on/off without overwriting someone else's toggle
create or replace function public.set_image_source(p_code text, p_key text, p_on boolean)
returns jsonb language sql as $$
  update public.rooms
     set image_sources = image_sources || jsonb_build_object(p_key, p_on)
   where code = p_code
     and p_key in ('default', 'boards', 'custom')
  returning image_sources;
$$;

-- Total custom images in a room, WITHOUT revealing them (lobby counter)
create or replace function public.room_image_count(p_code text)
returns integer language sql stable as $$
  select count(*)::integer from public.room_images where room_code = p_code;
$$;

grant execute on function public.toggle_skip_vote(text, text, boolean) to anon, authenticated;
grant execute on function public.set_image_source(text, text, boolean) to anon, authenticated;
grant execute on function public.room_image_count(text)                to anon, authenticated;


-- =====================================================================
-- 6. ACCESS (open anon-key access, prototype mode) + REALTIME
-- =====================================================================
do $$
declare
  t text;
begin
  foreach t in array array['rooms', 'players', 'submissions', 'ratings', 'room_boards', 'room_images']
  loop
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || ' open access', t);
    execute format(
      'create policy %I on public.%I for all to anon, authenticated using (true) with check (true)',
      t || ' open access', t);
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;   -- already in realtime
    end;
  end loop;
end $$;


-- =====================================================================
-- 7. STORAGE: public `story-images` bucket
-- =====================================================================
-- Anyone with an image's link can VIEW it, but nobody can LIST the bucket
-- (no select policy), so players can't browse each other's uploads.
-- Uploads: images up to 5 MB, only in the folder layout the app uses.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('story-images', 'story-images', true, 5242880,
        array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "story-images read"   on storage.objects;  -- no listing
drop policy if exists "story-images upload" on storage.objects;
drop policy if exists "story-images delete" on storage.objects;

-- Path must be <ROOMCODE>/<player uuid>/<name>.(webp|jpg|jpeg|png)
create policy "story-images upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'story-images'
    and name ~ '^[A-Z0-9]{4,8}/[0-9a-f-]{36}/[A-Za-z0-9_-]+\.(webp|jpe?g|png)$'
  );

-- No update policy: files can't be overwritten.
create policy "story-images delete" on storage.objects
  for delete to anon, authenticated
  using (bucket_id = 'story-images');


-- =====================================================================
-- Done. Quick check (optional): should list all six tables.
-- =====================================================================
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name in ('rooms', 'players', 'submissions', 'ratings', 'room_boards', 'room_images')
 order by table_name;
