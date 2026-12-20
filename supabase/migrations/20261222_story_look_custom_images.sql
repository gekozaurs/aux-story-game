-- =====================================================================
-- Aux Stories: sticker placement + photo filters, image-source toggles,
-- per-player custom images (URLs + uploads) and the story-images bucket.
--
-- Run AFTER 20261221_hearts_stickers_boards.sql. Safe to run more than once.
-- Paste into Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

-- ---------------------------------------------------------- submissions
-- Where the music sticker sits (center point, % of the story frame),
-- how big it is, and which photo filter the player swiped to.
alter table public.submissions
  add column if not exists sticker_x     real,                       -- 0..100, null = preset default
  add column if not exists sticker_y     real,                       -- 0..100, null = preset default
  add column if not exists sticker_scale real not null default 1,    -- 0.75 / 1 / 1.3
  add column if not exists filter        text not null default 'normal';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'submissions_sticker_pos_check') then
    alter table public.submissions add constraint submissions_sticker_pos_check
      check ((sticker_x is null or sticker_x between 0 and 100)
         and (sticker_y is null or sticker_y between 0 and 100)
         and sticker_scale between 0.5 and 2);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'submissions_filter_check') then
    alter table public.submissions add constraint submissions_filter_check
      check (filter in ('normal', 'clarendon', 'golden', 'vintage', 'moody', 'matte', 'noir'));
  end if;
end $$;

-- ---------------------------------------------------------------- rooms
-- Which photo sources are pooled together. Survives "Play again".
alter table public.rooms
  add column if not exists image_sources jsonb not null
    default '{"default": true, "boards": true, "custom": true}'::jsonb;

-- Flip one source on/off atomically (two players toggling at once can't
-- overwrite each other's change).
create or replace function public.set_image_source(p_code text, p_key text, p_on boolean)
returns jsonb language sql as $$
  update public.rooms
     set image_sources = image_sources || jsonb_build_object(p_key, p_on)
   where code = p_code
     and p_key in ('default', 'boards', 'custom')
  returning image_sources;
$$;
grant execute on function public.set_image_source(text, text, boolean) to anon, authenticated;

-- --------------------------------------------------------- room_images
-- Custom images: pasted URLs and device uploads, max 10 per player per room.
create table if not exists public.room_images (
  id           uuid        primary key default gen_random_uuid(),
  room_code    text        not null references public.rooms (code) on delete cascade,
  added_by     uuid        not null,
  url          text        not null,
  kind         text        not null check (kind in ('url', 'upload')),
  storage_path text,                       -- set for uploads: <ROOM>/<player>/<file>
  created_at   timestamptz not null default now(),
  constraint room_images_unique_per_player unique (room_code, added_by, url)
);
create index if not exists room_images_room_code_idx on public.room_images (room_code);

create or replace function public.room_images_limit()
returns trigger language plpgsql as $$
begin
  perform 1 from public.rooms where code = new.room_code for update;
  if (select count(*) from public.room_images
       where room_code = new.room_code and added_by = new.added_by) >= 10 then
    raise exception 'You already have 10 custom images in this room (the maximum).'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists room_images_limit on public.room_images;
create trigger room_images_limit
  before insert on public.room_images
  for each row execute function public.room_images_limit();

grant select, insert, update, delete on public.room_images to anon, authenticated;
alter table public.room_images enable row level security;
drop policy if exists "room_images open access" on public.room_images;
create policy "room_images open access" on public.room_images
  for all to anon, authenticated using (true) with check (true);

do $$
begin
  alter publication supabase_realtime add table public.room_images;
exception when duplicate_object then null;
end $$;

-- ------------------------------------------------ storage: story-images
-- Public bucket (anyone with the link can VIEW). Uploads are limited to
-- images up to 5 MB, in the folder layout the app uses.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('story-images', 'story-images', true, 5242880,
        array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "story-images read"   on storage.objects;
drop policy if exists "story-images upload" on storage.objects;
drop policy if exists "story-images delete" on storage.objects;

create policy "story-images read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'story-images');

-- Path must be <ROOMCODE>/<player uuid>/<name>.(webp|jpg|jpeg|png)
create policy "story-images upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'story-images'
    and name ~ '^[A-Z0-9]{4,8}/[0-9a-f-]{36}/[A-Za-z0-9_-]+\.(webp|jpe?g|png)$'
  );

-- No update policy: files can't be overwritten, only removed.
create policy "story-images delete" on storage.objects
  for delete to anon, authenticated
  using (bucket_id = 'story-images');
