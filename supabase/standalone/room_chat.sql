-- =====================================================================
-- Aux Stories · Persistent room chat
--
-- Standalone snippet: run once in Supabase Dashboard → SQL Editor.
-- Safe to re-run (idempotent). Not part of setup_all.sql or migrations/.
--
--   public.room_messages   plain-text chat, one row per message, kept for
--                          the life of the room (deleted with it)
--
-- Access model matches the rest of the game (anon key, no auth), but tighter:
--   read    anyone with the anon key (the client always filters by room)
--   insert  only as a player who is in that room, with that player's name
--   update / delete: nobody (no policies)
-- =====================================================================

create table if not exists public.room_messages (
  id          uuid        primary key default gen_random_uuid(),
  room_id     text        not null references public.rooms (code) on delete cascade,
  -- set null (not cascade): a kicked player's messages stay in the history
  player_id   uuid        references public.players (id) on delete set null,
  player_name text        not null,
  body        text        not null,
  created_at  timestamptz not null default now(),
  constraint room_messages_body_len
    check (char_length(btrim(body)) between 1 and 500),
  constraint room_messages_name_len
    check (char_length(player_name) between 1 and 32)
);

-- Initial fetch: newest N messages of one room
create index if not exists room_messages_room_created_idx
  on public.room_messages (room_id, created_at desc);

alter table public.room_messages enable row level security;

revoke all on table public.room_messages from anon, authenticated;
grant select, insert on table public.room_messages to anon, authenticated;
grant all on table public.room_messages to service_role;

drop policy if exists "room_messages read" on public.room_messages;
create policy "room_messages read" on public.room_messages
  for select to anon, authenticated
  using (true);

-- A message must come from a player of that room, under that player's name
drop policy if exists "room_messages insert as room player" on public.room_messages;
create policy "room_messages insert as room player" on public.room_messages
  for insert to anon, authenticated
  with check (
    exists (
      select 1
      from public.players p
      where p.id = room_messages.player_id
        and p.room_code = room_messages.room_id
        and p.name = room_messages.player_name
    )
  );

-- Realtime: new messages are pushed to everyone in the room
do $$
begin
  alter publication supabase_realtime add table public.room_messages;
exception when duplicate_object then null;   -- already in realtime
end $$;

-- Let PostgREST see the new table right away
notify pgrst, 'reload schema';
