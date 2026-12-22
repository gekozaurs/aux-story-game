# Decisions

Key architecture choices as the code stands today (v0.2.1 beta). Each notes the trade-off.

## 1. Host browser runs the game loop
`useHostAutomation` advances phases from the host's client; `useHostFailover` reassigns the host via presence.
- **Why:** no server to run or pay for; fits serverless hosting.
- **Cost:** background-tab timer throttling can stall a room until failover.

## 2. Client-side writes with the anon key
All mutations live in `src/lib/actions.ts` and call Supabase directly.
- **Why:** one place for game logic, no API layer to maintain.
- **Cost:** RLS policies are fully open; anyone with the public key can change any room.

## 3. Supabase Realtime for sync
Postgres changes (`room-{code}`) for state; broadcast channels for reactions and reveals; presence for host failover.
- **Why:** shared state without a game server.
- **Cost:** bound by plan connection/message caps.

## 4. No accounts
Players are a per-browser id plus display name.
- **Why:** zero-friction joining for friend groups.
- **Cost:** no impersonation protection or cross-device history.

## 5. Thin server routes only for third-party calls
`/api/music/search` (YouTube), `/api/images/random` and `/api/boards/preview` (Pinterest RSS) keep keys server-side and avoid CORS.
- **Cost:** no caching; shared egress IPs; YouTube quota ≈ 100 searches/day, with mock fallbacks in `lib/mock.ts`.

## 6. Saved boards in localStorage
`savedBoards.ts` uses a `useSyncExternalStore`-style subscribe/snapshot store.
- **Why:** no auth needed.
- **Cost:** device-local, lost if site data is cleared.

## 7. Each device plays its own YouTube embed
Stories are synced by shared index, not audio stream.
- **Cost:** a second or two of drift between players.

## 8. Story videos are made in the browser from Apple's preview
**Accepted, 2026-12-22.** `lib/exportVideo.ts` captures the story card once, then encodes it with a trimmed iTunes preview to MP4 (H.264/AAC) with `mediabunny` over WebCodecs.
- **Options considered:** `mp4-muxer` (deprecated in favour of `mediabunny`); `ffmpeg.wasm` (works everywhere, but a very large download and slow on phones); rendering on a server (needs paid compute and storage). Taking audio from YouTube isn't possible in the browser and isn't allowed on the server.
- **Why:** no server cost, the library loads only when someone saves, and the video matches the PNG because both use the same renderer.
- **Moving parts:** `lib/exportScene.ts` captures the vinyl disc and the album card's time label as separate layers and repaints them, with the progress bar, on a canvas for each frame. Stickers that don't move encode one still frame.
- **Cost:** the preview is a fixed 30 seconds picked by Apple, so for full YouTube songs the video may play a different part than the player's cut. The app says so when it saves.
- **Cost:** browsers that can't encode H.264 and AAC get a PNG instead (checked at save time; Safari before 26 has no audio encoder at all), as do songs with no preview.
- **Revisit if:** many players are on browsers without AAC encoding. `@mediabunny/aac-encoder` would add it for a larger download.
