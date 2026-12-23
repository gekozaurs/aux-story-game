"use client";

import { memo, useCallback, useEffect, useId, useMemo, useState } from "react";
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
import SavedBoards, { SaveBoardButton } from "./SavedBoards";
import MagneticButton from "./game/MagneticButton";
import StickerFlood from "./game/StickerFlood";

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
  // One sliding pill per group (unique layoutId), spring with a little give
  const id = useId();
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
            className={`relative rounded-full border-2 px-3.5 py-1.5 text-sm font-bold ${
              active ? "border-transparent text-on-edge" : "border-line text-white/75 hover:border-ink hover:text-white"
            } ${disabled ? "cursor-default" : ""} ${disabled && !active ? "opacity-50" : ""}`}
          >
            {active && (
              <motion.span
                layoutId={`${id}-pill`}
                className="absolute -inset-[2px] rounded-full border-2 border-ink bg-edge shadow-[0_2px_0_var(--shadow-ink)]"
                transition={{ type: "spring", bounce: 0.3, duration: 0.4 }}
              />
            )}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="kicker text-white/55">{label}</span>
      {children}
    </div>
  );
}

function Card({
  title,
  subtitle,
  index,
  children,
}: {
  title: string;
  subtitle?: string;
  index: number;
  children: React.ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 28, rotate: index % 2 ? 1.2 : -1.2 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ type: "spring", bounce: 0.25, duration: 0.6, delay: 0.25 + index * 0.08 }}
      className="glass relative flex flex-col gap-5 rounded-3xl p-5 sm:p-6"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="display display-skew text-3xl">{title}</h2>
          {subtitle && <p className="mt-1 text-xs text-white/55">{subtitle}</p>}
        </div>
        <span className="halftone h-10 w-16 shrink-0 rounded-md text-edge opacity-60" aria-hidden />
      </header>
      {children}
    </motion.section>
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
/*  Room ticket: the room code as a printed badge                      */
/* ------------------------------------------------------------------ */

const RoomTicket = memo(function RoomTicket({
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
    <motion.section
      initial={{ opacity: 0, y: -18, rotate: -2 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ type: "spring", bounce: 0.3, duration: 0.6 }}
      className="glass relative overflow-hidden rounded-3xl p-5 sm:p-7"
    >
      <span className="halftone pointer-events-none absolute inset-y-0 right-0 w-1/2 text-edge opacity-25 [mask-image:linear-gradient(to_left,#000,transparent)]" aria-hidden />
      {/* Spinning record peeking out of the ticket (decor, never clickable) */}
      <span
        aria-hidden
        className="vinyl-spin pointer-events-none absolute -right-14 -bottom-14 hidden h-44 w-44 rounded-full border-2 border-ink bg-[repeating-radial-gradient(circle,#121110_0_2px,#1d1b19_2px_4px)] sm:block"
      >
        <span className="absolute inset-[33%] rounded-full border-2 border-black bg-edge" />
      </span>

      <div className="relative flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="stamp">Room code</span>
          <span className="kicker game-blink text-white/55">● Live · waiting for players</span>
        </div>

        <button
          onClick={() => void copy("code")}
          className="group flex w-fit items-center gap-2 text-left"
          aria-label={`Copy room code ${code}`}
          data-nopress
        >
          <span className="flex gap-1.5 sm:gap-2">
            {code.split("").map((ch, i) => (
              <motion.span
                key={i}
                initial={{ opacity: 0, y: 26, rotate: -14, scale: 0.6 }}
                animate={{ opacity: 1, y: 0, rotate: i % 2 ? 2 : -2, scale: 1 }}
                transition={{ type: "spring", bounce: 0.5, duration: 0.6, delay: 0.15 + i * 0.06 }}
                className="flex h-16 w-12 items-center justify-center rounded-xl border-2 border-ink bg-edge font-display text-5xl leading-none text-on-edge shadow-[0_4px_0_var(--shadow-ink)] transition-transform duration-200 group-hover:-translate-y-1 group-active:translate-y-0.5 sm:h-20 sm:w-16 sm:text-6xl"
              >
                {ch}
              </motion.span>
            ))}
          </span>
          <Copy size={18} className="text-white/45 transition-colors group-hover:text-white" aria-hidden />
        </button>

        <dl className="flex flex-wrap gap-2">
          {[
            [playerCount, playerCount === 1 ? "player" : "players"],
            [rounds, "rounds"],
            [`${snippet}s`, "snippets"],
          ].map(([n, l]) => (
            <div key={String(l)} className="chip flex items-baseline gap-1.5 rounded-full px-3 py-1">
              <dd className="font-display text-lg tabular-nums">{n}</dd>
              <dt className="text-xs font-semibold text-white/60">{l}</dt>
            </div>
          ))}
        </dl>

        <div className="grid grid-cols-3 gap-2 sm:max-w-md">
          {[
            { label: "Copy code", icon: Copy, on: () => void copy("code") },
            { label: "Invite link", icon: Link2, on: () => void copy("link") },
            { label: "QR code", icon: QrCode, on: onQr },
          ].map((b) => (
            <button key={b.label} onClick={b.on} className="key py-2.5 text-sm">
              <b.icon size={14} aria-hidden /> {b.label}
            </button>
          ))}
        </div>
      </div>
    </motion.section>
  );
});

/* ------------------------------------------------------------------ */
/*  Player deck: one record sleeve per player, empty sleeves wait      */
/* ------------------------------------------------------------------ */

const MAX_SEATS = 8;

const PlayerDeck = memo(function PlayerDeck({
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
  const empty = Math.max(0, MAX_SEATS - players.length);
  return (
    <section aria-label="Players">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="display display-skew text-3xl">The crew</h2>
        <span className="kicker tabular-nums text-white/55">
          {players.filter((p) => p.active).length} / {MAX_SEATS} seats
        </span>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 uw:grid-cols-8">
        <AnimatePresence initial={false} mode="popLayout">
          {players.map((p, i) => (
            <motion.li
              key={p.id}
              layout
              initial={{ opacity: 0, scale: 0.3, rotate: -18, y: 30 }}
              animate={{ opacity: p.active ? 1 : 0.5, scale: 1, rotate: (i % 3) - 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.5, rotate: 14 }}
              whileHover={{ y: -5, rotate: 0, scale: 1.03 }}
              transition={{ type: "spring", bounce: 0.45, duration: 0.6 }}
              className="glass relative flex flex-col items-center gap-2 rounded-2xl px-2 pt-4 pb-3"
            >
              {/* Player as a record: grooves + their color as the label */}
              <div className="relative h-16 w-16 rounded-full border-2 border-ink bg-[repeating-radial-gradient(circle,#121110_0_2px,#24211f_2px_4px)] shadow-[3px_3px_0_var(--shadow-ink)]">
                <div
                  className={`on-color absolute inset-[18%] flex items-center justify-center rounded-full border-2 border-black text-sm font-black text-white ${
                    p.active ? "" : "grayscale"
                  }`}
                  style={{ background: p.color }}
                >
                  {initials(p.name)}
                </div>
              </div>
              <span className="w-full truncate text-center text-sm font-bold">{p.name}</span>
              <div className="flex min-h-5 flex-wrap justify-center gap-1">
                {p.id === hostId && (
                  <span className="stamp stamp-glow text-[0.625rem]">
                    <Crown size={10} aria-hidden /> Host
                  </span>
                )}
                {p.id === meId && <span className="stamp stamp-ink text-[0.625rem]">You</span>}
                {!p.active && <span className="stamp stamp-ink text-[0.625rem] opacity-70">Away</span>}
              </div>
              {onKick && p.id !== meId && (
                <button
                  onClick={() => onKick(p)}
                  aria-label={`Remove ${p.name}`}
                  className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-transparent text-white/45 hover:border-ink hover:bg-surface hover:text-red-300"
                >
                  <X size={13} aria-hidden />
                </button>
              )}
            </motion.li>
          ))}
          {Array.from({ length: empty }, (_, i) => (
            <motion.li
              key={`empty-${i}`}
              layout
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className={`sleeve-empty flex min-h-[9.25rem] flex-col items-center justify-center gap-2 text-white/40 ${
                i > 1 ? "hidden sm:flex" : ""
              }`}
            >
              <span className="h-12 w-12 rounded-full border-2 border-dashed border-current" aria-hidden />
              <span className={`kicker ${i === 0 ? "game-blink" : ""}`}>{i === 0 ? "Insert player" : "Open seat"}</span>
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
    <Card index={0} title="Game settings" subtitle={isHost ? undefined : "Only the host can change these"}>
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

  // Saved boards (this device): one tap puts one back in the room
  const roomUrls = useMemo(() => boards.map((b) => b.url), [boards]);
  const roomBoards = useMemo(() => boards.map((b) => ({ url: b.url, label: b.label })), [boards]);
  const loadSaved = useCallback(
    async (boardUrl: string) => {
      const ok = await optimistic("boards", (list) => list, () => addBoard(code, meId, boardUrl));
      if (ok) toast.success("Saved board loaded into the room", { id: "board" });
      return ok;
    },
    [optimistic, code, meId]
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.8125rem] font-medium text-white/55">
          Pinterest boards{" "}
          <span className="text-xs tabular-nums text-white/50">
            {boards.length}/{MAX_BOARDS}
          </span>
        </span>
        <SavedBoards
          roomUrls={roomUrls}
          roomBoards={roomBoards}
          full={full}
          onLoad={loadSaved}
        />
      </div>

      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void add()}
          disabled={adding || full}
          placeholder={full ? "Board limit reached" : "pinterest.com/user/board/"}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-base outline-none placeholder:text-white/35 focus:border-white/30 disabled:opacity-50 pointer-fine:sm:text-sm"
        />
        <button
          onClick={() => void add()}
          disabled={adding || full || !url.trim()}
          className="key px-3 text-sm disabled:opacity-40"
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
                  <p className="truncate text-[0.6875rem] text-white/45">
                    {ownerGone
                      ? "Owner left, so this board isn't used"
                      : `Added by ${owner.id === meId ? "you" : owner.name}`}
                    {live.has(b.id) && <span className="text-pink-300"> · in use</span>}
                  </p>
                </div>
                <SaveBoardButton url={b.url} label={b.label} />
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
    const id = setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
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
    <Card index={1} title="Photos" subtitle="Anyone can pick sources. Ticked sources are pooled together.">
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
    <div className="mx-auto flex w-full max-w-[var(--lobby-w)] flex-col gap-7 pb-32 md:pb-4">
      <StickerFlood />

      <RoomTicket
        code={room.code}
        playerCount={activeCount}
        rounds={room.settings.rounds}
        snippet={room.settings.snippetSeconds}
        onQr={openQr}
      />

      <PlayerDeck
        players={players}
        hostId={room.host_id}
        meId={me.id}
        onKick={isHost ? onKick : undefined}
      />

      <div className="grid items-start gap-5 md:grid-cols-2">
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

      {/* Start: a sticky bar on phones, inline on desktop (`!` because .glass-bar is unlayered CSS) */}
      <div className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:static md:border-0! md:bg-transparent! md:p-0">
        <div className="mx-auto max-w-[var(--lobby-w)]">
          {isHost ? (
            <>
              <MagneticButton
                onClick={start}
                disabled={starting}
                pull={14}
                className="flex w-full items-center justify-center gap-3 rounded-2xl py-3.5 text-2xl md:py-5 md:text-3xl"
              >
                {starting ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Play fill="currentColor" size={20} aria-hidden />
                )}
                Start game
              </MagneticButton>
              {activeCount < 2 && (
                // Clears the key's shadow, plus its magnetic pull on desktop
                <p className="mt-3 text-center text-xs text-white/55 md:mt-5">
                  You need 2+ players to rate stories. You can still start alone to test.
                </p>
              )}
            </>
          ) : (
            <div className="flex items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-ink/50 py-4 text-center">
              <span className="vinyl-spin h-6 w-6 rounded-full border-2 border-ink bg-[repeating-radial-gradient(circle,#121110_0_1.5px,#24211f_1.5px_3px)]" aria-hidden>
                <span className="m-[7px] block h-2 w-2 rounded-full bg-edge" />
              </span>
              <span className="kicker game-blink text-white/70">Waiting for the host to drop the needle…</span>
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
              className="key mt-5 w-full py-3 text-sm"
            >
              Done
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
