# Backlog

Drawn from the graph map and README "Known limitations". Roughly ordered by priority.

## Security & data
- [ ] Tighten RLS policies (currently `using (true)`); move sensitive writes to RPCs or server routes.
- [ ] Add rate limiting via `proxy.ts` (Next 16's replacement for middleware) for API routes.
- [ ] Clean up `room_images` rows and `story-images` files from finished or abandoned rooms.

## Reliability
- [ ] Reduce dependence on host-tab timers (e.g. DB-side deadlines or a scheduled job) so backgrounded hosts don't stall rooms.
- [ ] Cache `/api/music/search` and Pinterest results to save YouTube quota and avoid upstream throttling.
- [ ] Handle removed, region-locked or non-embeddable YouTube videos gracefully.

## Testing & CI
- [ ] Add unit tests for `lib/utils.ts` (`skipThreshold`, `seededOrder`) and `lib/stats.ts` (`computeResults`).
- [ ] Add an E2E multiplayer test (auto-lock, voting, failover).
- [ ] GitHub Actions running `tsc`, ESLint and `next build`.
- [ ] Install `graphifyy[sql]` so the Supabase schema shows up in the code graph.

## Code health
- [ ] Split large files: `actions.ts` (by phase), `Lobby.tsx`, `StoryCard.tsx`, `Submission.tsx`, `globals.css`.

## Product
- [ ] Sync saved boards across devices (requires some form of identity).
- [ ] Optional reduced-motion mode for low-end phones.
- [ ] Test at scale: large rooms, many concurrent rooms, older phones.
