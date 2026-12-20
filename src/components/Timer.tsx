"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { fmtTime } from "@/lib/utils";

export function useCountdown(endsAt: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 1000));
}

export default function Timer({ endsAt }: { endsAt: string | null }) {
  const left = useCountdown(endsAt);
  const urgent = left !== null && left <= 10;
  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold tabular-nums ${
        urgent ? "bg-red-500/20 text-red-300" : "glass text-white/80"
      }`}
    >
      <Clock size={14} />
      {left === null ? "No timer" : fmtTime(left)}
    </div>
  );
}