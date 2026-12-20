"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Lock, RefreshCw, Search, SkipForward, Unlock } from "lucide-react";
import {
  DEFAULT_LOOK,
  FILTERS,
  STICKER_PRESETS,
  lookOf,
  type Player,
  type Room,
  type StoryLook,
  type Submission,
  type TrackResult,
} from "@/types/game";
import type { StoryEditor } from "./StoryCard";
import {
  advanceFromSubmission,
  submitSong,
  toggleSkipVote,
  withdrawSong,
} from "@/lib/actions";
import { fmtTime, skipThreshold } from "@/lib/utils";
import { toast } from "sonner";
import StoryPlayer from "./StoryPlayer";
import Scrubber from "./Scrubber";
import Timer from "./Timer";
import PlayerList from "./PlayerList";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  isHost: boolean;
}

const durOf = (t: TrackResult) => (t.durationSec > 0 ? t.durationSec : 240);

export default function SubmissionPhase({
  room,
  me,
  players,
  submissions,
  isHost,
}: Props) {
  const snippet = room.settings.snippetSeconds;
  const roundSubs = submissions.filter((s) => s.round === room.round);
  const mine = roundSubs.find((s) => s.player_id === me.id);
  const lockedIds = new Set(roundSubs.map((s) => s.player_id));
  const active = players.filter((p) => p.active);
  const lockedCount = active.filter((p) => lockedIds.has(p.id)).length;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TrackResult[]>([]);
  const [isMock, setIsMock] = useState(false);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<TrackResult | null>(null);
  const [startSec, setStartSec] = useState(0);
  const [previewStart, setPreviewStart] = useState(0);
  // Sticker preset/position/size + photo filter, edited right on the story
  const [draft, setDraft] = useState<StoryLook>(() => (mine ? lookOf(mine) : DEFAULT_LOOK));
  const look = useMemo(() => (mine ? lookOf(mine) : draft), [mine, draft]);
  const editing = !mine;
  const patchLook = useCallback((p: Partial<StoryLook>) => setDraft((d) => ({ ...d, ...p })), []);
  const editor = useMemo<StoryEditor | undefined>(
    () =>
      editing
        ? {
            onChange: (t) => patchLook(t),
            onSwipe: (dir) =>
              setDraft((d) => {
                const i = FILTERS.findIndex((f) => f.key === d.filter);
                const n = (i + dir + FILTERS.length) % FILTERS.length;
                return { ...d, filter: FILTERS[n].key };
              }),
          }
        : undefined,
    [editing, patchLook]
  );
  const [busy, setBusy] = useState(false);

  // Debounced song search
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        setSearching(true);
        try {
          const r = await fetch(`/api/music/search?q=${encodeURIComponent(query)}`, {
            signal: ctrl.signal,
          });
          const j = await r.json();
          setResults(j.results ?? []);
          setIsMock(Boolean(j.mock));
        } catch {
          /* aborted or offline */
        } finally {
          if (!ctrl.signal.aborted) setSearching(false);
        }
      },
      query ? 350 : 0
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  const pick = (t: TrackResult) => {
    setSelected(t);
    const maxStart = Math.max(0, durOf(t) - snippet);
    const s = Math.min(maxStart, Math.round(durOf(t) * 0.3));
    setStartSec(s);
    setPreviewStart(s);
  };

  const run = async (fn: () => Promise<void>, success?: string) => {
    setBusy(true);
    try {
      await fn();
      if (success) toast.success(success, { id: "submission" });
    } catch (e) {
      toast.error((e as Error).message, { id: "submission" });
    } finally {
      setBusy(false);
    }
  };

  const skipsLeft = room.settings.skips < 0 ? Infinity : room.settings.skips - room.skips_used;
  // Skipping the photo is a vote: it needs 2/3 of the active players
  const skipVoters = room.skip_votes.filter((id) => active.some((p) => p.id === id));
  const iVotedSkip = skipVoters.includes(me.id);
  const skipNeeded = skipThreshold(active.length);

  const storyTrack = useMemo(
    () =>
      mine
        ? { videoId: mine.video_id, title: mine.title, artist: mine.artist, thumbnail: mine.thumbnail }
        : selected
        ? {
            videoId: selected.videoId,
            title: selected.title,
            artist: selected.artist,
            thumbnail: selected.thumbnail,
          }
        : null,
    [mine, selected]
  );

  const chip = (on: boolean) =>
    `rounded-xl px-1.5 py-2 text-xs font-medium transition ${
      on ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:bg-white/[0.1]"
    } ${!editing && !on ? "opacity-40" : ""}`;

  return (
    <div className="grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,380px)_1fr]">
      {/* Header spans both columns so the story sits high on phones */}
      <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-2">
        <div>
          <p className="text-[13px] font-medium tabular-nums text-white/55">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="display display-skew text-3xl">Pick the perfect song</h2>
        </div>
        <div className="flex items-center gap-2">
          {room.settings.skips !== 0 && (
            <button
              disabled={busy || skipsLeft <= 0}
              onClick={() =>
                run(
                  () => toggleSkipVote(room.code, me.id, !iVotedSkip),
                  iVotedSkip
                    ? "Skip vote removed"
                    : `Voted to skip · ${skipVoters.length + 1}/${skipNeeded} needed`
                )
              }
              title={
                Number.isFinite(skipsLeft)
                  ? `${skipsLeft} skip${skipsLeft === 1 ? "" : "s"} left this round`
                  : undefined
              }
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition disabled:opacity-40 ${
                iVotedSkip
                  ? "bg-pink-500/25 text-pink-200 ring-1 ring-pink-400/60"
                  : "chip text-white/80 hover:bg-white/10"
              }`}
            >
              <RefreshCw size={14} />
              {iVotedSkip ? "Voted to skip" : "Skip photo"} ({skipVoters.length}/{skipNeeded})
            </button>
          )}
          <Timer endsAt={room.phase_ends_at} />
        </div>
      </div>

      <div className="flex flex-col items-center gap-3">
        <StoryPlayer
          imageUrl={room.image_url}
          track={storyTrack}
          startSec={mine ? mine.start_sec : previewStart}
          snippetSec={snippet}
          label="Your Story"
          look={look}
          editor={editor}
        />

        {/* Filter dots (tap or swipe the photo) */}
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Photo filter">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={look.filter === f.key}
              aria-label={f.label}
              title={f.label}
              disabled={!editing}
              onClick={() => patchLook({ filter: f.key })}
              className="px-1.5 py-[18px]"
            >
              <span
                className={`block h-2 rounded-full transition-[width,background-color] duration-200 ease-out ${
                  look.filter === f.key ? "w-5 bg-white" : "w-2 bg-white/35"
                }`}
              />
            </button>
          ))}
        </div>

        <div className="glass flex w-full max-w-[380px] flex-col gap-2.5 rounded-2xl p-3">
          <div className="flex items-center justify-between text-[13px] font-medium text-white/55">
            <span>Music sticker</span>
            {editing &&
              (look.x !== null || look.y !== null || look.scale !== 1 || look.rotation !== 0) && (
                <button
                  onClick={() => patchLook({ x: null, y: null, scale: 1, rotation: 0 })}
                  className="text-[11px] normal-case tracking-normal text-white/60 hover:text-white"
                >
                  Reset sticker
                </button>
              )}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {STICKER_PRESETS.map((o) => (
              <button
                key={o.value}
                disabled={!editing}
                onClick={() => patchLook({ sticker: o.value })}
                className={chip(look.sticker === o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
          {editing && look.sticker !== "none" && (
            <p className="text-[11px] text-white/45">
              Tap the sticker for handles. On a phone, pinch to resize and twist to rotate.
            </p>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {mine ? (
          <div className="glass flex flex-col gap-3 rounded-3xl p-5">
            <div className="flex items-center gap-2 text-emerald-300">
              <Lock size={16} />
              <span className="font-semibold">Locked in</span>
            </div>
            <p className="text-sm text-white/70">
              {mine.title} · starts at {fmtTime(mine.start_sec)}. Waiting for everyone else...
            </p>
            <button
              disabled={busy}
              onClick={() => run(() => withdrawSong(room, me.id))}
              className="flex w-fit items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20 disabled:opacity-50"
            >
              <Unlock size={14} /> Change my song
            </button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search
                size={18}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/40"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search a song or artist"
                className="chip w-full rounded-2xl py-3.5 pl-11 pr-4 text-base outline-none placeholder:text-white/40 focus-visible:outline-2 focus-visible:outline-offset-2"
              />
              {searching && (
                <Loader2
                  size={16}
                  className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-white/50"
                />
              )}
            </div>

            {isMock && (
              <p className="text-xs text-white/40">
                Showing demo tracks. Add a YOUTUBE_API_KEY to search any song.
              </p>
            )}

            <ul className="no-scrollbar flex max-h-[34dvh] flex-col gap-2 overflow-y-auto">
              {results.length === 0 && !searching && (
                <li className="py-6 text-center text-sm text-white/40">
                  {query ? "No results. Try something else." : "Search for any song to get started."}
                </li>
              )}
              {results.map((t) => (
                <li key={t.videoId}>
                  <button
                    onClick={() => pick(t)}
                    className={`flex w-full items-center gap-3 rounded-2xl p-2 text-left transition ${
                      selected?.videoId === t.videoId
                        ? "bg-white/15 ring-1 ring-pink-400/60"
                        : "bg-white/5 hover:bg-white/10"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={t.thumbnail}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.title}</p>
                      <p className="truncate text-xs text-white/50">{t.artist}</p>
                    </div>
                    <span className="text-xs tabular-nums text-white/40">
                      {t.durationSec ? fmtTime(t.durationSec) : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {selected && (
              <Scrubber
                duration={durOf(selected)}
                snippetSec={snippet}
                startSec={startSec}
                seed={selected.videoId}
                onChange={setStartSec}
                onCommit={(v) => {
                  setStartSec(v);
                  setPreviewStart(v);
                }}
              />
            )}

            <button
              disabled={!selected || busy}
              onClick={() =>
                selected && run(() => submitSong(room, me.id, selected, startSec, draft), "Locked in 🔒")
              }
              className="btn-primary flex items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold disabled:opacity-40"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Lock size={18} />}
              Lock in
            </button>
          </>
        )}


        <div>
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold text-white/70">
              {lockedCount} / {active.length} locked in
            </span>
            {isHost && (
              <button
                onClick={() => run(() => advanceFromSubmission(room, roundSubs))}
                className="flex items-center gap-1 text-xs text-white/50 hover:text-white"
              >
                <SkipForward size={12} /> Skip ahead
              </button>
            )}
          </div>
          <PlayerList
            players={players}
            hostId={room.host_id}
            meId={me.id}
            doneIds={lockedIds}
          />
        </div>
      </div>
    </div>
  );
}