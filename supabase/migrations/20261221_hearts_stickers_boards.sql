-- =====================================================================
-- Aux Stories: hearts scoring, sticker presets, shared Pinterest boards,
-- rejoin/away status, skip votes, image de-duplication.
--
-- Safe to run more than once. Only ADDS columns, tables, triggers and a
-- function: existing data (including the old `votes` table) is left alone.
-- Paste into Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

-- ---------------------------------------------------------------- rooms
alter table public.rooms
  add column if not exists current_story_index integer     not null default 0,
  add column if not exists story_order         jsonb       not null default '[]'::jsonb,
  add column if not exists story_started_at    timestamptz,
  add column if not exists round_started_at    timestamptz,
  add column if not exists skip_votes          jsonb       not null default '[]'::jsonb,
  add column if not exists used_images         jsonb       not null default '[]'::jsonb,
  add column if not exists ended_reason        text;

-- -------------------------------------------------------------- players
-- Leaving / disconnecting marks a player inactive instead of deleting them,
-- so their scores, submissions and identity survive a rejoin.
alter table public.players
  add column if not exists active  boolean     not null default true,
  add column if not exists left_at timestamptz;

-- ---------------------------------------------------------- submissions
alter table public.submissions
  add column if not exists sticker          text        not null default 'pill',
  add column if not exists image_url        text,
  add column if not exists submitted_at     timestamptz not null default now(),
  add column if not exists round_started_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'submissions_sticker_check'
  ) then
    alter table public.submissions
      add constraint submissions_sticker_check
      check (sticker in ('vinyl', 'album', 'pill', 'none'));
  end if;
end $$;

-- -------------------------------------------------------------- ratings
-- 1..10 hearts per (story, rater). Replaces the single-vote `votes` table.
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

-- ---------------------------------------------------------- room_boards
-- Shared custom Pinterest boards (max 5 per room, enforced below).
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

create or replace function public.room_boards_limit()
returns trigger language plpgsql as $$
begin
  -- Lock the room row so two simultaneous inserts can't both squeeze past the limit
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

-- -------------------------------------------- server-side timestamps
-- Uses the database clock (not players' phones) so "Speed Demon" is fair.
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

-- --------------------------------------------------------- skip votes
-- Atomic add/remove of a player's "skip this photo" vote (no lost updates
-- when several players tap at once).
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

grant execute on function public.toggle_skip_vote(text, text, boolean) to anon, authenticated;

-- ------------------------------------------------------ access + realtime
-- Mirrors the open, anon-key access the existing tables use (prototype mode).
grant select, insert, update, delete on public.ratings, public.room_boards to anon, authenticated;

alter table public.ratings     enable row level security;
alter table public.room_boards enable row level security;

drop policy if exists "ratings open access" on public.ratings;
create policy "ratings open access" on public.ratings
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "room_boards open access" on public.room_boards;
create policy "room_boards open access" on public.room_boards
  for all to anon, authenticated using (true) with check (true);

do $$
begin
  begin
    alter publication supabase_realtime add table public.ratings;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.room_boards;
  exception when duplicate_object then null;
  end;
end $$;
