"use client";

import { Check, Crown, X } from "lucide-react";
import type { Player } from "@/types/game";
import { initials } from "@/lib/utils";

interface Props {
  players: Player[];
  hostId: string;
  meId: string;
  /** Players who finished the current step (locked in / voted): shows a check */
  doneIds?: Set<string>;
  /** Lobby mode: pulsing green "ready" dot */
  showReady?: boolean;
  onKick?: (playerId: string) => void;
}

export default function PlayerList({
  players,
  hostId,
  meId,
  doneIds,
  showReady,
  onKick,
}: Props) {
  return (
    <ul className="flex flex-col gap-2">
      {players.map((p) => (
        <li
          key={p.id}
          className={`glass flex items-center gap-3 rounded-2xl px-3 py-2 ${
            p.active ? "" : "opacity-45"
          }`}
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
            style={{ background: p.color }}
          >
            {initials(p.name)}
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="truncate text-sm font-medium">{p.name}</span>
            {p.id === meId && (
              <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-white/60">
                You
              </span>
            )}
            {p.id === hostId && (
              <Crown size={14} className="shrink-0 text-yellow-300" />
            )}
            {!p.active && (
              <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-white/60">
                Away
              </span>
            )}
          </div>
          {showReady && p.active && (
            <span className="flex items-center gap-1.5 text-xs text-emerald-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              Ready
            </span>
          )}
          {doneIds &&
            (p.active || doneIds.has(p.id)) &&
            (doneIds.has(p.id) ? (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                <Check size={14} />
              </span>
            ) : (
              <span className="h-6 w-6 rounded-full border border-dashed border-white/20" />
            ))}
          {onKick && p.id !== meId && (
            <button
              onClick={() => onKick(p.id)}
              aria-label={`Remove ${p.name}`}
              className="rounded-full p-1.5 text-white/40 transition hover:bg-red-500/20 hover:text-red-300"
            >
              <X size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}