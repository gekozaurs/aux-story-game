"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, LogOut, Music2 } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import AmbientBackdrop from "@/components/AmbientBackdrop";
import { useRoom } from "@/hooks/useRoom";
import { useHostAutomation } from "@/hooks/useHostAutomation";
import { useHostFailover } from "@/hooks/useHostFailover";
import { useAudioUnlock } from "@/hooks/useAudioUnlock";
import { joinRoom, leaveRoom, setPlayerActive } from "@/lib/actions";
import { nameKey, playerKey } from "@/lib/utils";
import Lobby from "@/components/Lobby";
import SubmissionPhase from "@/components/Submission";
import Voting from "@/components/Voting";
import RoundResults from "@/components/RoundResults";
import GameOver from "@/components/GameOver";
import VinylCursor from "@/components/game/VinylCursor";
import RoomBackdrop from "@/components/game/RoomBackdrop";
import PhaseWipe from "@/components/game/PhaseWipe";
import MagneticButton from "@/components/game/MagneticButton";
import RoomChat from "@/components/RoomChat";

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="room-safe screen-in isolate flex min-h-dvh flex-col items-center justify-center gap-4 overflow-x-clip px-6 text-center">
      <RoomBackdrop />
      <VinylCursor />
      {children}
    </main>
  );
}

function JoinGate({
  code,
  storedId,
  onJoined,
}: {
  code: string;
  storedId: string | null;
  onJoined: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(() =>
    typeof window === "undefined" ? "" : localStorage.getItem(nameKey) ?? ""
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) {
      setError("Enter a display name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { playerId } = await joinRoom(code, name, storedId ?? undefined);
      localStorage.setItem(nameKey, name.trim());
      localStorage.setItem(playerKey(code), playerId);
      await onJoined(playerId);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Centered>
      <div className="glass flex w-full max-w-sm flex-col gap-4 rounded-3xl p-6">
        <span className="stamp mx-auto">Joining room</span>
        <p className="display display-skew print-shadow text-6xl tracking-[0.12em] tabular-nums">{code}</p>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
          maxLength={16}
          placeholder="Your display name"
          autoFocus
          className="game-input px-4 py-3.5 text-center"
        />
        <MagneticButton
          onClick={submit}
          disabled={busy}
          className="flex items-center justify-center gap-2 rounded-2xl py-3.5 text-xl"
        >
          {busy && <Loader2 size={18} className="animate-spin" />}
          Join game
        </MagneticButton>
        {error && <p className="text-sm text-red-300">{error}</p>}
      </div>
    </Centered>
  );
}

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code ?? "").toUpperCase();
  const router = useRouter();
  const [meId, setMeId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : localStorage.getItem(playerKey(code))
  );
  const {
    room,
    players,
    submissions,
    ratings,
    boards,
    images,
    loading,
    notFound,
    refresh,
    optimistic,
  } = useRoom(code, meId);
  const [wasIn, setWasIn] = useState(false);
  // First tap / key anywhere in the room unlocks sound on phones
  useAudioUnlock();

  const me = players.find((p) => p.id === meId) ?? null;
  if (me && !wasIn) setWasIn(true);
  const isHost = Boolean(room && me && room.host_id === me.id);

  const online = useHostFailover({ code, room, players, meId, enabled: Boolean(me) });
  useHostAutomation({
    room,
    players,
    submissions,
    ratings,
    boards,
    online,
    enabled: isHost,
  });

  // Back after closing the tab or dropping offline: pick up where you left off
  const leaving = useRef(false);
  const meInactive = Boolean(me && !me.active);
  useEffect(() => {
    if (!meInactive || !meId || leaving.current) return;
    setPlayerActive(meId, true).catch(() => {});
  }, [meInactive, meId]);

  const leave = async () => {
    if (!meId || !room) return;
    if (!window.confirm("Leave this room? You can rejoin later with the same code.")) return;
    leaving.current = true;
    try {
      await leaveRoom(room, meId, players);
    } catch {
      /* leaving anyway */
    }
    // The player id stays in localStorage so rejoining restores your progress
    router.push("/");
  };

  if (notFound) {
    return (
      <Centered>
        <h1 className="display display-skew text-4xl">Room not found</h1>
        <p className="text-white/60">
          The code <span className="font-mono">{code}</span> doesn&apos;t exist or the room was closed.
        </p>
        <Link href="/" className="btn-primary rounded-2xl px-6 py-3 text-lg">
          Back home
        </Link>
      </Centered>
    );
  }

  if (loading || !room) return <RoomSkeleton code={code} />;

  if (!me) {
    if (wasIn && players.length > 0) {
      return (
        <Centered>
          <h1 className="display display-skew text-4xl">You were removed from the room</h1>
          <p className="text-white/60">The host kicked you out.</p>
          <Link href="/" className="btn-primary rounded-2xl px-6 py-3 font-semibold">
            Back home
          </Link>
        </Centered>
      );
    }
    return (
      <JoinGate
        code={code}
        storedId={meId}
        onJoined={async (id) => {
          await refresh();
          setMeId(id);
        }}
      />
    );
  }

  // Blurred photo glow behind the layout on desktop while a story is on screen
  const ambient =
    room.phase === "SUBMISSION" || room.phase === "VOTING" || room.phase === "ROUND_RESULTS"
      ? room.phase === "VOTING"
        ? submissions.find((s) => s.id === room.story_order[room.current_story_index])?.image_url ??
          room.image_url
        : room.image_url
      : null;

  return (
    // overflow-x: clip (not hidden) so the sticky header keeps working while
    // sliding cards / wide rows can never scroll the page sideways on phones
    <main className="room-safe screen-in isolate min-h-dvh overflow-x-clip">
      <AmbientBackdrop url={ambient} />
      <RoomBackdrop />
      <VinylCursor />
      <PhaseWipe phase={room.phase} round={room.round} rounds={room.settings.rounds} />
      <header className="glass-bar sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-[var(--room-w)] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <div className="vinyl-spin flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink bg-[repeating-radial-gradient(circle,#121110_0_1.5px,#24211f_1.5px_3px)]">
              <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-edge text-on-edge">
                <Music2 size={8} aria-hidden />
              </span>
            </div>
            <span className="display display-skew text-xl">Aux Stories</span>
          </div>
          <div className="flex items-center gap-2">
            {room.phase !== "LOBBY" && (
              <span className="stamp text-sm tracking-[0.14em] tabular-nums">{room.code}</span>
            )}
            <ThemeToggle />
            <button
              onClick={leave}
              aria-label="Leave room"
              className="key h-9 w-9 rounded-full p-0"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <div className="relative mx-auto max-w-[var(--room-w)] px-4 pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6">
      {/* Whole-screen swaps go one after the other: two tall, different screens
          overlapping mid-crossfade reads as broken. The exit is kept very short
          (120ms) so the new screen is never left waiting. */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${room.phase}-${room.round}-${room.phase === "VOTING" ? "" : room.image_url}`}
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12, transition: { duration: 0.14, ease: "easeIn" } }}
          transition={{ type: "spring", bounce: 0.15, duration: 0.55, delay: 0.12 }}
          className="w-full"
        >
          {room.phase === "LOBBY" && (
            <Lobby
              room={room}
              me={me}
              players={players}
              boards={boards}
              images={images}
              isHost={isHost}
              optimistic={optimistic}
            />
          )}
          {room.phase === "SUBMISSION" && (
            <SubmissionPhase
              room={room}
              me={me}
              players={players}
              submissions={submissions}
              isHost={isHost}
            />
          )}
          {room.phase === "VOTING" && (
            <Voting
              room={room}
              me={me}
              players={players}
              submissions={submissions}
              ratings={ratings}
              isHost={isHost}
            />
          )}
          {room.phase === "ROUND_RESULTS" && (
            <RoundResults
              room={room}
              me={me}
              players={players}
              submissions={submissions}
              ratings={ratings}
              boards={boards}
              isHost={isHost}
            />
          )}
          {room.phase === "GAME_OVER" && (
            <GameOver
              room={room}
              me={me}
              players={players}
              submissions={submissions}
              ratings={ratings}
              isHost={isHost}
            />
          )}
        </motion.div>
      </AnimatePresence>
      </div>
      {/* Outside the phase screens: one channel + history for the whole game */}
      <RoomChat code={room.code} me={me} players={players} lift={room.phase === "LOBBY"} />
    </main>
  );
}

/** Skeleton of the room while it connects (same layout = no jump when it loads) */
function RoomSkeleton({ code }: { code: string }) {
  return (
    <main className="room-safe screen-in mx-auto min-h-dvh max-w-[var(--lobby-w)] overflow-x-clip px-4 pt-20" aria-busy="true" aria-label={`Connecting to room ${code}`}>
      <div className="flex items-center gap-6">
        <div className="skeleton h-20 w-20 rounded-full sm:h-24 sm:w-24" />
        <div className="flex flex-1 flex-col gap-3">
          <div className="skeleton h-7 w-40 rounded-lg" />
          <div className="skeleton h-4 w-56 rounded-lg" />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-9 rounded-xl" />
        ))}
      </div>
      <div className="mt-6 flex gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-16 w-16 rounded-full" />
        ))}
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="skeleton h-80 rounded-3xl" />
        <div className="skeleton h-80 rounded-3xl" />
      </div>
      <p className="sr-only">Connecting to room {code}…</p>
    </main>
  );
}
