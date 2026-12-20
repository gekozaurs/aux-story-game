"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Copy, Crown, Link2, Loader2, Play, Plus, QrCode, Trash2, X } from "lucide-react";
import {
  MAX_BOARDS,
  type ImageSources,
  type Player,
  type Room,
  type RoomBoard,
  type RoomImage,
  type RoomSettings,
  type Vibe,
} from "@/types/game";
import {
  addBoard,
  kickPlayer,
  removeBoard,
  roomImageCount,
  setBoardEnabled,
  setImageSource,
  startGame,
  updateSettings,
} from "@/lib/actions";
import { activeBoards } from "@/lib/pinterest";
import { initials } from "@/lib/utils";
import type { Optimistic } from "@/hooks/useRoom";
import CustomImagesPanel from "./CustomImagesPanel";

/* ------------------------------------------------------------------ */
/*  Small building blocks                                              */
/* ------------------------------------------------------------------ */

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
    <div className="flex flex-wrap gap-1.5" role="radiogroup">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={String(o.value)}
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => !active && onChange(o.value)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${
              active ? "bg-white text-black" : "bg-white/[0.06] text-white/75 hover:bg-white/[0.1]"
            } ${disabled ? "cursor-default" : ""} ${disabled && !active ? "opacity-50" : ""}`}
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
      <span className="text-[13px] font-medium text-white/55">
        {label}
      </span>
      {children}
    </div>
  );
}

function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="glass flex flex-col gap-5 rounded-3xl p-5">
      <header>
        <h2 className="display text-lg tracking-wide">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-white/50">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

const VIBES: { label: string; value: Vibe }[] = [
  { label: "All Vibes", value: "all" },
  { label: "Late Night City", value: "late-night-city" },
  { label: "Winter Minimal", value: "winter-minimal" },
  { label: "Golden Hour", value: "golden-hour" },
  { label: "Indie Film", value: "indie-film" },
];

/* ------------------------------------------------------------------ */
/*  Profile header (Instagram profile style)                           */
/* ------------------------------------------------------------------ */

const ProfileHeader = memo(function ProfileHeader({
  code,
  playerCount,
  rounds,
  snippet,
  onQr,
}: {
  code: string;
  playerCount: number;
  rounds: number;
  snippet: number;
  onQr: () => void;
}) {
  const copy = useCallback(
    async (what: "code" | "link") => {
      const text = what === "code" ? code : `${window.location.origin}/room/${code}`;
      try {
        await navigator.clipboard.writeText(text);
        toast.success(what === "code" ? `Room code ${code} copied` : "Invite link copied", {
          id: "copy", // tapping again updates the toast instead of stacking
        });
      } catch {
        toast.error("Couldn't copy automatically. Select the code and copy it manually.", { id: "copy" });
      }
    },
    [code]
  );

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-5 sm:gap-8">
        <button onClick={onQr} aria-label="Show QR code" className="story-ring shrink-0">
          <span className="flex h-20 w-20 items-center justify-center rounded-full border-[3px] border-[var(--bg)] bg-surface sm:h-24 sm:w-24">
            <QrCode size={30} className="text-white/80" />
          </span>
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <button
            onClick={() => void copy("code")}
            className="flex w-fit items-center gap-2 text-left"
            aria-label="Copy room code"
          >
            <span className="display display-skew print-shadow text-4xl tracking-[0.08em] tabular-nums sm:text-5xl">{code}</span>
            <Copy size={15} className="text-white/45" />
          </button>
          <dl className="flex gap-6 text-sm">
            {[
              [playerCount, playerCount === 1 ? "player" : "players"],
              [rounds, "rounds"],
              [`${snippet}s`, "snippets"],
            ].map(([n, l]) => (
              <div key={String(l)} className="flex flex-col leading-tight sm:flex-row sm:gap-1">
                <dt className="order-2 text-white/55">{l}</dt>
                <dd className="order-1 font-semibold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Copy code", icon: Copy, on: () => void copy("code") },
          { label: "Invite link", icon: Link2, on: () => void copy("link") },
          { label: "QR code", icon: QrCode, on: onQr },
        ].map((b) => (
          <button
            key={b.label}
            onClick={b.on}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-line py-2 text-sm font-medium hover:bg-white/[0.06]"
          >
            <b.icon size={14} /> {b.label}
          </button>
        ))}
      </div>
    </section>
  );
});

/* ------------------------------------------------------------------ */
/*  Players as story bubbles                                           */
/* ------------------------------------------------------------------ */

const PlayerStrip = memo(function PlayerStrip({
  players,
  hostId,
  meId,
  onKick,
}: {
  players: Player[];
  hostId: string;
  meId: string;
  onKick?: (p: Player) => void;
}) {
  return (
    <section aria-label="Players" className="no-scrollbar -mx-4 overflow-x-auto px-4">
      <ul className="flex gap-4 pb-1">
        <AnimatePresence initial={false}>
          {players.map((p) => (
            <motion.li
              key={p.id}
              layout
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: p.active ? 1 : 0.45, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="relative flex w-[68px] shrink-0 flex-col items-center gap-1.5"
            >
              <div className={p.active ? "story-ring" : "story-ring-off"}>
                <div
                  className="on-color flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-[var(--bg)] text-base font-bold text-white"
                  style={{ background: p.color }}
                >
                  {initials(p.name)}
                </div>
              </div>
              {p.id === hostId && (
                <span className="absolute left-0 top-0 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface">
                  <Crown size={11} className="text-yellow-300" />
                </span>
              )}
              {onKick && p.id !== meId && (
                <button
                  onClick={() => onKick(p)}
                  aria-label={`Remove ${p.name}`}
                  className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-white/60 hover:text-red-300"
                >
                  <X size={11} />
                </button>
              )}
              <span className="w-full truncate text-center text-xs">
                {p.id === meId ? "You" : p.name}
              </span>
              {!p.active && (
                <span className="-mt-1 text-[10px] uppercase tracking-wide text-white/50">away</span>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
});

/* ------------------------------------------------------------------ */
/*  Game settings (host)                                               */
/* ------------------------------------------------------------------ */

const SettingsCard = memo(function SettingsCard({
  settings,
  isHost,
  onPatch,
}: {
  settings: RoomSettings;
  isHost: boolean;
  onPatch: (p: Partial<RoomSettings>) => void;
}) {
  const s = settings;
  return (
    <Card title="Game settings" subtitle={isHost ? undefined : "Only the host can change these"}>
      <Row label="Rounds">
        <Segmented
          value={s.rounds}
          disabled={!isHost}
          onChange={(v) => onPatch({ rounds: v })}
          options={[2, 3, 4, 5].map((n) => ({ label: String(n), value: n }))}
        />
      </Row>
      <Row label="Submission timer">
        <Segmented
          value={s.submitSeconds}
          disabled={!isHost}
          onChange={(v) => onPatch({ submitSeconds: v })}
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
          onChange={(v) => onPatch({ skips: v })}
          options={[
            { label: "Unlimited", value: -1 },
            { label: "1", value: 1 },
            { label: "2", value: 2 },
            { label: "3", value: 3 },
            { label: "Off", value: 0 },
          ]}
        />
      </Row>
      <Row label="Snippet length">
        <Segmented
          value={s.snippetSeconds}
          disabled={!isHost}
          onChange={(v) => onPatch({ snippetSeconds: v })}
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
          onChange={(v) => onPatch({ anonymous: v === "on" })}
          options={[
            { label: "Off", value: "off" },
            { label: "On", value: "on" },
          ]}
        />
        <p className="text-xs text-white/45">Hide who made each story until the final reveal.</p>
      </Row>
    </Card>
  );
});

/* ------------------------------------------------------------------ */
/*  Pinterest boards (shared)                                          */
/* ------------------------------------------------------------------ */

const BoardsPanel = memo(function BoardsPanel({
  code,
  meId,
  players,
  boards,
  isHost,
  optimistic,
}: {
  code: string;
  meId: string;
  players: Player[];
  boards: RoomBoard[];
  isHost: boolean;
  optimistic: Optimistic;
}) {
  const [url, setUrl] = useState("");
  const [adding, setAdding] = useState(false);
  const live = useMemo(() => new Set(activeBoards(boards, players).map((b) => b.id)), [boards, players]);
  const full = boards.length >= MAX_BOARDS;

  const add = async () => {
    if (!url.trim() || full) return;
    setAdding(true);
    // No row to show until the server assigns an id; optimistic() re-syncs right after
    const ok = await optimistic("boards", (list) => list, () => addBoard(code, meId, url));
    if (ok) {
      setUrl("");
      toast.success("Board added to the pool", { id: "board" });
    }
    setAdding(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-white/55">
          Pinterest boards
        </span>
        <span className="text-xs tabular-nums text-white/50">
          {boards.length}/{MAX_BOARDS}
        </span>
      </div>

      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void add()}
          disabled={adding || full}
          placeholder={full ? "Board limit reached" : "pinterest.com/user/board/"}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-base outline-none placeholder:text-white/35 focus:border-white/30 disabled:opacity-50 sm:text-sm"
        />
        <button
          onClick={() => void add()}
          disabled={adding || full || !url.trim()}
          className="flex items-center gap-1 rounded-xl bg-white/[0.08] px-3 text-sm font-semibold hover:bg-white/[0.13] disabled:opacity-40"
        >
          {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add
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
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 ${
                  live.has(b.id) ? "border-pink-400/40 bg-pink-500/[0.06]" : "border-line bg-white/[0.03]"
                }`}
              >
                <input
                  type="checkbox"
                  checked={b.enabled}
                  disabled={ownerGone}
                  onChange={(e) => {
                    const on = e.target.checked;
                    void optimistic(
                      "boards",
                      (list) => list.map((x) => (x.id === b.id ? { ...x, enabled: on } : x)),
                      () => setBoardEnabled(b.id, on)
                    );
                  }}
                  className="h-4 w-4 shrink-0 accent-pink-500"
                  aria-label={`Use ${b.label}`}
                />
                <div className="min-w-0 flex-1">
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-sm font-medium hover:underline"
                    title={b.label}
                  >
                    {b.label}
                  </a>
                  <p className="truncate text-[11px] text-white/45">
                    {ownerGone
                      ? "Owner left, so this board isn't used"
                      : `Added by ${owner.id === meId ? "you" : owner.name}`}
                    {live.has(b.id) && <span className="text-pink-300"> · in use</span>}
                  </p>
                </div>
                {(b.added_by === meId || isHost) && (
                  <button
                    onClick={() =>
                      void optimistic(
                        "boards",
                        (list) => list.filter((x) => x.id !== b.id),
                        () => removeBoard(b.id)
                      )
                    }
                    aria-label={`Remove ${b.label}`}
                    className="rounded-full p-1.5 text-white/40 hover:bg-red-500/15 hover:text-red-300"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/*  Photos card: sources + vibe + boards + my custom images            */
/* ------------------------------------------------------------------ */

const PhotosCard = memo(function PhotosCard({
  room,
  me,
  players,
  boards,
  images,
  isHost,
  optimistic,
}: {
  room: Room;
  me: Player;
  players: Player[];
  boards: RoomBoard[];
  images: RoomImage[];
  isHost: boolean;
  optimistic: Optimistic;
}) {
  const src = room.image_sources;
  const liveBoards = useMemo(() => activeBoards(boards, players).length, [boards, players]);
  const [roomTotal, setRoomTotal] = useState<number | null>(null);

  // Room-wide custom image count (no URLs: other players' images stay private)
  const myCount = images.length;
  useEffect(() => {
    let alive = true;
    const load = () => roomImageCount(room.code).then((n) => alive && setRoomTotal(n));
    void load();
    const id = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [room.code, myCount]);

  const toggle = useCallback(
    (key: keyof ImageSources, on: boolean) =>
      void optimistic(
        "room",
        (r) => (r ? { ...r, image_sources: { ...r.image_sources, [key]: on } } : r),
        () => setImageSource(room.code, key, on)
      ),
    [optimistic, room.code]
  );

  const patchVibe = useCallback(
    (v: Vibe) =>
      void optimistic(
        "room",
        (r) => (r ? { ...r, settings: { ...r.settings, vibe: v } } : r),
        () => updateSettings(room.code, { ...room.settings, vibe: v })
      ),
    [optimistic, room.code, room.settings]
  );

  const customTotal = roomTotal ?? myCount;
  const willUse = (src.boards && liveBoards > 0) || (src.custom && customTotal > 0);
  const defaultsUsed = src.default || !willUse;

  const sources = [
    { key: "default", label: "Default images", note: "Vibe feed" },
    {
      key: "boards",
      label: "Pinterest boards",
      note: `${liveBoards} in use`,
    },
    {
      key: "custom",
      label: "Custom images",
      note: `you ${myCount} · room ${customTotal}`,
    },
  ] as const;

  return (
    <Card title="Photos" subtitle="Anyone can pick sources. Ticked sources are pooled together.">
      <div className="grid gap-1.5">
        {sources.map((o) => (
          <label
            key={o.key}
            className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 ${
              src[o.key] ? "border-white/20 bg-white/[0.06]" : "border-line hover:bg-white/[0.03]"
            }`}
          >
            <input
              type="checkbox"
              checked={src[o.key]}
              onChange={(e) => toggle(o.key, e.target.checked)}
              className="h-4 w-4 accent-pink-500"
            />
            <span className="flex-1 text-sm font-medium">{o.label}</span>
            <span className="text-xs tabular-nums text-white/45">{o.note}</span>
          </label>
        ))}
        {!src.default && !willUse && (
          <p className="px-1 text-xs text-amber-200">
            Nothing ticked has images yet, so default images will be used.
          </p>
        )}
      </div>

      <Row label="Image vibe">
        <div className={defaultsUsed ? "" : "pointer-events-none opacity-40 grayscale"}>
          <Segmented
            value={room.settings.vibe}
            disabled={!isHost || !defaultsUsed}
            onChange={patchVibe}
            options={VIBES}
          />
        </div>
      </Row>

      <BoardsPanel
        code={room.code}
        meId={me.id}
        players={players}
        boards={boards}
        isHost={isHost}
        optimistic={optimistic}
      />

      <CustomImagesPanel room={room} me={me} images={images} optimistic={optimistic} />
    </Card>
  );
});

/* ------------------------------------------------------------------ */
/*  Lobby                                                              */
/* ------------------------------------------------------------------ */

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  boards: RoomBoard[];
  /** Only MY custom images (others are private) */
  images: RoomImage[];
  isHost: boolean;
  optimistic: Optimistic;
}

export default function Lobby({ room, me, players, boards, images, isHost, optimistic }: Props) {
  const [qrOpen, setQrOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const activeCount = useMemo(() => players.filter((p) => p.active).length, [players]);

  const onPatch = useCallback(
    (p: Partial<RoomSettings>) => {
      if (!isHost) return;
      void optimistic(
        "room",
        (r) => (r ? { ...r, settings: { ...r.settings, ...p } } : r),
        () => updateSettings(room.code, { ...room.settings, ...p })
      );
    },
    [isHost, optimistic, room.code, room.settings]
  );

  const onKick = useCallback(
    (p: Player) =>
      void optimistic(
        "players",
        (list) => list.filter((x) => x.id !== p.id),
        () => kickPlayer(p.id),
        `Couldn't remove ${p.name}`
      ),
    [optimistic]
  );

  const openQr = useCallback(() => setQrOpen(true), []);

  const start = async () => {
    setStarting(true);
    try {
      await startGame(room, { boards, players });
    } catch (e) {
      toast.error((e as Error).message);
      setStarting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 pb-28 md:pb-4">
      <ProfileHeader
        code={room.code}
        playerCount={activeCount}
        rounds={room.settings.rounds}
        snippet={room.settings.snippetSeconds}
        onQr={openQr}
      />

      <PlayerStrip
        players={players}
        hostId={room.host_id}
        meId={me.id}
        onKick={isHost ? onKick : undefined}
      />

      <div className="h-px bg-[var(--line)]" />

      <div className="grid items-start gap-4 md:grid-cols-2">
        <SettingsCard settings={room.settings} isHost={isHost} onPatch={onPatch} />
        <PhotosCard
          room={room}
          me={me}
          players={players}
          boards={boards}
          images={images}
          isHost={isHost}
          optimistic={optimistic}
        />
      </div>

      {/* Start: a sticky glass bar on phones, inline on desktop */}
      <div className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:static md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <div className="mx-auto max-w-4xl">
          {isHost ? (
            <>
              <button
                onClick={start}
                disabled={starting}
                className="btn-primary flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold disabled:opacity-60 md:py-4 md:text-lg"
              >
                {starting ? <Loader2 className="animate-spin" /> : <Play fill="currentColor" size={16} aria-hidden />}
                Start game
              </button>
              {activeCount < 2 && (
                <p className="mt-1.5 text-center text-xs text-white/50">
                  You need 2+ players to rate stories. You can still start alone to test.
                </p>
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-line py-3.5 text-center text-sm text-white/65">
              Waiting for the host to start the game…
            </div>
          )}
        </div>
      </div>

      <QrSheet open={qrOpen} code={room.code} onClose={() => setQrOpen(false)} />
    </div>
  );
}

/** QR code: a bottom sheet on phones, a centered card on desktop */
const QrSheet = memo(function QrSheet({
  open,
  code,
  onClose,
}: {
  open: boolean;
  code: string;
  onClose: () => void;
}) {
  const link = typeof window !== "undefined" ? `${window.location.origin}/room/${code}` : code;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: "none" }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/70 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Room QR code"
        >
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", bounce: 0, duration: 0.45 }}
            // Swipe down to dismiss: distance OR a quick flick; otherwise it springs back
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.08, bottom: 1 }}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 500) onClose();
            }}
            onClick={(e) => e.stopPropagation()}
            style={{ touchAction: "none" }}
            className="w-full max-w-sm cursor-grab rounded-t-[28px] active:cursor-grabbing border border-line bg-surface p-6 pb-[max(24px,env(safe-area-inset-bottom))] sm:rounded-[28px]"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="on-color mx-auto w-fit rounded-2xl bg-white p-4">
              <QRCodeSVG value={link} size={232} />
            </div>
            <p className="mt-4 text-center text-2xl font-black tracking-[0.25em]">{code}</p>
            <p className="mt-1 text-center text-sm text-white/55">Scan to join from a phone</p>
            <button
              onClick={onClose}
              className="mt-5 w-full rounded-xl bg-white/[0.08] py-3 text-sm font-semibold hover:bg-white/[0.13]"
            >
              Done
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
