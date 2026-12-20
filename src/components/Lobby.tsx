"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Link2, Loader2, Maximize2, Play, Plus, Trash2, X } from "lucide-react";
import {
  MAX_BOARDS,
  type Player,
  type Room,
  type RoomBoard,
  type RoomSettings,
  type Vibe,
} from "@/types/game";
import {
  addBoard,
  kickPlayer,
  removeBoard,
  setBoardEnabled,
  startGame,
  updateSettings,
} from "@/lib/actions";
import { activeBoards } from "@/lib/pinterest";
import PlayerList from "./PlayerList";

/** Shared Pinterest boards: anyone in the lobby can add (max 5) and tick them on/off */
function BoardsPanel({
  room,
  me,
  players,
  boards,
  isHost,
}: {
  room: Room;
  me: Player;
  players: Player[];
  boards: RoomBoard[];
  isHost: boolean;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = new Set(activeBoards(boards, players).map((b) => b.id));
  const full = boards.length >= MAX_BOARDS;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      await addBoard(room.code, me.id, url);
      setUrl("");
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-widest text-white/50">
          Pinterest boards
        </span>
        <span className="text-xs tabular-nums text-white/50">
          {boards.length} / {MAX_BOARDS}
        </span>
      </div>

      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && url.trim() && !full && void add()}
          disabled={busy || full}
          placeholder={full ? "Board limit reached" : "pinterest.com/user/board/"}
          className="min-w-0 flex-1 rounded-xl bg-black/40 px-3 py-2.5 text-base outline-none placeholder:text-white/30 focus:ring-1 focus:ring-white/30 disabled:opacity-50"
        />
        <button
          onClick={add}
          disabled={busy || full || !url.trim()}
          className="flex items-center gap-1 rounded-xl bg-white/10 px-3 text-sm font-medium hover:bg-white/20 disabled:opacity-40"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add
        </button>
      </div>

      {boards.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {boards.map((b) => {
            const owner = players.find((p) => p.id === b.added_by);
            const ownerGone = !owner || !owner.active;
            return (
              <li
                key={b.id}
                className={`flex items-center gap-2.5 rounded-xl bg-white/5 px-3 py-2 ${
                  live.has(b.id) ? "ring-1 ring-pink-400/50" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={b.enabled}
                  disabled={ownerGone}
                  onChange={(e) => void run(() => setBoardEnabled(b.id, e.target.checked))}
                  className="h-4 w-4 shrink-0 accent-pink-500"
                  aria-label={`Use ${b.label}`}
                />
                <div className="min-w-0 flex-1">
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-sm font-medium hover:underline"
                  >
                    {b.label}
                  </a>
                  <p className="truncate text-[11px] text-white/45">
                    {ownerGone
                      ? "Owner left, so this board is not used"
                      : `Added by ${owner.id === me.id ? "you" : owner.name}`}
                    {live.has(b.id) && <span className="text-pink-300"> · in use</span>}
                  </p>
                </div>
                {(b.added_by === me.id || isHost) && (
                  <button
                    onClick={() => void run(() => removeBoard(b.id))}
                    aria-label={`Remove ${b.label}`}
                    className="rounded-full p-1.5 text-white/40 transition hover:bg-red-500/20 hover:text-red-300"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs text-white/40">
        Pins from every ticked board are pooled together and replace the default photos.
        Untick them all to go back to the default vibes.
      </p>
      {error && <p className="text-xs text-red-300">{error}</p>}
    </div>
  );
}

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
  boards: RoomBoard[];
  isHost: boolean;
}

export default function Lobby({ room, me, players, boards, isHost }: Props) {
  const s = room.settings;
  const boardsOn = activeBoards(boards, players).length > 0;
  const activeCount = players.filter((p) => p.active).length;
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
      await startGame(room, boards, players);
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
            Players ({activeCount})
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
              <span className="text-xs text-white/50">
                Only the host can change these (anyone can add boards)
              </span>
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

          <Row label="Anonymous mode">
            <Segmented
              value={s.anonymous ? "on" : "off"}
              disabled={!isHost}
              onChange={(v) => patch({ anonymous: v === "on" })}
              options={[
                { label: "Off", value: "off" },
                { label: "On", value: "on" },
              ]}
            />
            <p className="text-xs text-white/40">
              Hide who made each story until the final reveal.
            </p>
          </Row>

          <Row label="Image vibe">
            <div className={boardsOn ? "pointer-events-none opacity-40 grayscale" : ""}>
              <Segmented
                value={s.vibe}
                disabled={!isHost || boardsOn}
                onChange={(v) => patch({ vibe: v })}
                options={VIBES}
              />
            </div>
            {boardsOn ? (
              <p className="text-xs text-pink-300/80">
                Custom Pinterest boards are on, so the vibes are turned off.
              </p>
            ) : (
              s.customPool.length > 0 && (
                <p className="text-xs text-white/50">
                  Your custom image pool is on, so it overrides the vibe.
                </p>
              )
            )}
          </Row>

          <BoardsPanel room={room} me={me} players={players} boards={boards} isHost={isHost} />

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
            {activeCount < 2 && (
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