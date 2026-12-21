"use client";

/* eslint-disable @next/next/no-img-element */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { toast } from "sonner";
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Download,
  Library,
  Loader2,
  RotateCcw,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  deleteSavedBoard,
  fetchBoardPreview,
  restoreSavedBoard,
  saveBoard,
  useSavedBoards,
  type SavedBoard,
} from "@/lib/savedBoards";
import { parsePinterestBoard } from "@/lib/pinterest";
import MagneticButton from "./game/MagneticButton";
import { useMounted } from "./game/useMounted";

/* ------------------------------------------------------------------ */
/*  Saving                                                              */
/* ------------------------------------------------------------------ */

/** Import the board's pins (best effort), store it, and toast the outcome. */
async function saveWithToast(user: string, board: { url: string; label: string }, quiet = false) {
  const id = `save-board-${board.url}`;
  if (!quiet) toast.loading(`Saving ${board.label}…`, { id });
  const preview = await fetchBoardPreview(board.url);
  const res = saveBoard(user, {
    url: board.url,
    name: preview?.name || board.label,
    images: preview?.images ?? [],
  });
  if (quiet) return res;
  if (!res.ok) {
    toast.error(res.error, { id });
  } else if (res.trimmed) {
    toast.warning("Saved, but storage is nearly full so the pin previews were dropped.", { id });
  } else {
    const pins = res.board.images.length;
    toast.success(res.updated ? "Saved board refreshed" : "Board saved for next time", {
      id,
      description: pins ? `${pins} pins imported` : "Pins will load from Pinterest when you play",
    });
  }
  return res;
}

/** Bookmark toggle on a room board row: saves (or refreshes) it in my crate. */
export const SaveBoardButton = memo(function SaveBoardButton({
  user,
  url,
  label,
}: {
  user: string;
  url: string;
  label: string;
}) {
  const saved = useSavedBoards(user);
  const canonical = useMemo(() => parsePinterestBoard(url)?.url ?? url, [url]);
  const isSaved = saved.some((b) => b.url === canonical);
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        await saveWithToast(user, { url, label });
        setBusy(false);
      }}
      aria-label={isSaved ? `Refresh saved board ${label}` : `Save ${label} for later games`}
      title={isSaved ? "Saved · tap to refresh pins" : "Save for later games"}
      className={`rounded-full p-1.5 transition-colors ${
        isSaved ? "text-pink-300 hover:bg-pink-500/15" : "text-white/40 hover:bg-white/10 hover:text-white"
      }`}
    >
      {busy ? (
        <Loader2 size={14} className="animate-spin" aria-hidden />
      ) : isSaved ? (
        <BookmarkCheck size={14} aria-hidden />
      ) : (
        <Bookmark size={14} aria-hidden />
      )}
    </button>
  );
});

/* ------------------------------------------------------------------ */
/*  Launcher + sheet                                                    */
/* ------------------------------------------------------------------ */

interface Props {
  /** Display name: saved boards are bucketed per name on this device */
  user: string;
  /** Canonical URLs of the boards already in the room */
  roomUrls: string[];
  /** Room boards, so "save all" can store them in one go */
  roomBoards: { url: string; label: string }[];
  /** Room is at MAX_BOARDS */
  full: boolean;
  /** Add a board to the room; resolves true on success */
  onLoad: (url: string) => Promise<boolean>;
}

/** "Saved boards" chip key that opens the crate sheet. */
function SavedBoards(props: Props) {
  const saved = useSavedBoards(props.user);
  const [open, setOpen] = useState(false);
  const mounted = useMounted();
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="key gap-2 px-3 py-2 text-sm"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Library size={14} aria-hidden /> Saved boards
        {saved.length > 0 && (
          <span className="rounded-full border-2 border-ink bg-edge px-1.5 font-display text-xs leading-4 text-on-edge tabular-nums">
            {saved.length}
          </span>
        )}
      </button>
      {mounted &&
        createPortal(
          <AnimatePresence>{open && <Sheet {...props} saved={saved} onClose={close} />}</AnimatePresence>,
          document.body
        )}
    </>
  );
}

export default memo(SavedBoards);

function storageWorks() {
  try {
    const k = "__aux_probe__";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return "a while ago";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(d);
};

function Sheet({
  user,
  roomUrls,
  roomBoards,
  full,
  onLoad,
  saved,
  onClose,
}: Props & { saved: readonly SavedBoard[]; onClose: () => void }) {
  const drag = useDragControls();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  // Only ever rendered client-side (behind the mounted gate), so this is safe
  const [writable] = useState(storageWorks);

  const inRoom = useMemo(() => new Set(roomUrls), [roomUrls]);
  const savedUrls = useMemo(() => new Set(saved.map((b) => b.url)), [saved]);
  const unsaved = useMemo(
    () => roomBoards.filter((b) => !savedUrls.has(parsePinterestBoard(b.url)?.url ?? b.url)),
    [roomBoards, savedUrls]
  );

  useEffect(() => {
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const load = async (b: SavedBoard) => {
    if (loading) return;
    setLoading(b.id);
    await onLoad(b.url);
    setLoading(null);
  };

  const remove = (b: SavedBoard) => {
    const gone = deleteSavedBoard(user, b.id);
    if (!gone) return;
    toast(`Deleted ${gone.name}`, {
      id: `del-${gone.id}`,
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          const res = restoreSavedBoard(user, gone);
          if (!res.ok) toast.error(res.error);
        },
      },
    });
  };

  const saveAll = async () => {
    if (savingAll || !unsaved.length) return;
    setSavingAll(true);
    const tid = "save-all-boards";
    toast.loading(`Saving ${unsaved.length} board${unsaved.length > 1 ? "s" : ""}…`, { id: tid });
    let ok = 0;
    let error = "";
    for (const b of unsaved) {
      const res = await saveWithToast(user, b, true);
      if (res.ok) ok++;
      else error = res.error;
    }
    if (error) toast.error(ok ? `Saved ${ok}, but: ${error}` : error, { id: tid });
    else toast.success(`Saved ${ok} board${ok > 1 ? "s" : ""} for next time`, { id: tid });
    setSavingAll(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: "none" }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
      className="overlay-scrim fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="saved-boards-title"
    >
      <motion.div
        initial={{ y: 80, opacity: 0, rotate: -1.5 }}
        animate={{ y: 0, opacity: 1, rotate: 0 }}
        exit={{ y: 60, opacity: 0 }}
        transition={{ type: "spring", bounce: 0.22, duration: 0.5 }}
        drag="y"
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.05, bottom: 1 }}
        dragMomentum={false}
        onDragEnd={(_, info) => {
          if (info.offset.y > 110 || info.velocity.y > 500) onClose();
        }}
        onClick={(e) => e.stopPropagation()}
        className="glass relative flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:max-h-[80dvh] sm:rounded-3xl"
      >
        <span
          className="halftone pointer-events-none absolute inset-x-0 top-0 h-28 text-edge opacity-25 [mask-image:linear-gradient(to_bottom,#000,transparent)]"
          aria-hidden
        />

        {/* Header doubles as the drag handle on phones */}
        <div
          onPointerDown={(e) => {
            // Swipe-to-dismiss is a phone gesture; the centered desktop card stays put
            if (window.matchMedia("(min-width: 640px)").matches) return;
            drag.start(e);
          }}
          style={{ touchAction: "none" }}
          className="relative cursor-grab px-5 pt-3 pb-4 active:cursor-grabbing sm:cursor-default sm:px-6 sm:pt-6"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25 sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="stamp stamp-glow">Your crate</span>
              <h2 id="saved-boards-title" className="display display-skew mt-2 text-4xl">
                Saved boards
              </h2>
              <p className="mt-1 truncate text-xs text-white/55">
                Kept on this device for <b className="text-white/80">{user.trim() || "you"}</b>
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Close saved boards"
              className="key h-9 w-9 shrink-0 rounded-full p-0"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>

        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 sm:px-6">
          {!writable ? (
            <StateCard
              tone="error"
              title="Can't reach storage"
              body="This browser is blocking local storage (private mode or strict settings), so boards can't be saved here. You can still paste board links into the room."
            />
          ) : saved.length === 0 ? (
            <StateCard
              tone="empty"
              title="Crate's empty"
              body="Tap the bookmark on any board in the room to keep it here. Next game, load it in one tap. No re-pasting links."
            />
          ) : (
            <ul className="flex flex-col gap-3">
              <AnimatePresence initial={false}>
                {saved.map((b, i) => (
                  <SavedRow
                    key={b.id}
                    board={b}
                    index={i}
                    inRoom={inRoom.has(b.url)}
                    full={full}
                    loading={loading === b.id}
                    busy={loading !== null}
                    onLoad={() => void load(b)}
                    onDelete={() => remove(b)}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </div>

        <div className="relative border-t-2 border-ink px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5">
          {unsaved.length > 0 && writable ? (
            <MagneticButton
              onClick={() => void saveAll()}
              disabled={savingAll}
              pull={8}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-lg"
            >
              {savingAll ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Download size={18} aria-hidden />}
              Save {unsaved.length === roomBoards.length ? "room boards" : `${unsaved.length} new`} ({unsaved.length})
            </MagneticButton>
          ) : (
            <p className="kicker text-center text-white/45">
              {roomBoards.length ? "Every room board is in your crate" : "Saved boards never leave this device"}
            </p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

const SavedRow = memo(function SavedRow({
  board: b,
  index,
  inRoom,
  full,
  loading,
  busy,
  onLoad,
  onDelete,
}: {
  board: SavedBoard;
  index: number;
  inRoom: boolean;
  full: boolean;
  loading: boolean;
  busy: boolean;
  onLoad: () => void;
  onDelete: () => void;
}) {
  const thumbs = b.images.slice(0, 4);
  const disabled = inRoom || full || busy;
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 18, rotate: index % 2 ? 1 : -1 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      exit={{ opacity: 0, x: -40, scale: 0.92 }}
      transition={{ type: "spring", bounce: 0.3, duration: 0.45, delay: Math.min(index, 6) * 0.04 }}
      className={`chip flex items-center gap-3 rounded-2xl p-2.5 ${inRoom ? "shadow-[3px_3px_0_var(--edge)]" : "shadow-[3px_3px_0_var(--shadow-ink)]"}`}
    >
      {/* Sleeve: up to 4 pins, or a printed record when none were imported */}
      <div className="relative grid h-16 w-16 shrink-0 grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-xl border-2 border-ink bg-surface-2">
        {thumbs.length ? (
          thumbs.map((t, i) => (
            <img
              key={t.url}
              src={t.url}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={(e) => (e.currentTarget.style.visibility = "hidden")}
              className={`h-full w-full object-cover ${thumbs.length === 1 ? "col-span-2 row-span-2" : ""} ${
                thumbs.length === 3 && i === 0 ? "row-span-2" : ""
              }`}
            />
          ))
        ) : (
          <span className="halftone col-span-2 row-span-2 flex items-center justify-center text-edge" aria-hidden>
            <span className="h-9 w-9 rounded-full border-2 border-ink bg-[repeating-radial-gradient(circle,#121110_0_1.5px,#24211f_1.5px_3px)]">
              <span className="m-[11px] block h-2.5 w-2.5 rounded-full bg-edge" />
            </span>
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold" title={b.name}>
          {b.name}
        </p>
        <a
          href={b.url}
          target="_blank"
          rel="noreferrer"
          className="block truncate text-[11px] text-white/50 hover:text-white hover:underline"
          title={b.boardId}
        >
          {b.boardId}
        </a>
        <p className="mt-0.5 truncate text-[11px] tabular-nums text-white/45">
          {b.images.length ? `${b.images.length} pins` : "Pins load live"} · {fmtDate(b.savedAt)}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onLoad}
          disabled={disabled}
          data-on={inRoom ? "" : undefined}
          title={inRoom ? "Already in this room" : full ? "Room board limit reached" : "Add to this room"}
          className="key px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-60 data-[on]:opacity-100"
        >
          {loading ? (
            <Loader2 size={13} className="animate-spin" aria-hidden />
          ) : inRoom ? (
            <Check size={13} aria-hidden />
          ) : (
            <Download size={13} aria-hidden />
          )}
          {inRoom ? "In room" : full ? "Full" : "Load"}
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete saved board ${b.name}`}
          className="rounded-full p-2 text-white/40 hover:bg-red-500/15 hover:text-red-300"
        >
          <Trash2 size={14} aria-hidden />
        </button>
      </div>
    </motion.li>
  );
});

function StateCard({ tone, title, body }: { tone: "empty" | "error"; title: string; body: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94, rotate: -2 }}
      animate={{ opacity: 1, scale: 1, rotate: -1 }}
      transition={{ type: "spring", bounce: 0.4, duration: 0.55 }}
      className="sleeve-empty relative my-2 flex flex-col items-center gap-3 overflow-hidden px-6 py-8 text-center"
    >
      <span className="halftone pointer-events-none absolute inset-0 text-edge opacity-15" aria-hidden />
      {tone === "error" ? (
        <span className="relative flex h-16 w-16 items-center justify-center rounded-full border-2 border-ink bg-edge text-on-edge shadow-[3px_3px_0_var(--shadow-ink)]">
          <TriangleAlert size={26} aria-hidden />
        </span>
      ) : (
        <span
          className="vinyl-spin relative h-16 w-16 rounded-full border-2 border-ink bg-[repeating-radial-gradient(circle,#121110_0_2px,#24211f_2px_4px)] shadow-[3px_3px_0_var(--shadow-ink)]"
          aria-hidden
        >
          <span className="absolute inset-[34%] rounded-full border-2 border-black bg-edge" />
        </span>
      )}
      <h3 className="display display-skew relative text-2xl">{title}</h3>
      <p className="relative max-w-xs text-xs leading-relaxed text-white/60">{body}</p>
      {tone === "error" && (
        <button type="button" onClick={() => window.location.reload()} className="key relative px-3 py-2 text-xs">
          <RotateCcw size={13} aria-hidden /> Try again
        </button>
      )}
    </motion.div>
  );
}
