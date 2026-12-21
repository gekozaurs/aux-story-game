# Changelog

All notable changes to Aux Stories. Versions follow [Semantic Versioning](https://semver.org/); the current version lives in `package.json` and is shown in the title screen footer.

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

[0.2.1]: https://github.com/gekozaurs/aux-story-game/compare/b4dc5c7...60fe6e3
[0.2.0]: https://github.com/gekozaurs/aux-story-game/commit/b4dc5c7
