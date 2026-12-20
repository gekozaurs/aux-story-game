"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { claimHost } from "@/lib/actions";
import type { Player, Room } from "@/types/game";

/** How long the host may be offline before someone else takes over */
const HOST_GRACE_MS = 10_000;
const CHECK_EVERY_MS = 2_000;

interface Args {
  code: string;
  room: Room | null;
  players: Player[];
  meId: string | null;
  /** Only players who are actually in the room take part */
  enabled: boolean;
}

/**
 * Tracks who is online with Supabase Realtime Presence. If the host has been
 * offline for HOST_GRACE_MS, the online player who joined earliest claims the
 * host role. Every client picks the same player, and claimHost is a
 * compare-and-swap, so only one takeover can succeed.
 */
export function useHostFailover({ code, room, players, meId, enabled }: Args) {
  const [online, setOnline] = useState<Set<string> | null>(null); // null = not synced yet
  const latest = useRef({ room, players, meId, online });
  const missing = useRef<{ hostId: string; since: number } | null>(null);
  const lastClaim = useRef(0);

  useEffect(() => {
    latest.current = { room, players, meId, online };
  });

  // Announce ourselves and keep the set of online player ids up to date
  useEffect(() => {
    if (!enabled || !code || !meId) return;
    const channel = supabase.channel(`presence-${code}`, {
      config: { presence: { key: meId } },
    });
    channel
      .on("presence", { event: "sync" }, () => {
        setOnline(new Set(Object.keys(channel.presenceState())));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void channel.track({ playerId: meId });
      });
    return () => {
      setOnline(null);
      supabase.removeChannel(channel);
    };
  }, [code, meId, enabled]);

  // Watch the host and take over if it has been gone too long
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      const { room: r, players: ps, meId: me, online: on } = latest.current;
      if (!r || !me || !on) return;

      if (on.has(r.host_id)) {
        missing.current = null;
        return;
      }
      const now = Date.now();
      if (missing.current?.hostId !== r.host_id) {
        missing.current = { hostId: r.host_id, since: now };
        return;
      }
      if (now - missing.current.since < HOST_GRACE_MS) return;

      // players is ordered by joined_at, so this is the longest-standing online player
      const successor = ps.find((p) => on.has(p.id));
      if (successor?.id !== me) return;
      if (now - lastClaim.current < 4000) return; // don't spam while the update lands
      lastClaim.current = now;
      claimHost(r.code, r.host_id, me).catch(() => {});
    }, CHECK_EVERY_MS);
    return () => clearInterval(id);
  }, [enabled]);

  /** Player ids currently connected (null until the first presence sync) */
  return online;
}
