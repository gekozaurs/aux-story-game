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

- **YouTube quota:** the default API quota allows about 100 song searches per day across all players.
- **Autoplay:** browsers sometimes block audio until you tap the page; a Play button appears when that happens.
- **Saved boards** live in your browser's localStorage, per display name: they don't sync between devices.
- Not yet tested at scale: large rooms, many simultaneous rooms, long sessions on older phones.

## Branches

{Check Branches :>}

- `main`: the deployed beta
- `feature/*`: work in progress (each gets a Vercel preview URL)
