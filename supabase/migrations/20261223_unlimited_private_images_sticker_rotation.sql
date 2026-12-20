-- =====================================================================
-- Aux Stories: unlimited private custom images + freeform sticker
-- scale/rotation. Run AFTER 20261222_story_look_custom_images.sql.
-- Safe to run more than once. Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

-- ------------------------------------------- 1. no cap on custom images
drop trigger if exists room_images_limit on public.room_images;
drop function if exists public.room_images_limit();

-- How many custom images a room has in total, WITHOUT revealing them.
-- The lobby shows this number; each player only ever loads their own rows.
create or replace function public.room_image_count(p_code text)
returns integer language sql stable as $$
  select count(*)::integer from public.room_images where room_code = p_code;
$$;
grant execute on function public.room_image_count(text) to anon, authenticated;

-- ------------------------------------------- 2. sticker scale + rotation
alter table public.submissions
  add column if not exists sticker_rotation real not null default 0;  -- degrees

alter table public.submissions drop constraint if exists submissions_sticker_pos_check;
alter table public.submissions add constraint submissions_sticker_pos_check
  check ((sticker_x is null or sticker_x between 0 and 100)
     and (sticker_y is null or sticker_y between 0 and 100)
     and sticker_scale between 0.4 and 2.2
     and sticker_rotation between -360 and 360);

-- ------------------------------------------- 3. story-images: no listing
-- Public URLs keep working without a SELECT policy, but nobody can LIST
-- the bucket any more, so players can't browse each other's uploads.
-- (Side effect: the app can no longer delete files; removed images just
-- leave their file behind. See the cleanup note in the summary.)
drop policy if exists "story-images read" on storage.objects;
