# Aux Stories

**A multiplayer music party game.** Everyone gets the same photo, picks the song that fits it best, styles it like an Instagram Story, and the room rates each story out of ten hearts. Best taste wins.

> **Status: beta.** The game plays end to end and is ready for friend testing. Expect rough edges. See [Known limitations](#known-limitations).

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
- Photo sources: default vibe feeds, shared Pinterest boards, custom image links and uploads (private to each player)
- **Saved Pinterest boards:** save a board once and load it into any future room in one tap (stored in your browser, per display name)
- Song search via YouTube, with a waveform scrubber to pick the snippet
- Story editor: Vinyl / Album / Pill / no sticker presets, free drag + pinch / rotate, snap guides, 7 photo filters
- **Synchronized focus rating:** one story at a time, same order for everyone, live emoji reactions
- **Round complete:** winning story showcase (ties handled), host toggle for the hearts leaderboard, 6-second auto-advance with a host-only skip
- Host can privately peek at the round winner and reveal it to everyone (without showing heart counts)
- Game over: podium, full standings, superlatives (Hardest Critic, Biggest Glazer, Aux Royalty, …), every story with every rating

**Look & feel**
- Two-ink screenprint design system: hot pink + oxblood, halftone dots, Anton display type, hard offset shadows, light and dark themes
- Title screen: live WebGL halftone scene with a giant scratchable record and a BPM-synced starburst, How to Play dialog
- Custom vinyl cursor (mouse/trackpad only), magnetic buttons, 3D tilting story card, phase-transition wipes, lobby sticker flood

## Tech stack

- [Next.js 16](https://nextjs.org) (App Router, Turbopack) + React 19 + TypeScript
- [Supabase](https://supabase.com): Postgres, Realtime (room state, presence, broadcast reactions), Storage (uploads)
- Tailwind CSS 4, Framer Motion, WebGL (title scene), YouTube IFrame API (audio), Sonner (toasts)

## Getting started

### 1. Install

```bash
npm install
```

### 2. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, paste and run [`supabase/setup_all.sql`](supabase/setup_all.sql). It creates every table, policy and storage bucket, and is safe to run more than once. (The individual files in `supabase/migrations/` are the same changes, step by step.)

### 3. Environment variables

Create `.env.local` in the project root:

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase anon (public) key |
| `YOUTUBE_API_KEY` | recommended | Song search. Without it, search only offers a short list of demo tracks |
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

## Deploying (Vercel)

1. Import the repo at [vercel.com/new](https://vercel.com/new); the default Next.js settings work as-is.
2. Add the environment variables above.
3. Deploy. Every push to `main` redeploys; other branches get preview URLs.

## Project structure

```
src/
  app/
    page.tsx                 Title screen (create / join room)
    room/[code]/page.tsx     The game: routes each phase to its screen
    api/music/search         YouTube song search
    api/images/random        Photo pool (vibes, Pinterest, custom, stock)
    api/boards/preview       Pinterest board preview for saved boards
  components/
    Lobby, Submission, Voting, RoundResults, GameOver   One per game phase
    StoryCard, StoryPlayer, MusicSticker, Scrubber      The story itself
    game/                    Shared game UI (cursor, backdrop, countdown, reveal …)
    title/                   Title scene and How to Play
  hooks/                     useRoom (realtime state), useHostAutomation, useHostFailover, useReactions
  lib/                       actions (all database writes), stats, savedBoards, pinterest …
  types/game.ts              Shared types and defaults
supabase/                    setup_all.sql + migrations
```

**How sync works:** all game state lives in the `rooms` row and is pushed to every client over Supabase Realtime. Only the host's browser moves the game forward (`useHostAutomation`), and every write is a guarded compare-and-set, so two clients can't double-advance a phase.

## Known limitations

Where the beta stops and what to fix before scaling past friend groups.

### Vercel & Hosting

- **Shared outbound IP:** `/api/boards/preview`, `/api/images/random` and `/api/music/search` call Pinterest, Unsplash/Pexels and YouTube from Vercel's shared egress IPs, so upstream throttling can hit every room at once. None of them cache results across requests.
- **YouTube quota:** the default YouTube Data API quota is 10,000 units/day (a search costs 100), so about 100 song searches per day across all players. When it runs out, search falls back to 12 demo tracks.
- **Serverless cold starts and timeouts:** the first request after idle is slower, and slow upstream feeds can hit the function time limit.
- **Stateless hosting:** no server holds game state; every room depends on Supabase Realtime for sync.
- **Hobby-tier limits:** function invocations, bandwidth and build minutes are capped, and the free tier is not meant for commercial traffic.
- **Local testing quirks:** phones testing against `next dev` on a LAN IP need that origin allowed in the dev config. YouTube embeds and autoplay behave differently on `localhost` than on the deployed HTTPS domain.

### Supabase & Realtime

- **Free-tier pausing:** inactive projects are paused and must be resumed manually from the dashboard.
- **Realtime caps:** concurrent connections and messages per second are limited per plan. Each player holds a channel for room state and presence, plus one for reactions and reveal broadcasts.
- **Storage growth:** players can upload private photos to the `story-images` bucket. Files are removed when a player deletes one in the app, but nothing cleans up images or rows from finished or abandoned rooms, so storage and egress keep growing.
- **Open database policies:** all writes are client-side calls in `src/lib/actions.ts` using the anon key. RLS is enabled, but the policies allow everything (`using (true) with check (true)`). Anyone with the public key can read or change any room.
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
- **Sync isn't frame-accurate:** everyone sees the same story at the same time (story order and index are shared), but each device loads its own YouTube player. Audio can drift by a second or two between players.

### Codebase & Testing

- **Large files:** `globals.css` (~1.9k lines), `Lobby.tsx` (~880), `StoryCard.tsx` (~670), `actions.ts` (~600), `VinylHalftoneScene.tsx` (~540) and `Submission.tsx` (~540) are big candidates for splitting.
- **No automated tests or CI:** there are no unit, integration or end-to-end tests and no GitHub Actions workflow. Checks are `tsc`, ESLint and `next build` run by hand. Multiplayer flows (auto-lock timing, failover, vote counting) have only been tested manually.
- **Not yet tested at scale:** large rooms, many simultaneous rooms and long sessions on older phones.

## Branches

{Check Branches :>}

- `main`: the deployed beta
- `feature/*`: work in progress (each gets a Vercel preview URL)
