# Architecture

Next.js 16 (App Router) client app + Supabase (Postgres, Realtime, Storage). No game server: state lives in Supabase, and the host's browser drives phase changes.

## Gameplay flow

`Phase` (`src/types/game.ts`): `LOBBY → SUBMISSION → VOTING → ROUND_RESULTS → GAME_OVER`

| Phase | UI | Key actions (`src/lib/actions.ts`) |
|---|---|---|
| Entry | `app/page.tsx` | `createRoom`, `joinRoom` |
| Lobby | `Lobby`, `CustomImagesPanel`, `SavedBoards` | `updateSettings`, `addBoard`, `uploadImage`, `startGame` |
| Submission | `Submission`, `SongSearchOverlay` | `submitSong`, `withdrawSong`, `toggleSkipVote`, `rerollImage` |
| Voting | `Voting`, `StoryPlayer`, `HeartRating`, `Reactions` | `rateStory`, `advanceStory` |
| Results / end | `RoundResults`, `RoundWinnerReveal`, `GameOver` | `nextRound`, `endGame` |

`app/room/[code]/page.tsx` (`RoomPage`) switches screens on `room.phase`.

## Hooks

- `useRoom`: loads room data, subscribes to Realtime, applies optimistic updates.
- `useRoomChat`: chat history + live inserts, optimistic sends.
- `useHostAutomation` (host-only timers that advance the game); `useHostFailover` (presence-based host handover); `useReactions`; `useAudioUnlock`.

## API routes (`src/app/api`)

- `GET /api/music/search`: iTunes catalog search (no key).
- `GET /api/music/resolve`: picked track → YouTube video id (memo → Supabase cache → ytmusic → yt-search → YouTube Data API search as last resort). Tiers live in `src/lib/music/`; the matching rules in `match.ts` are mirrored in `api/ytmusic.py`.
- `GET /api/ytmusic` (`api/ytmusic.py`, Python): YouTube Music search via `ytmusicapi`.
- `POST /api/images/random`: round image from Pinterest boards, custom `room_images`, or mocks.
- `GET /api/cron/keep-alive`: a few daily Supabase reads (Vercel cron, `CRON_SECRET`) to help keep the free tier from pausing.
- `GET /api/boards/preview`: Pinterest RSS preview for saved boards.

## Supabase

- Client: `src/lib/supabase.ts` (anon key, shared by browser and API route); `src/lib/supabaseAdmin.ts` (service role, server only, for the music cache).
- Tables: `rooms`, `players`, `submissions`, `ratings`, `room_boards`, `room_images`, `room_messages` (chat), `music_resolutions` + `music_flags` (server-only).
- RPCs: `room_image_count`, `set_image_source`, `toggle_skip_vote`. Storage: `story-images` bucket.
- Channels: `room-{code}`, `presence-{code}`, `reactions-{code}`, `reveal-{code}`, `chat-{code}`. Schema: `supabase/setup_all.sql` + `migrations/`, plus `supabase/standalone/` (music resolution, room chat).

## `src/lib/`

`actions` (all writes), `utils` (codes, shuffle, timing), `stats` (results), `pinterest`, `savedBoards` (localStorage), `imageUpload`, `sfx`, `volume`, `theme`/`themeScript`, `fonts`, `mock`.
