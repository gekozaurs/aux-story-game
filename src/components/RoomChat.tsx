"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MessageCircle, RotateCw, Send, X } from "lucide-react";
import { CHAT_MAX_LEN, useRoomChat, type ChatMessage, type SendBlock } from "@/hooks/useRoomChat";
import type { Player } from "@/types/game";

interface Props {
  code: string;
  me: Player;
  players: Player[];
  /** Phones in the Lobby: a sticky Start bar owns the bottom edge, sit above it */
  lift?: boolean;
}

/** Open fast and soft, close faster: both are springs, so a tap mid-flight just retargets */
const OPEN = { type: "spring", bounce: 0.18, duration: 0.34 } as const;
const CLOSE = { type: "spring", bounce: 0, duration: 0.22 } as const;

/**
 * iOS: the keyboard shrinks the visual viewport but not the layout one, so a
 * bottom-anchored panel would sit under it. Returns how many px it covers.
 */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!active || !vv) return;
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setInset(0);
    };
  }, [active]);
  return inset;
}

const BLOCK_NOTE = {
  fast: "Slow down a sec, then send it",
  repeat: "You just said that",
} as const;
const BLOCK_NOTE_MS = 2000;

const timeOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

/**
 * Room chat: a sticker toggle bottom-right that opens a side panel over the
 * game (never in the layout, so the StoryCard is never pushed around).
 * Mounted once on the room page, so it persists across every phase.
 */
function RoomChat({ code, me, players, lift = false }: Props) {
  const { messages, status, send, retry } = useRoomChat(code, me);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const stick = useRef(true); // the list follows new messages while scrolled to the bottom
  const keyboard = useKeyboardInset(open);

  /* ------------------------------ unread ------------------------------ */
  const lastStored = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (!messages[i].pending && !messages[i].failed) return messages[i];
    return null;
  }, [messages]);
  // Seen = everything up to the newest message while the panel was open
  const [seenAt, setSeenAt] = useState<string | null>(null);
  if (open && lastStored && seenAt !== lastStored.created_at) setSeenAt(lastStored.created_at);
  // Opening the room shows history as already read: only live messages count
  const [baseline, setBaseline] = useState<string | null | undefined>(undefined);
  if (baseline === undefined && status !== "loading") setBaseline(lastStored?.created_at ?? null);
  const unread = useMemo(() => {
    if (open || baseline === undefined) return 0;
    const since = [seenAt, baseline].filter(Boolean).sort().pop() ?? "";
    return messages.filter((m) => m.player_id !== me.id && !m.pending && m.created_at > since).length;
  }, [messages, open, seenAt, baseline, me.id]);

  /* ------------------------------ colors ------------------------------ */
  const colorOf = useMemo(() => {
    const m = new Map(players.map((p) => [p.id, p.color]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [players]);

  /* ------------------------------ scroll ------------------------------ */
  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !open) return;
    const mine = messages.at(-1)?.player_id === me.id;
    if (stick.current || mine) el.scrollTop = el.scrollHeight;
  }, [messages, open, me.id]);
  useLayoutEffect(() => {
    if (!open || !listRef.current) return;
    stick.current = true;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [open]);

  /* ------------------------------ focus ------------------------------- */
  useEffect(() => {
    if (!open) return;
    // Desktop: type right away. Touch: don't throw the keyboard up uninvited.
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  /* ----------------------------- cooldown ----------------------------- */
  // A new object each time, so a repeated block restarts the timer
  const [blocked, setBlocked] = useState<{ why: SendBlock }>({ why: null });
  useEffect(() => {
    if (!blocked.why) return;
    const t = setTimeout(() => setBlocked({ why: null }), BLOCK_NOTE_MS);
    return () => clearTimeout(t);
  }, [blocked]);
  const onRetry = useCallback((m: ChatMessage) => setBlocked({ why: retry(m) }), [retry]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const why = send(draft);
    setBlocked({ why });
    if (why) return; // not sent: the draft stays, ready to send again
    stick.current = true;
    setDraft("");
  };

  const left = CHAT_MAX_LEN - draft.length;
  // Toggle and panel sit above the Lobby's sticky Start bar on phones
  const toggleBottom = lift
    ? "bottom-[calc(7.25rem+env(safe-area-inset-bottom))] md:bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
    : "bottom-[calc(1.25rem+env(safe-area-inset-bottom))]";
  const panelBottom = lift
    ? "bottom-[calc(11.5rem+env(safe-area-inset-bottom))] md:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"
    : "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]";

  return (
    <>
      <motion.section
        id={panelId}
        role="dialog"
        aria-label="Room chat"
        aria-modal={false}
        inert={!open}
        aria-hidden={!open}
        initial={false}
        animate={open ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.9, y: 16 }}
        transition={open ? OPEN : CLOSE}
        style={{
          transformOrigin: "calc(100% - 28px) calc(100% + 44px)", // grows out of the toggle
          marginBottom: keyboard ? keyboard : undefined,
        }}
        className={`chat-panel fixed right-[max(0.75rem,env(safe-area-inset-right))] left-[max(0.75rem,env(safe-area-inset-left))] z-50 flex flex-col overflow-hidden rounded-3xl sm:left-auto sm:w-[23.75rem] ${panelBottom} ${
          open ? "" : "pointer-events-none"
        } ${lift ? "h-[min(520px,calc(100dvh-16rem))] md:h-[min(560px,calc(100dvh-10rem))]" : "h-[min(560px,calc(100dvh-10rem))]"}`}
      >
        <header className="flex items-center justify-between gap-3 border-b-2 border-ink px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="display display-skew print-shadow text-2xl">Room chat</span>
            <span className="stamp text-[0.6875rem] tracking-[0.14em] tabular-nums">{code}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              toggleRef.current?.focus();
            }}
            aria-label="Close chat"
            className="key h-9 w-9 shrink-0 rounded-full p-0"
          >
            <X size={16} aria-hidden />
          </button>
        </header>

        <ol
          ref={listRef}
          onScroll={onScroll}
          aria-live="polite"
          aria-relevant="additions"
          className="chat-list flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 py-3"
        >
          {status === "unavailable" ? (
            <ChatNote>Chat isn&apos;t set up for this game yet.</ChatNote>
          ) : status === "error" && !messages.length ? (
            <ChatNote>Couldn&apos;t load the chat. It&apos;ll retry when you reconnect.</ChatNote>
          ) : status === "loading" && !messages.length ? (
            <ChatNote>Loading messages…</ChatNote>
          ) : !messages.length ? (
            <ChatNote>
              No messages yet.
              <br />
              Talk your talk 🎤
            </ChatNote>
          ) : (
            messages.map((m, i) => (
              <Bubble
                key={m.id}
                m={m}
                mine={m.player_id === me.id}
                first={messages[i - 1]?.player_id !== m.player_id || messages[i - 1]?.player_name !== m.player_name}
                color={colorOf(m.player_id)}
                onRetry={onRetry}
              />
            ))
          )}
        </ol>

        <form onSubmit={submit} className="relative flex items-center gap-2 border-t-2 border-ink p-2.5">
          {/* Floats over the list, so nothing shifts */}
          <p role="status" className="pointer-events-none absolute inset-x-0 bottom-full mb-2 flex justify-center">
            {blocked.why && <span className="stamp text-xs">{BLOCK_NOTE[blocked.why]}</span>}
          </p>
          <label htmlFor={`${panelId}-input`} className="sr-only">
            Message
          </label>
          <div className="relative min-w-0 flex-1">
            <input
              id={`${panelId}-input`}
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, CHAT_MAX_LEN))}
              maxLength={CHAT_MAX_LEN}
              placeholder={status === "unavailable" ? "Chat unavailable" : "Say something…"}
              disabled={status === "unavailable"}
              autoComplete="off"
              enterKeyHint="send"
              className="game-input h-11 px-3.5 pr-12 disabled:opacity-50"
            />
            {left <= 60 && (
              <span
                className={`pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[0.6875rem] font-bold tabular-nums ${
                  left <= 10 ? "text-pink-400" : "text-white/45"
                }`}
                aria-hidden
              >
                {left}
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={!draft.trim() || status === "unavailable"}
            aria-label="Send message"
            className="btn-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-xl p-0 disabled:opacity-40"
          >
            <Send size={17} strokeWidth={2.6} aria-hidden />
          </button>
        </form>
      </motion.section>

      <button
        ref={toggleRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close chat" : unread ? `Open chat, ${unread} new` : "Open chat"}
        data-nopress
        className={`chat-toggle fixed right-[max(1rem,env(safe-area-inset-right))] z-50 flex h-14 w-14 items-center justify-center rounded-full ${toggleBottom}`}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={open ? "x" : "chat"}
            initial={{ opacity: 0, rotate: -60, scale: 0.6 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            exit={{ opacity: 0, rotate: 60, scale: 0.6 }}
            transition={{ type: "spring", bounce: 0.2, duration: 0.28 }}
            className="flex"
          >
            {open ? <X size={24} strokeWidth={2.8} aria-hidden /> : <MessageCircle size={24} strokeWidth={2.6} aria-hidden />}
          </motion.span>
        </AnimatePresence>
        <AnimatePresence>
          {unread > 0 && (
            <motion.span
              key="badge"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ type: "spring", bounce: 0.45, duration: 0.35 }}
              className="chat-badge absolute -top-1.5 -right-1.5 tabular-nums"
              aria-hidden
            >
              {unread > 99 ? "99+" : unread}
            </motion.span>
          )}
        </AnimatePresence>
      </button>
    </>
  );
}

function ChatNote({ children }: { children: React.ReactNode }) {
  return <li className="m-auto max-w-[15rem] text-center text-sm text-white/55">{children}</li>;
}

const Bubble = memo(function Bubble({
  m,
  mine,
  first,
  color,
  onRetry,
}: {
  m: ChatMessage;
  mine: boolean;
  first: boolean;
  color?: string;
  onRetry: (m: ChatMessage) => void;
}) {
  return (
    <li className={`chat-in flex flex-col ${mine ? "items-end" : "items-start"} ${first ? "mt-2 first:mt-0" : ""}`}>
      {first && !mine && (
        <span className="mb-1 flex max-w-full items-center gap-1.5 px-1 text-[0.6875rem] font-extrabold tracking-wide">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-ink"
            style={{ background: color ?? "var(--edge)" }}
            aria-hidden
          />
          <span className="truncate">{m.player_name}</span>
        </span>
      )}
      <p
        title={timeOf(m.created_at)}
        className={`chat-bubble max-w-[85%] whitespace-pre-wrap break-words px-3 py-2 text-[0.9375rem] leading-snug [overflow-wrap:anywhere] ${
          mine ? "chat-bubble-mine" : ""
        } ${m.pending ? "opacity-60" : ""}`}
      >
        {!mine && <span className="sr-only">{m.player_name}: </span>}
        {m.body}
      </p>
      {m.failed && (
        <button
          type="button"
          onClick={() => onRetry(m)}
          className="mt-1 flex items-center gap-1 px-1 text-[0.6875rem] font-bold text-pink-400 underline-offset-2 hover:underline"
        >
          <RotateCw size={11} aria-hidden /> Not sent · tap to retry
        </button>
      )}
    </li>
  );
});

export default memo(RoomChat);
