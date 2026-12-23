# Changelog

All notable changes to Aux Stories. Versions follow [Semantic Versioning](https://semver.org/); the current version lives in `package.json` and is shown in the title screen footer.

## [0.4.0] - 2026-12-23 · Beta 4

Save stories as a video or a picture, smoother screens, faster loading, a bigger stage on big monitors, and far fewer database requests.

> **Setup:** run `npm install`. Saving stories adds two packages, `modern-screenshot` and `mediabunny`.

### Added
- **Save Story:** download the story on screen from the rating page.
  - **PNG:** the full-bleed 9:16 card at 2x (`modern-screenshot`).
  - **MP4:** a 1080×1920 video (`mediabunny`) as long as the snippet, with the song's Apple preview as its sound and a 250ms fade-out. The vinyl spins at 3.2s a turn, and the Album card's progress bar and countdown move. Saving shows progress and can be cancelled.
  - **PNG fallback:** the video is saved as a PNG, with a message saying why, when the browser can't encode it (Firefox, older Safari), the song has no preview, or its audio can't be fetched.
- **Image and audio proxy** (`/api/images/proxy`): serves photos, cover art and song previews whose hosts block cross-origin reads, so they can be exported. HTTPS only, with a strict host allowlist that is checked again on every redirect to prevent SSRF, plus file type and size (20 MB) limits.
- **Daily keep-alive** (`/api/cron/keep-alive`, `vercel.json`): a few small reads a day, so Supabase's free tier is less likely to pause the project. Needs `CRON_SECRET` in Vercel.

### Performance
Frame rates were measured in Chrome on a 165 Hz desktop; "CPU ÷6" means with the processor slowed down six times.
- **Title screen:** the ring spins on its own layer and the beat runs as CSS animations, instead of restyling the page every frame. Desktop went from 68–70 to 165 fps, and CPU ÷6 from 31 to 85–86 fps.
- **Results and game over:** the countdown (`RoundCountdown`) re-renders alone, once a second, and drains with one CSS animation. `RoundResults` and `GameOver` pass stable props, so the story player can skip renders. CPU ÷6 went from 110–118 to 157–158 fps.
- **Cursor, card tilt and shine** move through paused Web Animations (`src/lib/scrub.ts`), so Chrome no longer rebuilds the page's layers every frame. Voting at CPU ÷6 went from about 51 to about 123 fps.

### Changed
- **Faster loading:**
  - The room page loads while the title screen's wipe plays, not after it.
  - Joining looks up the room, the saved player and the player count at the same time.
  - Starting a game clears old picks in the background while the photo is being chosen.
  - The host picks the next round's photo during the results countdown, and asks again if players, boards or settings change.
- **Pinterest photos** are shown at 1200px (`1200x`), falling back to `originals` and then `736x`. Rooms still store the original, which is used by "Save story" and to spot photos that were already used.
- **Rooms hold up to 8 players** (was 12). The lobby's seat count now uses the same `MAX_PLAYERS` as the join check.
- **YouTube songs keep their Apple preview link** when locked in, so new stories can be saved as MP4.
- **Ultrawide scaling:** from 1920px up, type, spacing, controls and the story card grow together, held back by the screen height. 21:9 screens also get wider columns. The scaling lives in `globals.css`; `useRemScale.ts` covers the few sizes computed in JavaScript. Smaller screens are unchanged.
- **Lighter Supabase sync** (`useRoom.ts`): about 60% fewer table reads per player in a live test. No database changes.
  - The safety poll runs every 30s for players and 10s for the host (was 5s for everyone), and goes back to 5s while Realtime is down. Boards and images are only polled in the lobby.
  - Players' hidden tabs stop polling and catch up when reopened. The host's tab keeps polling.
  - Each player holds 7 Realtime subscriptions instead of 12. Kicks, withdrawn songs and removed boards now send a small "refetch" broadcast (`roomSync.ts`) in place of the unfiltered delete listeners.
- **Song matching** tries the free sources first: YouTube Music songs, then its videos, then `yt-search`. The YouTube Data API is searched only when all of them miss, and `MUSIC_YOUTUBE_SEARCH_ENABLED=false` turns that off.
- **Full songs only:** if there's no full version, players are asked to pick another song instead of getting a 30-second preview. A preview is locked in only when the timer runs out mid-search. A failed lookup is retried once.
- **Emoji reactions** are sent in batches: your own show instantly, and others get them within about 2 seconds, up to 12 per batch.
- **Chat cooldown:** 3 quick messages, then one every 2 seconds. The same text twice in 3 seconds is held back. A blocked message stays in the box.

### Fixed
- Covers, karaoke, remixes and songs by other artists no longer stand in for the picked song ("One Dance" played an 8-bit cover). The artist must be credited and the version must match.
- Songs are matched and cached per version, so "Extended" or "Taylor's Version" can't return the original. Older cached matches are ignored.
- Song search uses YouTube Music when iTunes is down or rate-limited, instead of showing demo songs.
- The volume and reaction controls beside the story card scroll with the card instead of sticking to the top of the screen.
- The version badge on the landing page is now a stamp that's readable in both light and dark themes. It still reads its number from `package.json`.
- The lobby's Start game bar no longer shows a stray line above the button on desktop, and leaves room for the hint below it.
- The Create room button glows only on hover and keyboard focus.
- The host re-reads the picks from the database before voting starts, so a song withdrawn at the last second no longer counts as locked in. A story missing from the host's copy is also checked there before it's skipped.

### Known limitations
- Videos of YouTube songs use Apple's fixed 30-second preview, which may be a different part than the one heard in the game.
- YouTube songs locked in before this update have no stored preview, so they save as PNG.
- A story can't be saved at all if its photo comes from a host that blocks cross-origin reads and isn't on the proxy's allowlist (possible with custom image links).
- Safari leaves soft shadows out of exports, and needs version 26 or later to save MP4s.

### Removed
- Unused font and saved-board exports, and the unused `@supabase/server` package.

## [0.3.2] - 2026-12-22 · Beta 3 hotfix

Song search is more forgiving.

### Changed
- **Forgiving search** (`src/lib/music/search.ts`): when the first iTunes search has no result that names every word, it retries without the last word and checks the catalog of any artist named in the query. That artist name can be half-typed. Results are scored locally, so prefixes and 1–2 letter typos still put the right song first. Searches that already match still make a single iTunes call.
- **YouTube Music fallback:** if iTunes still comes up short, search asks YouTube Music through `api/ytmusic.py?q=` (free, no quota). This catches typos and songs missing from iTunes. These results play their YouTube video directly, with no 30-second preview. The YouTube Data API is never used for search.

### Added
- `X-Search-Path` response header on `/api/music/search` showing which steps ran (`itunes`, `retry`, `artist`, `ytmusic`).

## [0.3.1] - 2026-12-22 · Beta 3 hotfix

### Fixed
- **Music resolution on Vercel:** `/api/music/resolve` returned 500 on every request (`Cannot find module 'cheerio'`). `yt-search` is a browserify bundle whose internal `require()` calls the build tracer can't see, so its dependencies were never deployed. They are now listed in `serverExternalPackages` and referenced explicitly, so the route's file trace includes them.
- `yt-search` is now loaded lazily inside a `try/catch`. If it ever fails to load, that tier counts as a miss instead of crashing the route, and the cache, YouTube Music and YouTube Data API tiers keep working.

## [0.3.0] - 2026-12-22 · Beta 3

New music pipeline and room chat.

> **Setup:** run both snippets in `supabase/standalone/` (`music_resolution_phase1.sql`, then `room_chat.sql`) and add `SUPABASE_SERVICE_ROLE_KEY` to the environment. See the README.

### Added
- **Room chat:** a persistent text chat for each room, available in every phase, with unread badges and a phone layout that stays above the keyboard. Messages are kept for the life of the room (`room_messages`).
- **Hybrid music resolution** (`/api/music/resolve`): a picked song is matched to a full YouTube video by racing YouTube Music (a new Python function, `api/ytmusic.py`), `yt-search` and the YouTube Data API. The first good match wins. Matches are cached in Supabase for up to 30 days, and the Data API is skipped for the rest of the day once its quota is used up.
- **iTunes preview fallback:** songs with no YouTube match play their 30-second iTunes preview instead of failing.
- **Instant playback:** the preview plays while the full song is still being found, then hands over to YouTube without a gap.
- Up to 4 backup videos are stored with each pick, in case the first won't embed.
- Resolver timing: `X-Resolver` and `Server-Timing` response headers plus one log line per request. A room start sends a warm-up request so the first pick isn't slowed by a cold function.

### Changed
- **Song search now uses the iTunes catalog** instead of YouTube: no API key, no daily quota, with cleaner titles and album art.
- Story controls moved into a side rail beside the card on wide screens; on phones they stack under it.
- New sticker-style volume slider (drag, tap-to-jump, keyboard). Phones keep the sound on/off toggle.
- Stories slide out and deal in when the next one starts.

### Fixed
- iOS: a song picked after the first tap now starts playing without a second tap.

## [0.2.1] - 2026-12-21 · Beta 2

Phone fixes and polish after the first friend-test night.

### Added
- **Auto-lock on timeout:** if a player has picked a song but not locked in, it's locked in automatically about 1.5s before the Submission timer ends. The host waits a 2.5s grace period before advancing, so last-second picks land.
- **Live voter count** on the rating screen ("3 / 5 voted"), counting the same eligible players the host uses to advance.
- **Title-screen sound effects** synthesized with the Web Audio API: a vinyl scratch that follows drag speed, needle-drop/click sounds on Create Room, Join Room and How to Play, and a mute toggle that's remembered.
- Version number in the title screen footer, and this changelog.

### Changed
- The music sticker is no longer placed when you pick a song; you add it on the **Look** step (Vinyl, Album card or Small pill).
- Saved Pinterest boards are shared by every player name on the same device. Boards saved under the old per-name lists are merged in automatically.
- Phones get a simple Sound on/off toggle instead of a volume slider; a volume of 0 is never saved.

### Fixed
- **No audio on phones:** YouTube now plays inline, the first tap in a room starts waiting stories, and a "Tap for sound" button appears if the browser still blocks playback.
- Story card collapsing to a thin line on iOS Safari.
- Safari's bottom bar covering the "Locked in" card; added safe-area padding for the notch and home bar.
- Sideways scrolling in rooms, page zoom when tapping inputs on iPad, and the 3D tilt now stays off on touch screens.
- Blurry music stickers and low-resolution album art.
- A crash in the custom vinyl cursor when leaving a screen.

## [0.2.0] - 2026-12-21 · Beta 1

First beta for friend testing.

### Added
- **Title scene:** a live two-ink halftone title screen with a scratchable vinyl record, BPM-pulsing starburst and a How to Play guide. The separate intro/loading gate was removed.
- **Saved Pinterest boards:** save a board once and load it into later rooms in one tap.
- **Synced focus rating:** everyone watches and rates the same story at the same time, in an order the host saves for the round.
- **Round winner showcase:** Round Complete always shows and auto-plays the winning story (ties handled), with an optional host-controlled hearts leaderboard and a 6-second auto-advance the host can skip.
- Room screens restyled to match the title: vinyl cursor, animated halftone backdrop, lobby sticker flood, magnetic buttons, tilting story card, full-screen song search and phase-change wipes.

[0.3.0]: https://github.com/gekozaurs/aux-story-game/compare/60fe6e3...2b967a8
[0.2.1]: https://github.com/gekozaurs/aux-story-game/compare/b4dc5c7...60fe6e3
[0.2.0]: https://github.com/gekozaurs/aux-story-game/commit/b4dc5c7
