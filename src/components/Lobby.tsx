"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Link2, Loader2, Maximize2, Play, X } from "lucide-react";
import type { Player, Room, RoomSettings, Vibe } from "@/types/game";
import { kickPlayer, startGame, updateSettings } from "@/lib/actions";
import PlayerList from "./PlayerList";

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { label: string; value: T }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={String(o.value)}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              active
                ? "ig-gradient text-white shadow-lg"
                : "bg-white/10 text-white/70 hover:bg-white/15"
            } ${disabled ? "cursor-default" : ""} ${
              disabled && !active ? "opacity-50" : ""
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold uppercase tracking-widest text-white/50">
        {label}
      </span>
      {children}
    </div>
  );
}

const VIBES: { label: string; value: Vibe }[] = [
  { label: "All Vibes", value: "all" },
  { label: "Late Night City", value: "late-night-city" },
  { label: "Winter Minimal", value: "winter-minimal" },
  { label: "Golden Hour", value: "golden-hour" },
  { label: "Indie Film", value: "indie-film" },
];

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  isHost: boolean;
}

export default function Lobby({ room, me, players, isHost }: Props) {
  const s = room.settings;
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [poolText, setPoolText] = useState(s.customPool.join("\n"));

  const link =
    typeof window !== "undefined" ? `${window.location.origin}/room/${room.code}` : "";

  const copy = async (what: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(what === "code" ? room.code : link);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError("Couldn't copy automatically. Select and copy it manually.");
    }
  };

  const patch = (p: Partial<RoomSettings>) => {
    if (!isHost) return;
    updateSettings(room.code, { ...s, ...p }).catch((e) => setError(String(e.message)));
  };

  const savePool = () => {
    const urls = poolText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l));
    patch({ customPool: urls });
  };

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      await startGame(room);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,380px)_1fr]">
      {/* Left: join info + players */}
      <div className="flex flex-col gap-4">
        <div className="glass rounded-3xl p-5 text-center">
          <p className="text-xs uppercase tracking-widest text-white/50">Room code</p>
          <button
            onClick={() => copy("code")}
            className="ig-text my-1 text-5xl font-black tracking-[0.2em]"
            aria-label="Copy room code"
          >
            {room.code}
          </button>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => copy("code")}
              className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-sm hover:bg-white/20"
            >
              {copied === "code" ? <Check size={14} /> : <Copy size={14} />} Code
            </button>
            <button
              onClick={() => copy("link")}
              className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-sm hover:bg-white/20"
            >
              {copied === "link" ? <Check size={14} /> : <Link2 size={14} />} Invite link
            </button>
          </div>

          <button
            onClick={() => setQrOpen(true)}
            className="group relative mx-auto mt-4 block rounded-2xl bg-white p-3"
            aria-label="Expand QR code"
          >
            <QRCodeSVG value={link || room.code} size={148} />
            <span className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white opacity-0 transition group-hover:opacity-100">
              <Maximize2 size={12} />
            </span>
          </button>
          <p className="mt-2 text-xs text-white/50">Scan to join from a phone</p>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-white/70">
            Players ({players.length})
          </h3>
          <PlayerList
            players={players}
            hostId={room.host_id}
            meId={me.id}
            showReady
            onKick={isHost ? (id) => void kickPlayer(id) : undefined}
          />
        </div>
      </div>

      {/* Right: settings + start */}
      <div className="flex flex-col gap-4">
        <div className="glass flex flex-col gap-5 rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Game settings</h2>
            {!isHost && (
              <span className="text-xs text-white/50">Only the host can change these</span>
            )}
          </div>

          <Row label="Rounds">
            <Segmented
              value={s.rounds}
              disabled={!isHost}
              onChange={(v) => patch({ rounds: v })}
              options={[2, 3, 4, 5].map((n) => ({ label: String(n), value: n }))}
            />
          </Row>

          <Row label="Submission timer">
            <Segmented
              value={s.submitSeconds}
              disabled={!isHost}
              onChange={(v) => patch({ submitSeconds: v })}
              options={[
                { label: "60s", value: 60 },
                { label: "90s", value: 90 },
                { label: "Unlimited", value: 0 },
              ]}
            />
          </Row>

          <Row label="Photo skips per round">
            <Segmented
              value={s.skips}
              disabled={!isHost}
              onChange={(v) => patch({ skips: v })}
              options={[
                { label: "Unlimited", value: -1 },
                { label: "1", value: 1 },
                { label: "2", value: 2 },
                { label: "3", value: 3 },
                { label: "Disabled", value: 0 },
              ]}
            />
          </Row>

          <Row label="Snippet length">
            <Segmented
              value={s.snippetSeconds}
              disabled={!isHost}
              onChange={(v) => patch({ snippetSeconds: v })}
              options={[
                { label: "15s", value: 15 },
                { label: "30s", value: 30 },
              ]}
            />
          </Row>

          <Row label="Image vibe">
            <Segmented
              value={s.vibe}
              disabled={!isHost}
              onChange={(v) => patch({ vibe: v })}
              options={VIBES}
            />
            {s.customPool.length > 0 && (
              <p className="text-xs text-white/50">
                Your custom image pool is on, so it overrides the vibe.
              </p>
            )}
          </Row>

          <details className="rounded-2xl bg-white/5 p-3">
            <summary className="cursor-pointer text-sm font-medium text-white/80">
              Custom image pool{" "}
              {s.customPool.length > 0 && (
                <span className="text-white/50">({s.customPool.length} images)</span>
              )}
            </summary>
            <textarea
              value={poolText}
              disabled={!isHost}
              onChange={(e) => setPoolText(e.target.value)}
              onBlur={savePool}
              rows={4}
              placeholder={"Paste image URLs, one per line\nhttps://..."}
              className="mt-3 w-full rounded-xl bg-black/40 p-3 text-base text-white outline-none placeholder:text-white/30"
            />
            <p className="mt-1 text-xs text-white/40">
              Vertical photos work best. Leave empty to use the automatic feed.
            </p>
          </details>
        </div>

        {error && (
          <p className="rounded-xl bg-red-500/15 px-4 py-2 text-sm text-red-300">{error}</p>
        )}

        {isHost ? (
          <div className="flex flex-col gap-2">
            <button
              onClick={start}
              disabled={starting}
              className="ig-gradient flex items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold shadow-xl transition hover:brightness-110 disabled:opacity-60"
            >
              {starting ? <Loader2 className="animate-spin" /> : <Play fill="white" />}
              Start game
            </button>
            {players.length < 2 && (
              <p className="text-center text-xs text-white/50">
                You need at least 2 players for voting. You can still start alone to test.
              </p>
            )}
          </div>
        ) : (
          <div className="glass rounded-2xl py-4 text-center text-sm text-white/70">
            Waiting for the host to start the game...
          </div>
        )}
      </div>

      <AnimatePresence>
        {qrOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setQrOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur"
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="relative rounded-3xl bg-white p-5"
            >
              <QRCodeSVG value={link || room.code} size={280} />
              <p className="mt-3 text-center text-2xl font-black tracking-[0.25em] text-black">
                {room.code}
              </p>
              <button
                onClick={() => setQrOpen(false)}
                aria-label="Close"
                className="absolute -right-3 -top-3 rounded-full bg-neutral-900 p-2 text-white shadow-lg"
              >
                <X size={16} />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}