"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, LogOut, Music2 } from "lucide-react";
import { useRoom } from "@/hooks/useRoom";
import { useHostAutomation } from "@/hooks/useHostAutomation";
import { useHostFailover } from "@/hooks/useHostFailover";
import { joinRoom, leaveRoom, setPlayerActive } from "@/lib/actions";
import { nameKey, playerKey } from "@/lib/utils";
import Lobby from "@/components/Lobby";
import SubmissionPhase from "@/components/Submission";
import Voting from "@/components/Voting";
import RoundResults from "@/components/RoundResults";
import GameOver from "@/components/GameOver";

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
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
        <p className="text-xs uppercase tracking-widest text-white/50">Joining room</p>
        <p className="ig-text text-4xl font-black tracking-[0.2em]">{code}</p>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
          maxLength={16}
          placeholder="Your display name"
          autoFocus
          className="w-full rounded-2xl bg-black/40 px-4 py-3.5 text-center text-base outline-none placeholder:text-white/30 focus:ring-1 focus:ring-white/30"
        />
        <button
          onClick={submit}
          disabled={busy}
          className="ig-gradient flex items-center justify-center gap-2 rounded-2xl py-3.5 font-bold shadow-xl disabled:opacity-60"
        >
          {busy && <Loader2 size={18} className="animate-spin" />}
          Join game
        </button>
        {error && <p className="text-sm text-red-300">{error}</p>}
      </div>
    </Centered>
  );
}

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code ?? "").toUpperCase();
  const router = useRouter();
  const { room, players, submissions, ratings, boards, loading, notFound, refresh } =
    useRoom(code);

  const [meId, setMeId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : localStorage.getItem(playerKey(code))
  );
  const [wasIn, setWasIn] = useState(false);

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
        <h1 className="text-2xl font-bold">Room not found</h1>
        <p className="text-white/60">
          The code <span className="font-mono">{code}</span> doesn&apos;t exist or the room was closed.
        </p>
        <Link href="/" className="ig-gradient rounded-2xl px-6 py-3 font-bold">
          Back home
        </Link>
      </Centered>
    );
  }

  if (loading || !room) {
    return (
      <Centered>
        <Loader2 className="animate-spin text-white/50" />
        <p className="text-sm text-white/50">Connecting to room {code}...</p>
      </Centered>
    );
  }

  if (!me) {
    if (wasIn && players.length > 0) {
      return (
        <Centered>
          <h1 className="text-2xl font-bold">You were removed from the room</h1>
          <p className="text-white/60">The host kicked you out.</p>
          <Link href="/" className="ig-gradient rounded-2xl px-6 py-3 font-bold">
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

  return (
    <main className="mx-auto min-h-dvh max-w-5xl px-4 pb-12">
      <header className="flex items-center justify-between py-4">
        <div className="flex items-center gap-2">
          <div className="ig-gradient flex h-8 w-8 items-center justify-center rounded-xl">
            <Music2 size={16} />
          </div>
          <span className="font-bold tracking-tight">Aux Stories</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="glass rounded-full px-3 py-1.5 font-mono text-sm tracking-widest">
            {room.code}
          </span>
          <button
            onClick={leave}
            aria-label="Leave room"
            className="glass rounded-full p-2 text-white/60 transition hover:text-white"
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <AnimatePresence mode="wait">
        <motion.div
          key={`${room.phase}-${room.round}-${room.phase === "VOTING" ? "" : room.image_url}`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          {room.phase === "LOBBY" && (
            <Lobby room={room} me={me} players={players} boards={boards} isHost={isHost} />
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
    </main>
  );
}