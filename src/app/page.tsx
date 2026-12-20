"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { AlertTriangle, Loader2, Music2, Plus } from "lucide-react";
import { supabaseConfigured } from "@/lib/supabase";
import { createRoom, joinRoom } from "@/lib/actions";
import { nameKey, playerKey } from "@/lib/utils";

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(localStorage.getItem(nameKey) ?? "");
  }, []);

  const needName = () => {
    if (!name.trim()) {
      setError("Enter a display name first.");
      return false;
    }
    return true;
  };

  const onCreate = async () => {
    if (!needName()) return;
    setBusy("create");
    setError(null);
    try {
      const { code: c, playerId } = await createRoom(name);
      localStorage.setItem(nameKey, name.trim());
      localStorage.setItem(playerKey(c), playerId);
      router.push(`/room/${c}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const onJoin = async () => {
    if (!needName()) return;
    if (code.trim().length < 4) {
      setError("Enter the room code.");
      return;
    }
    setBusy("join");
    setError(null);
    try {
      const upper = code.trim().toUpperCase();
      const existing = localStorage.getItem(playerKey(upper)) ?? undefined;
      const { code: c, playerId } = await joinRoom(upper, name, existing);
      localStorage.setItem(nameKey, name.trim());
      localStorage.setItem(playerKey(c), playerId);
      router.push(`/room/${c}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-6"
      >
        <div className="text-center">
          <div className="ig-gradient mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl shadow-xl">
            <Music2 size={30} />
          </div>
          <h1 className="ig-text text-5xl font-black tracking-tight">Aux Stories</h1>
          <p className="mt-2 text-white/60">
            One photo. Everyone picks the song. The best story wins.
          </p>
        </div>

        {!supabaseConfigured && (
          <div className="flex gap-3 rounded-2xl bg-amber-500/15 p-4 text-sm text-amber-200">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <p>
              Supabase isn&apos;t configured yet. Add NEXT_PUBLIC_SUPABASE_URL and
              NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, then restart the dev server.
            </p>
          </div>
        )}

        <div className="glass flex flex-col gap-4 rounded-3xl p-5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={16}
            placeholder="Your display name"
            className="w-full rounded-2xl bg-black/40 px-4 py-3.5 text-base outline-none placeholder:text-white/30 focus:ring-1 focus:ring-white/30"
          />

          <button
            onClick={onCreate}
            disabled={busy !== null}
            className="ig-gradient flex items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-bold shadow-xl transition hover:brightness-110 disabled:opacity-60"
          >
            {busy === "create" ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}
            Create a room
          </button>

          <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-white/30">
            <div className="h-px flex-1 bg-white/10" />
            or join
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              maxLength={6}
              placeholder="CODE"
              className="min-w-0 flex-1 rounded-2xl bg-black/40 px-4 py-3.5 text-center text-lg font-bold tracking-[0.3em] outline-none placeholder:text-white/20 focus:ring-1 focus:ring-white/30"
            />
            <button
              onClick={onJoin}
              disabled={busy !== null}
              className="rounded-2xl bg-white px-6 font-bold text-black transition hover:bg-white/90 disabled:opacity-60"
            >
              {busy === "join" ? <Loader2 size={18} className="animate-spin" /> : "Join"}
            </button>
          </div>
        </div>

        {error && (
          <p className="rounded-xl bg-red-500/15 px-4 py-2 text-center text-sm text-red-300">
            {error}
          </p>
        )}
      </motion.div>
    </main>
  );
}