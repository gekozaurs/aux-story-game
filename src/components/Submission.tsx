"use client";

import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Lock, Music2, Plus, RefreshCw, Scissors, Search, SkipForward, Sparkles, Unlock, X } from "lucide-react";
import {
  DEFAULT_LOOK,
  FILTERS,
  STICKER_PRESETS,
  lookOf,
  type Player,
  type ResolveResult,
  type Room,
  type StoryLook,
  type Submission,
  type TrackResult,
} from "@/types/game";
import type { StoryEditor } from "./StoryCard";
import { advanceFromSubmission, submitSong, toggleSkipVote, withdrawSong } from "@/lib/actions";
import { clampStart, fmtTime, skipThreshold } from "@/lib/utils";
import { toast } from "sonner";
import StoryPlayer, { playerTrackOf, type PlayerTrack } from "./StoryPlayer";
import Scrubber from "./Scrubber";
import Timer from "./Timer";
import MagneticButton from "./game/MagneticButton";
import ReadyDeck from "./game/ReadyDeck";
import SongSearchOverlay, { trackId } from "./game/SongSearchOverlay";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  isHost: boolean;
}

type Step = "track" | "cut" | "look";
const STEPS: { key: Step; label: string; icon: typeof Music2 }[] = [
  { key: "track", label: "Track", icon: Music2 },
  { key: "cut", label: "Cut", icon: Scissors },
  { key: "look", label: "Look", icon: Sparkles },
];

/** The server gives up on YouTube at ~7s; past this the request itself is stuck */
const RESOLVE_TIMEOUT_MS = 9000;
/** Pause before the one retry, after a failure (not after a real "no match") */
const RESOLVE_RETRY_MS = 600;
/** Wake the ytmusic function at most this often (it stays warm for minutes) */
const WARM_EVERY_MS = 4 * 60_000;
let lastWarm = 0;
const PREVIEW_SEC = 30;

/** Has something to play: a YouTube id, or (source "preview") a preview clip */
const isPlayable = (t: TrackResult) => (t.source === "preview" ? Boolean(t.previewUrl) : Boolean(t.videoId));

/** The catalog hit as its labeled iTunes 30s preview, if it has one. Only the
 *  auto-lock uses it, when time runs out before the full song is found. */
const asPreview = (t: TrackResult): TrackResult | null =>
  t.previewUrl ? { ...t, source: "preview", videoId: "", altVideoIds: [], durationSec: PREVIEW_SEC } : null;

/** Find the full song for a catalog hit, trying twice if something failed. null = no match / aborted */
async function resolveTrack(t: TrackResult, signal: AbortSignal): Promise<TrackResult | null> {
  const first = await askResolver(t, signal);
  if (first !== "failed") return first;
  await new Promise((res) => setTimeout(res, RESOLVE_RETRY_MS));
  if (signal.aborted) return null;
  const second = await askResolver(t, signal);
  return second === "failed" ? null : second;
}

/** One /api/music/resolve call. null = no full version exists; "failed" = worth asking again */
async function askResolver(t: TrackResult, signal: AbortSignal): Promise<TrackResult | null | "failed"> {
  const qs = new URLSearchParams({ artist: t.artist, title: t.title });
  if (t.durationSec > 0) qs.set("dur", String(t.durationSec));
  if (t.itunesId) qs.set("itunesId", String(t.itunesId));
  // Our own deadline (AbortSignal.any / .timeout are missing on older iPadOS)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), RESOLVE_TIMEOUT_MS);
  const stop = () => ctrl.abort();
  signal.addEventListener("abort", stop, { once: true });
  try {
    const r = await fetch(`/api/music/resolve?${qs}`, { signal: ctrl.signal });
    const j = (await r.json()) as ResolveResult | { source: null; retryable?: boolean };
    if (j.source === "youtube" && j.videoId) {
      return {
        ...t,
        source: "youtube",
        videoId: j.videoId,
        altVideoIds: j.altVideoIds ?? [],
        durationSec: j.durationSec > 0 ? j.durationSec : t.durationSec,
        itunesId: t.itunesId ?? j.itunesId,
      };
    }
    // Only a 30s preview, or nothing: not the full song
    return r.status >= 500 || (j.source !== "youtube" && j.retryable) ? "failed" : null;
  } catch {
    return signal.aborted ? null : "failed"; // timed out, offline, or not JSON
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

/** Picking a song places no sticker: the player adds one on the Look step */
const NO_STICKER_LOOK: StoryLook = { ...DEFAULT_LOOK, sticker: "none" };
const STICKER_STYLES = STICKER_PRESETS.filter((o) => o.value !== "none");

/** Auto-lock fires this long before the timer hits 0 (the host also waits
 *  a grace period past 0 before advancing, see useHostAutomation) */
const AUTO_LOCK_LEAD_MS = 1500;
/** Saw the timer start within this window: count down from that moment
 *  rather than trusting phase_ends_at, which was stamped by the host's clock */
const FRESH_WINDOW_MS = 3000;

/**
 * Submission: the story preview owns the stage; everything else is a stepped
 * panel beside it (Track → Cut → Look), so controls never crowd the preview.
 * Song search opens full screen over a blurred game.
 */
export default function SubmissionPhase({ room, me, players, submissions, isHost }: Props) {
  const snippet = room.settings.snippetSeconds;
  const roundSubs = submissions.filter((s) => s.round === room.round);
  const mine = roundSubs.find((s) => s.player_id === me.id);
  const lockedIds = useMemo(
    () => new Set(submissions.filter((s) => s.round === room.round).map((s) => s.player_id)),
    [submissions, room.round]
  );
  const active = players.filter((p) => p.active);

  const [searchOpen, setSearchOpen] = useState(false);
  const [step, setStep] = useState<Step>("track");
  const [selected, setSelected] = useState<TrackResult | null>(null);
  const [startSec, setStartSec] = useState(0);
  const [previewStart, setPreviewStart] = useState(0);
  // Sticker preset/position/size + photo filter, edited right on the story
  const [draft, setDraft] = useState<StoryLook>(() => (mine ? lookOf(mine) : NO_STICKER_LOOK));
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
  const tabsId = useId();

  const closeSearch = () => setSearchOpen(false);

  /** The picked song's /api/music/resolve call; `done` settles to the playable track (or null) */
  const resolving = useRef<{ id: string; ctrl: AbortController; done: Promise<TrackResult | null> } | null>(null);
  useEffect(() => () => resolving.current?.ctrl.abort(), []);
  /** trackId of a pick that has no full version to play */
  const [failedId, setFailedId] = useState<string | null>(null);

  // A round started: wake the ytmusic function now so the first pick is warm
  useEffect(() => {
    if (Date.now() - lastWarm < WARM_EVERY_MS) return;
    lastWarm = Date.now();
    void fetch("/api/music/resolve?warm=1", { keepalive: true }).catch(() => {});
  }, []);

  const pick = (t: TrackResult) => {
    resolving.current?.ctrl.abort();
    resolving.current = null;
    setSelected(t);
    // Cut on the catalog length right away; corrected when the match lands
    const s = clampStart(Math.round(t.durationSec * 0.3), t.durationSec, snippet);
    setStartSec(s);
    setPreviewStart(s);
    setSearchOpen(false);
    setFailedId(null);
    setStep("cut"); // next step: choose the part of the song
    if (isPlayable(t)) return; // demo track: already has a YouTube id

    const id = trackId(t);
    const ctrl = new AbortController();
    const done = resolveTrack(t, ctrl.signal).then((r) => {
      if (ctrl.signal.aborted || resolving.current?.id !== id) return r;
      if (!r) {
        setFailedId(id);
        return null;
      }
      setSelected((cur) => (cur && trackId(cur) === id ? r : cur));
      setStartSec((v) => clampStart(v, r.durationSec, snippet));
      setPreviewStart((v) => clampStart(v, r.durationSec, snippet));
      return r;
    });
    resolving.current = { id, ctrl, done };
  };

  /** The full version of `t`, waiting for its resolve (always settles). null = there isn't one */
  const fullSong = async (t: TrackResult): Promise<TrackResult | null> => {
    if (isPlayable(t)) return t;
    const pending = resolving.current;
    return pending?.id === trackId(t) ? pending.done : null;
  };

  const run = async (fn: () => Promise<unknown>, success?: string) => {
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

  /* ------------------------------ lock in ------------------------------ */
  // One timer period = one photo of one round (a photo skip restarts the clock)
  const periodKey = `${room.round}|${room.image_url ?? ""}|${room.phase_ends_at ?? ""}`;
  /** "finding": a manual lock-in waits for the full song (the auto-lock may take
   *  over). "manual" / "auto": a request is on the wire, the other one waits. */
  const inFlight = useRef<"finding" | "manual" | "auto" | null>(null);
  /** periodKey we locked in for, set as soon as the write succeeds (before
   *  realtime delivers `mine`); cleared by "Change my song" */
  const lockedKey = useRef("");
  /** periodKey the auto-lock already fired for: it fires once per period */
  const autoFiredKey = useRef("");
  const [autoLocking, setAutoLocking] = useState(false);

  // Latest values for a lock-in that waited on the resolve
  const latestLock = useRef({ periodKey, startSec, draft, selected });
  useEffect(() => {
    latestLock.current = { periodKey, startSec, draft, selected };
  });

  const lockIn = async () => {
    if (!selected || inFlight.current) return;
    inFlight.current = "finding";
    const key = periodKey;
    const picked = selected;
    await run(async () => {
      const track = await fullSong(picked);
      if (inFlight.current !== "finding") return; // time ran out: the auto-lock took over
      inFlight.current = "manual";
      try {
        const now = latestLock.current.selected;
        if (now && trackId(now) !== trackId(picked)) return; // changed their mind meanwhile
        if (!track) throw new Error("Couldn't find the full song. Pick another one!");
        if (latestLock.current.periodKey !== key) throw new Error("Too late, the round moved on.");
        const start = clampStart(latestLock.current.startSec, track.durationSec, snippet);
        await submitSong(room, me.id, track, start, latestLock.current.draft);
        lockedKey.current = key;
        toast.success("Locked in 🔒", { id: "submission" });
      } finally {
        inFlight.current = null;
      }
    });
  };

  const changeSong = () =>
    run(async () => {
      await withdrawSong(room, me.id);
      lockedKey.current = "";
    });

  /** Timer about to run out: lock in the song they last picked (with its cut
   *  and the story look as it stands), so nobody ends the round empty-handed */
  const autoLock = useEffectEvent(async (key: string) => {
    if (autoFiredKey.current === key || key !== periodKey) return;
    autoFiredKey.current = key;
    const picked = selected;
    // Never opened a song, already locked in, or a manual lock-in is landing
    if (!picked || mine || lockedKey.current === key) return;
    if (inFlight.current && inFlight.current !== "finding") return;
    if (room.phase !== "SUBMISSION") return;
    // No time to wait: the full song if we have it, the 30s preview if we're
    // still looking. Nothing if the search already came up empty.
    const track = isPlayable(picked) ? picked : failedId === trackId(picked) ? null : asPreview(picked);
    if (!track) {
      toast.error(`Time's up — couldn't find the full song for ${picked.title}`, { id: "submission" });
      return;
    }
    inFlight.current = "auto";
    setAutoLocking(true);
    setSearchOpen(false);
    try {
      const start = clampStart(startSec, track.durationSec, snippet);
      const landed = await submitSong(room, me.id, track, start, draft, { auto: true });
      if (landed) {
        lockedKey.current = key;
        const note = track.source === "preview" ? " (30s preview)" : "";
        toast.success(`Time's up — locked in ${track.title}${note}`, { id: "submission" });
      }
    } catch (e) {
      toast.error(`Time's up — couldn't lock in ${track.title}: ${(e as Error).message}`, { id: "submission" });
    } finally {
      inFlight.current = null;
      setAutoLocking(false);
    }
  });

  // When this player first saw the current timer, and how long it had left then
  const seen = useRef({ key: "", at: 0, left: 0 });
  const endsAt = room.phase_ends_at;
  const totalMs = room.settings.submitSeconds * 1000;
  const inSubmission = room.phase === "SUBMISSION";
  useEffect(() => {
    if (!inSubmission || !endsAt) return; // no timer: nothing to auto-lock
    const now = Date.now();
    const endsMs = new Date(endsAt).getTime();
    if (!Number.isFinite(endsMs)) return;
    if (seen.current.key !== periodKey) seen.current = { key: periodKey, at: now, left: endsMs - now };
    const s = seen.current;
    // Saw the timer start live: count down from that moment, so a phone whose
    // clock runs behind the host's still locks in on time. Joined mid-round
    // (reload): all we have is the timestamp.
    const fresh = totalMs > 0 && s.left >= totalMs - FRESH_WINDOW_MS;
    const deadline = fresh ? s.at + Math.min(s.left, totalMs) : endsMs;
    const key = periodKey;
    const id = setTimeout(() => void autoLock(key), Math.max(0, deadline - AUTO_LOCK_LEAD_MS - now));
    return () => clearTimeout(id);
  }, [inSubmission, endsAt, totalMs, periodKey]);

  const skipsLeft = room.settings.skips < 0 ? Infinity : room.settings.skips - room.skips_used;
  // Skipping the photo is a vote: it needs 2/3 of the active players
  const skipVoters = room.skip_votes.filter((id) => active.some((p) => p.id === id));
  const iVotedSkip = skipVoters.includes(me.id);
  const skipNeeded = skipThreshold(active.length);

  const storyTrack = useMemo<PlayerTrack | null>(
    () =>
      mine
        ? playerTrackOf(mine)
        : selected
        ? {
            videoId: selected.videoId,
            title: selected.title,
            artist: selected.artist,
            thumbnail: selected.thumbnail,
            source: selected.source,
            // Still resolving: StoryPlayer plays this catalog preview meanwhile
            previewUrl: selected.previewUrl ?? null,
            alts: selected.altVideoIds,
            itunesId: selected.itunesId,
          }
        : null,
    [mine, selected]
  );
  const failed = Boolean(selected && failedId === trackId(selected));
  const finding = Boolean(selected && !isPlayable(selected) && !failed);

  const stickerMoved = look.x !== null || look.y !== null || look.scale !== 1 || look.rotation !== 0;
  const stickerOn = look.sticker !== "none";

  return (
    <div className="grid items-start gap-x-8 gap-y-5 md:grid-cols-[minmax(0,1fr)_minmax(0,var(--panel-w))]">
      {/* HUD */}
      <header className="flex flex-wrap items-end justify-between gap-3 md:col-span-2">
        <div>
          <p className="kicker tabular-nums text-white/55">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="display display-skew print-shadow text-4xl sm:text-5xl">Pick the perfect song</h2>
        </div>
        <div className="flex items-center gap-2">
          {room.settings.skips !== 0 && (
            <button
              disabled={busy || skipsLeft <= 0}
              onClick={() =>
                run(
                  () => toggleSkipVote(room.code, me.id, !iVotedSkip),
                  iVotedSkip ? "Skip vote removed" : `Voted to skip · ${skipVoters.length + 1}/${skipNeeded} needed`
                )
              }
              title={
                Number.isFinite(skipsLeft) ? `${skipsLeft} skip${skipsLeft === 1 ? "" : "s"} left this round` : undefined
              }
              aria-pressed={iVotedSkip}
              className="key px-3 py-1.5 text-sm disabled:opacity-40"
            >
              <RefreshCw size={14} aria-hidden />
              {iVotedSkip ? "Voted skip" : "Skip photo"} ({skipVoters.length}/{skipNeeded})
            </button>
          )}
          <Timer endsAt={room.phase_ends_at} />
        </div>
      </header>

      {/* Stage: the story preview, big */}
      <section className="stage flex flex-col items-center md:row-span-2" aria-label="Story preview">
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
        <div className="flex items-center gap-1" role="tablist" aria-label="Photo filter">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={look.filter === f.key}
              aria-label={f.label}
              title={f.label}
              disabled={!editing}
              onClick={() => patchLook({ filter: f.key })}
              className="px-1.5 py-3"
            >
              <span
                className={`block h-2.5 rounded-full border-2 border-ink transition-[width,background-color] duration-200 ease-out ${
                  look.filter === f.key ? "w-7 bg-edge" : "w-2.5 bg-surface"
                }`}
              />
            </button>
          ))}
        </div>
      </section>

      {/* Control panel */}
      <section className="flex min-w-0 flex-col gap-4">
        <AnimatePresence mode="wait" initial={false}>
          {mine ? (
            <motion.div
              key="locked"
              initial={{ opacity: 0, scale: 0.94, rotate: -2 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ type: "spring", bounce: 0.35, duration: 0.5 }}
              className="glass flex flex-col gap-4 rounded-3xl p-5"
            >
              <span className="stamp-slam stamp stamp-glow w-fit text-lg">
                <Lock size={16} aria-hidden /> Locked in
              </span>
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mine.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-xl border-2 border-ink object-cover" />
                <div className="min-w-0">
                  <p className="truncate font-bold">{mine.title}</p>
                  <p className="truncate text-sm text-white/60">
                    {mine.artist} · from {fmtTime(mine.start_sec)}
                  </p>
                </div>
              </div>
              <p className="text-sm text-white/60">Waiting for everyone else…</p>
              <button
                disabled={busy}
                onClick={changeSong}
                className="key w-fit px-4 py-2 text-sm disabled:opacity-50"
              >
                <Unlock size={14} aria-hidden /> Change my song
              </button>
            </motion.div>
          ) : (
            <motion.div
              key="edit"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="glass flex flex-col gap-4 rounded-3xl p-4"
            >
              {/* Stepped tabs */}
              <div role="tablist" aria-label="Build your story" className="grid grid-cols-3 gap-1.5 rounded-2xl border-2 border-ink bg-surface-2 p-1">
                {STEPS.map((s, i) => {
                  const on = step === s.key;
                  const done = (s.key === "track" && selected) || (s.key === "cut" && selected && step === "look");
                  return (
                    <button
                      key={s.key}
                      role="tab"
                      aria-selected={on}
                      onClick={() => setStep(s.key)}
                      className="relative flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-bold"
                    >
                      {on && (
                        <motion.span
                          layoutId={`${tabsId}-pill`}
                          className="absolute inset-0 rounded-xl border-2 border-ink bg-edge shadow-[0_3px_0_var(--shadow-ink)]"
                          transition={{ type: "spring", bounce: 0.25, duration: 0.4 }}
                        />
                      )}
                      <span className={`relative flex items-center gap-1.5 ${on ? "text-on-edge" : ""}`}>
                        <span className="font-display text-base">{i + 1}</span>
                        {done && !on ? <span aria-label="done">✓</span> : <s.icon size={14} aria-hidden />}
                        {s.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={step}
                  role="tabpanel"
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -24 }}
                  transition={{ type: "spring", bounce: 0, duration: 0.3 }}
                  className="flex min-h-[9.25rem] flex-col gap-3"
                >
                  {step === "track" &&
                    (selected ? (
                      <div className="flex flex-col gap-3">
                        <div className="chip flex items-center gap-3 rounded-2xl p-2.5">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={selected.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-xl border-2 border-ink object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-bold">{selected.title}</p>
                            <p className="truncate text-sm text-white/60">{selected.artist}</p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => setSearchOpen(true)} className="key flex-1 py-2.5 text-sm">
                            <Search size={14} aria-hidden /> Change track
                          </button>
                          <button onClick={() => setStep("cut")} className="key flex-1 py-2.5 text-sm">
                            <Scissors size={14} aria-hidden /> Pick the cut
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => setSearchOpen(true)}
                        data-nopress
                        className="card-hover group flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-ink/60 p-6 text-center hover:border-ink"
                      >
                        <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-ink bg-edge text-on-edge shadow-[0_3px_0_var(--shadow-ink)] transition-transform group-hover:-rotate-12">
                          <Search size={20} aria-hidden />
                        </span>
                        <span className="display text-2xl">Search a song</span>
                        <span className="text-xs text-white/55">Any song, any artist</span>
                      </button>
                    ))}

                  {step === "cut" &&
                    (selected ? (
                      <>
                        <Scrubber
                          duration={selected.durationSec}
                          snippetSec={snippet}
                          startSec={startSec}
                          seed={trackId(selected)}
                          onChange={setStartSec}
                          onCommit={(v) => {
                            setStartSec(v);
                            setPreviewStart(v);
                          }}
                        />
                        {finding ? (
                          <p className="flex items-center gap-1.5 text-xs text-white/55" role="status">
                            <Loader2 size={12} className="animate-spin" aria-hidden />
                            {selected.previewUrl ? "Playing the preview · finding the full song…" : "Finding the full song…"}
                          </p>
                        ) : failed ? (
                          <p className="text-xs text-red-300" role="status">
                            Couldn&apos;t find the full song. Pick another one!
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <EmptyStep onSearch={() => setSearchOpen(true)} text="Pick a track first, then choose its best part." />
                    ))}

                  {step === "look" && (
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="kicker text-white/55">
                          {stickerOn ? "Music sticker" : "Add a music sticker"}
                        </span>
                        <span className="flex items-center gap-3">
                          {stickerOn && stickerMoved && (
                            <button
                              onClick={() => patchLook({ x: null, y: null, scale: 1, rotation: 0 })}
                              className="text-xs font-semibold text-white/60 underline-offset-2 hover:text-white hover:underline"
                            >
                              Reset position
                            </button>
                          )}
                          {stickerOn && (
                            <button
                              onClick={() => patchLook({ sticker: "none" })}
                              className="flex items-center gap-1 text-xs font-semibold text-white/60 underline-offset-2 hover:text-white hover:underline"
                            >
                              <X size={12} aria-hidden /> Remove
                            </button>
                          )}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {STICKER_STYLES.map((o) => (
                          <button
                            key={o.value}
                            onClick={() => patchLook({ sticker: o.value })}
                            aria-pressed={look.sticker === o.value}
                            className="key py-2 text-sm"
                          >
                            {!stickerOn && <Plus size={13} aria-hidden />}
                            {o.label}
                          </button>
                        ))}
                      </div>
                      <span className="kicker mt-1 text-white/55">Filter</span>
                      <div className="flex flex-wrap gap-1.5">
                        {FILTERS.map((f) => (
                          <button
                            key={f.key}
                            onClick={() => patchLook({ filter: f.key })}
                            aria-pressed={look.filter === f.key}
                            className="key rounded-full px-3 py-1 text-xs"
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      {stickerOn && (
                        <p className="text-[0.6875rem] text-white/45">
                          Drag the sticker on the story. Tap it for handles; on a phone, pinch to resize and twist to rotate.
                        </p>
                      )}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {selected && !stickerOn && step !== "look" && (
                <button
                  onClick={() => setStep("look")}
                  className="-mb-1 self-center text-xs font-semibold text-white/55 underline-offset-2 hover:text-white hover:underline"
                >
                  No music sticker yet · add one in Look
                </button>
              )}
              <MagneticButton
                disabled={!selected || busy || autoLocking}
                onClick={() => void lockIn()}
                className="flex items-center justify-center gap-2 rounded-2xl py-3.5 text-xl"
              >
                {busy || autoLocking ? (
                  <Loader2 size={20} className="animate-spin" aria-hidden />
                ) : (
                  <Lock size={20} aria-hidden />
                )}
                {autoLocking ? "Time's up…" : busy && finding ? "Finding song…" : "Lock in"}
              </MagneticButton>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex flex-col gap-2">
          <ReadyDeck players={players} doneIds={lockedIds} hostId={room.host_id} meId={me.id} label="Locked in" />
          {isHost && (
            <button
              onClick={() => run(() => advanceFromSubmission(room))}
              className="key w-fit self-end px-3 py-1.5 text-xs"
            >
              <SkipForward size={12} aria-hidden /> Skip ahead
            </button>
          )}
        </div>
      </section>

      <SongSearchOverlay
        open={searchOpen}
        onClose={closeSearch}
        onPick={pick}
        selectedId={selected ? trackId(selected) : null}
      />
    </div>
  );
}

function EmptyStep({ text, onSearch }: { text: string; onSearch: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line p-5 text-center">
      <p className="text-sm text-white/60">{text}</p>
      <button onClick={onSearch} className="key px-4 py-2 text-sm">
        <Search size={14} aria-hidden /> Search a song
      </button>
    </div>
  );
}
