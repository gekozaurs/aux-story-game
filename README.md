# Aux Stories

**A multiplayer music party game.** Everyone gets the same photo, picks the song that fits it best, styles it like an Instagram Story, and the room rates each story out of ten hearts. Best taste wins.

> **Status: beta (v0.4.0).** The game plays end to end and is ready for friend testing. Expect rough edges. See [Known limitations](#known-limitations).

---

## How to play

1. **One photo.** The host starts a round and everyone gets the same photo (from the default vibe feed, a Pinterest board, or the room's custom images).
2. **Pick your song & style it.** Search any song, choose the best 15 or 30 second cut, then drag, resize and rotate the music sticker and pick a photo filter.
3. **Focus rating (synced).** Everyone watches the same story at the same time and rates it 1–10 hearts. Scores stay secret.
4. **Crown the winner.** The winning story auto-plays at the end of each round, with an optional hearts leaderboard. After the last round: podium, superlatives and a best-of-each-round carousel.

2–8 players. Works on phones and desktops; ideal on a Discord or voice call.

## Features

**Game**
- Real-time rooms with 5-character codes, invite links and QR codes; rejoin with the same code after a disconnect
- Automatic host failover if the host leaves or drops offline
- Room settings: rounds (2–5), submission timer (60s / 90s / unlimited), photo skips (decided by a 2/3 vote), snippet length (15s / 30s), anonymous mode
- Photo sources: default vibe feeds, shared Pinterest boards, custom image links and uploads (private to each player). Pinterest photos are shown at 1200px, and saved stories use the original
- **Saved Pinterest boards:** save a board once and load it into any future room in one tap (stored in your browser, per display name)
- **Song search via the iTunes catalog** (no API key, no quota), with a waveform scrubber to pick the snippet
- **Hybrid music resolution:** a picked song is matched to a full-length YouTube video using YouTube Music, then `yt-search`, then the YouTube Data API as a last resort. Results are cached in Supabase for up to 30 days. If nothing matches, the player is asked to pick another song.
- **Instant playback:** the iTunes preview plays while the full song is still being found, then hands over to YouTube without a gap
- **Room chat:** a persistent text chat per room, with unread badges. It's available in every phase and kept for the life of the room
- Story editor: Vinyl / Album / Pill / no sticker presets, free drag + pinch / rotate, snap guides, 7 photo filters
- **Synchronized focus rating:** one story at a time, same order for everyone, live emoji reactions
- **Save Story:** download the story on screen as a 1080×1920 MP4 (with the song's preview, a spinning vinyl and a moving progress bar) or a 2x PNG. If a video can't be made, you get the PNG
- **Round complete:** winning story showcase (ties handled), host toggle for the hearts leaderboard, 6-second auto-advance with a host-only skip
- Host can privately peek at the round winner and reveal it to everyone (without showing heart counts)
- Game over: podium, full standings, superlatives (Hardest Critic, Biggest Glazer, Aux Royalty, …), every story with every rating

**Look & feel**
- Two-ink screenprint design system: hot pink + oxblood, halftone dots, Anton display type, hard offset shadows, light and dark themes
- Title screen: live WebGL halftone scene with a giant scratchable record and a BPM-synced starburst, How to Play dialog
- Custom vinyl cursor (mouse/trackpad only), magnetic buttons, 3D tilting story card, phase-transition wipes, lobby sticker flood
- Story controls (volume, reactions) sit in a side rail beside the card on wide screens and stack under it on phones. The volume control is a draggable sticker slider; phones get a sound on/off toggle instead
- Scales up on 1920px and wider monitors, with wider columns on 21:9

## What's new in v0.4.0

- **Performance:** the title, voting and results screens run much smoother (title screen: 68–70 to 165 fps on a 165 Hz desktop; voting on a CPU slowed six times: about 51 to about 123 fps)
- **Loading:** rooms load during the title wipe, joining is faster, and the next round's photo is picked during the results countdown
- **Images:** Pinterest photos are shown at 1200px, while "Save story" keeps the original
- **UI & fixes:** cleaner Start game bar, Create room glows only on hover or focus, and rooms are capped at 8 players everywhere

Full notes, including Save Story and lighter database sync, are in the [changelog](CHANGELOG.md).

## Tech stack

- [Next.js 16](https://nextjs.org) (App Router, Turbopack) + React 19 + TypeScript
- [Supabase](https://supabase.com): Postgres, Realtime (room state, presence, broadcast reactions), Storage (uploads)
- Tailwind CSS 4, Framer Motion, WebGL (title scene), YouTube IFrame API + HTML audio (playback), Sonner (toasts)
- Story export, in the browser: [`modern-screenshot`](https://www.npmjs.com/package/modern-screenshot) (PNG) and [`mediabunny`](https://www.npmjs.com/package/mediabunny) (MP4 over WebCodecs)
- Music: iTunes Search API (catalog + previews), a Python Vercel function using [`ytmusicapi`](https://github.com/sigma67/ytmusicapi) (`api/ytmusic.py`), [`yt-search`](https://www.npmjs.com/package/yt-search), and the YouTube Data API

## Getting started

### 1. Install

```bash
npm install
```

Run it on every fresh clone, and again after pulling: story export needs the `modern-screenshot` and `mediabunny` packages.

### 2. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, paste and run [`supabase/setup_all.sql`](supabase/setup_all.sql). It creates every table, policy and storage bucket, and is safe to run more than once. (The individual files in `supabase/migrations/` are the same changes, step by step.)
3. Then run the two standalone snippets in `supabase/standalone/`. Both are safe to re-run:
   - [`music_resolution_phase1.sql`](supabase/standalone/music_resolution_phase1.sql): the server-only `music_resolutions` cache and `music_flags` tables, and the new `submissions` columns (`source`, `preview_url`, `alt_video_ids`, `itunes_id`). **Required:** song picks fail to save without these columns.
   - [`room_chat.sql`](supabase/standalone/room_chat.sql): the `room_messages` table and its policies. Without it, the chat stays empty.

### 3. Environment variables

Create `.env.local` in the project root:

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase anon (public) key |
| `SUPABASE_SERVICE_ROLE_KEY` | recommended | Server-only. Lets `/api/music/resolve` read and write the song cache and the quota flag. Without it, every pick is resolved from scratch |
| `YOUTUBE_API_KEY` | optional | YouTube Data API, the paid last resort for matching a song (101 quota units a match). The free tiers handle most picks without it |
| `YTMUSIC_ENDPOINT` | optional | URL of the `ytmusic` Python function. On Vercel it defaults to the deployment's own `/api/ytmusic`; set it to use that tier locally |
| `YTMUSIC_SHARED_SECRET` | optional | When set, the `ytmusic` function only answers requests that send it |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | optional | Lets the resolver call `/api/ytmusic` on preview deployments that have Deployment Protection on |
| `MUSIC_YTMUSIC_ENABLED`, `MUSIC_YTSEARCH_ENABLED` | optional | Set to `false` to switch off a resolver tier |
| `MUSIC_YOUTUBE_SEARCH_ENABLED` | optional | Set to `false` to never spend YouTube Data API search quota. The key is still used to check that videos can be embedded (1 unit) |
| `MUSIC_CACHE_TTL_DAYS` | optional | How long a resolved song stays cached (1–30, default 30) |
| `CRON_SECRET` | recommended on Vercel | Any long random string. Lets the daily keep-alive cron (`vercel.json`) make a few reads, so Supabase is less likely to pause a free project after a quiet week. Without it the cron is refused |
| `ITUNES_COUNTRY` | optional | iTunes storefront for search and previews (default `US`) |
| `PINTEREST_RSS_URLS` | optional | Comma-separated board RSS feeds for the default photo pool |
| `PINTEREST_ACCESS_TOKEN`, `PINTEREST_BOARD_ID` | optional | Pinterest API photo source |
| `UNSPLASH_ACCESS_KEY`, `PEXELS_API_KEY` | optional | Extra stock-photo sources |

With no photo keys, the game falls back to built-in placeholder photos.

### 4. Run

```bash
npm run dev     # http://localhost:3000
npm run build   # production build
npm run lint
```

To test multiplayer locally, open the room in a second browser or a private window.

Saving MP4s needs HTTPS or `localhost`, because browsers only allow video encoding there. A phone opening `next dev` over a plain `http://` LAN address gets a PNG instead; use a deployed preview URL to test video on phones.

## Deploying (Vercel)

1. Import the repo at [vercel.com/new](https://vercel.com/new); the default Next.js settings work as-is.
2. Add the environment variables above.
3. Deploy. Vercel also builds `api/ytmusic.py` as a Python function, using the dependencies in `requirements.txt`. Every push to `main` redeploys; other branches get preview URLs.

## Project structure

```
src/
  app/
    page.tsx                 Title screen (create / join room)
    room/[code]/page.tsx     The game: routes each phase to its screen
    api/music/search         Song search (iTunes catalog)
    api/music/resolve        Picked song → YouTube video id or iTunes preview (cached, hedged race)
    api/images/random        Photo pool (vibes, Pinterest, custom, stock)
    api/images/proxy         Same-origin copy of photos, art and previews for story export (allowlisted hosts)
    api/boards/preview       Pinterest board preview for saved boards
  components/
    Lobby, Submission, Voting, RoundResults, GameOver   One per game phase
    StoryCard, StoryPlayer, MusicSticker, Scrubber      The story itself
    YouTubeSnippet, PreviewSnippet                     Playback: full song (YouTube) / 30s preview (HTML audio)
    SaveStoryButton                                    Save the story as MP4 or PNG
    RoomChat, VolumeControl, Reactions                 Room chat, sticker volume slider, emoji reactions
    game/                    Shared game UI (cursor, backdrop, countdown, reveal …)
    title/                   Title scene and How to Play
  hooks/                     useRoom (realtime state), useHostAutomation, useHostFailover, useReactions, useRoomChat
  lib/                       actions (all database writes), stats, savedBoards, pinterest …
  lib/exportStory.ts         Story export: PNG, with exportScene.ts and exportVideo.ts for MP4
  lib/scrub.ts               Pointer-driven motion (cursor, tilt, shine) through paused Web Animations
  lib/music/                 itunes, ytmusic, ytSearch, youtube (resolver tiers), match, cache, timing
  lib/supabaseAdmin.ts       Service-role client (server only)
  types/game.ts              Shared types and defaults
api/ytmusic.py               Python Vercel function: YouTube Music search
supabase/                    setup_all.sql + migrations
supabase/standalone/         Snippets run separately: music resolution, room chat
docs/                        architecture, decisions, backlog
```

**How a song gets played:** search hits the iTunes catalog. When a player picks a track, `/api/music/resolve` checks an in-memory memo, then the Supabase cache, then tries YouTube: YouTube Music first (songs, then videos), and `yt-search` if that misses or takes over 1.5s. The YouTube Data API is searched only after both have come up empty (skipped once the day's quota is used up). A match must credit the artist, fit the song's length and be the same version, so a cover, remix or live take never stands in for the original. After 7s it gives up and the player is asked to pick another song. The iTunes 30-second preview plays while the match is loading, and is locked in only if the round timer runs out first. Every response carries `X-Resolver` and `Server-Timing` headers that show which tier answered and how long each took. A room start also sends a warm-up request so the first pick doesn't wait on a cold Python function.

**How sync works:** all game state lives in the `rooms` row and is pushed to every client over Supabase Realtime. Only the host's browser moves the game forward (`useHostAutomation`), and every write is a guarded compare-and-set, so two clients can't double-advance a phase.

## Known limitations

Where the beta stops and what to fix before scaling past friend groups.

### Vercel & Hosting

- **Shared outbound IP:** the image, board and music routes call Pinterest, Unsplash/Pexels, iTunes, YouTube Music and YouTube from Vercel's shared egress IPs, so upstream throttling can hit every room at once. Only song resolutions are cached; images, boards and searches are not.
- **Unofficial YouTube sources:** `ytmusicapi` and `yt-search` scrape YouTube without an API key. They can break or be rate-limited whenever YouTube changes. The pipeline then falls back to the Data API; if that finds nothing either, the player has to pick another song.
- **YouTube quota:** the Data API allows 10,000 units/day, and a match costs 101, so it can only cover about 100 songs a day. It's used only when the free tiers miss, and a flag stops further calls until the quota resets.
- **Previews are 30 seconds:** if the round timer runs out before a song is matched, it's locked in as its iTunes preview and plays only that clip.
- **Serverless cold starts and timeouts:** the first request after idle is slower, and slow upstream feeds can hit the function time limit.
- **Stateless hosting:** no server holds game state; every room depends on Supabase Realtime for sync.
- **Hobby-tier limits:** function invocations, bandwidth and build minutes are capped, and the free tier is not meant for commercial traffic.
- **Local testing quirks:** phones testing against `next dev` on a LAN IP need that origin allowed in the dev config. YouTube embeds and autoplay behave differently on `localhost` than on the deployed HTTPS domain.

### Supabase & Realtime

- **Free-tier pausing:** inactive projects are paused and must be resumed manually from the dashboard.
- **Realtime caps:** concurrent connections and messages per second are limited per plan. Each player holds a channel for room state and presence, plus one each for reactions, reveal broadcasts and chat. Emoji are sent in batches every 2 seconds, and chat allows 3 quick messages, then one every 2 seconds. Both limits run in the browser, so they stop spam from players, not from someone calling the API directly.
- **Two setup steps outside `setup_all.sql`:** the music and chat tables live in `supabase/standalone/` and must be run separately.
- **Storage growth:** players can upload private photos to the `story-images` bucket. Files are removed when a player deletes one in the app, but nothing cleans up images or rows from finished or abandoned rooms, so storage and egress keep growing.
- **Open database policies:** all writes are client-side calls in `src/lib/actions.ts` using the anon key. RLS is enabled, but the policies allow everything (`using (true) with check (true)`). Anyone with the public key can read or change any room. Chat is tighter: messages can only be inserted as a player in that room, and can't be edited or deleted. The music cache tables are server-only.
- **No accounts:** players are identified by a per-browser player id and a display name. There's no login, so there's no protection against impersonation and no history across devices.

### Architecture & Scaling

- **The host's browser runs the game:** phase changes, timers and story advances run in the host's browser (`useHostAutomation.ts`), and `useHostFailover.ts` hands the role over when the host leaves. Browsers throttle timers in background tabs, so a host who switches apps or locks their phone can delay the room until failover kicks in.
- **Saved boards stay on one device:** `savedBoards.ts` stores them in `localStorage`, shared by every player name on that browser. They don't sync between devices and disappear if site data is cleared.
- **No rate limiting:** there's no `proxy.ts` / `middleware.ts` (Next 16 renamed middleware to proxy), so the API routes and Supabase writes have no per-client limits or abuse protection.
- **External dependencies are fragile:** Pinterest boards are read from their public RSS feeds and page markup, which can change or be blocked. YouTube videos can be removed, region-locked or have embedding disabled by the uploader.

### Media, Mobile & Audio

- **Audio unlock:** iOS Safari and Android Chrome only allow sound after a user gesture.
  - In rooms, the first tap starts waiting stories, and a "Tap for sound" button covers the cases where the browser still blocks playback.
  - On the title screen, a scratch made as the very first touch on Android is silent.
  - Low Power Mode on iPhone can still refuse playback.
- **Mobile viewport:** layout relies on `100dvh`/`svh` and `env(safe-area-inset-*)`. Floating browser bars (iOS Safari) and in-app browsers (Discord, Instagram) are the most likely places for clipping or overlap.
- **Heavy visual effects:** the WebGL halftone scene, animated halftone backdrop, sticker flood and phase wipes always run (there's deliberately no reduced-motion fallback), which can drain battery or drop frames on low-end phones.
- **Sync isn't frame-accurate:** everyone sees the same story at the same time (story order and index are shared), but each device loads its own player. Audio can drift by a second or two between players.

### Story export

- **Fixed 30-second audio:** videos of YouTube songs use Apple's preview, which may be a different part than the one heard in the game. Songs with no stored preview, including YouTube songs locked in before export was added, save as PNG.
- **Browser support:** MP4 needs a browser that can encode H.264 and AAC. Firefox and Safari before 26 save a PNG instead. Safari also leaves soft shadows out of exports.
- **Custom image links:** a photo whose host blocks cross-origin reads and isn't on the proxy's allowlist can't be saved, as MP4 or PNG.

### Codebase & Testing

- **Large files:** `globals.css` (~2.1k lines), `Lobby.tsx`, `StoryCard.tsx`, `actions.ts`, `Submission.tsx`, `VinylHalftoneScene.tsx` and `api/music/resolve/route.ts` (~480 lines) are big candidates for splitting.
- **No automated tests or CI:** there are no unit, integration or end-to-end tests and no GitHub Actions workflow. Checks are `tsc`, ESLint and `next build` run by hand. Multiplayer flows (auto-lock timing, failover, vote counting) have only been tested manually.
- **Not yet tested at scale:** large rooms, many simultaneous rooms and long sessions on older phones.

## Branches

- `main`: the deployed beta
- `feature/*`: work in progress (each gets a Vercel preview URL)
