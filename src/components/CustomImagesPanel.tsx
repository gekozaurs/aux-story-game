"use client";

import { memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { EyeOff, ImagePlus, Loader2, X } from "lucide-react";
import type { Player, Room, RoomImage } from "@/types/game";
import { addImageUrl, isHttpUrl, removeImage, updateImageUrl, uploadImage } from "@/lib/actions";
import { compressImage } from "@/lib/imageUpload";
import type { Optimistic } from "@/hooks/useRoom";

interface Props {
  room: Room;
  me: Player;
  /** Only this player's own images (other players' picks are never loaded) */
  images: RoomImage[];
  optimistic: Optimistic;
}

/**
 * Your private custom images for this room: unlimited pasted links (a new
 * empty box appears as soon as the last one holds a valid link) and device
 * uploads (compressed in the browser, stored in Supabase Storage). Nobody
 * else sees them until one comes up as a round's photo.
 */
function CustomImagesPanel({ room, me, images, optimistic }: Props) {
  const urlRows = images.filter((i) => i.kind === "url");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // A valid link in the last box is saved after a short pause, and a new empty box appears
  useEffect(() => {
    const url = draft.trim();
    if (!isHttpUrl(url)) return;
    const t = setTimeout(() => {
      const temp: RoomImage = {
        id: `temp-${Date.now()}`,
        room_code: room.code,
        added_by: me.id,
        url,
        kind: "url",
        storage_path: null,
        created_at: new Date().toISOString(),
      };
      setDraft("");
      void optimistic("images", (list) => [...list, temp], () => addImageUrl(room.code, me.id, url));
    }, 450);
    return () => clearTimeout(t);
  }, [draft, room.code, me.id, optimistic]);

  const remove = (img: RoomImage) =>
    void optimistic("images", (list) => list.filter((x) => x.id !== img.id), () => removeImage(img));

  const saveEdit = (img: RoomImage) => {
    const next = edits[img.id];
    setEdits((e) => {
      const rest = { ...e };
      delete rest[img.id];
      return rest;
    });
    if (next === undefined || next.trim() === img.url) return;
    if (!next.trim()) return remove(img);
    if (!isHttpUrl(next)) {
      toast.error("That isn't a valid image link.");
      return;
    }
    void optimistic(
      "images",
      (list) => list.map((x) => (x.id === img.id ? { ...x, url: next.trim() } : x)),
      () => updateImageUrl(img.id, next)
    );
  };

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (!files.length) return;
    setUploading(true);
    const id = toast.loading(`Uploading 0/${files.length}…`);
    let ok = 0;
    for (const [i, f] of files.entries()) {
      try {
        const blob = await compressImage(f);
        await uploadImage(room.code, me.id, blob);
        ok++;
      } catch (e) {
        toast.error((e as Error).message);
      }
      toast.loading(`Uploading ${i + 1}/${files.length}…`, { id });
    }
    // Re-sync my list now instead of waiting for realtime
    await optimistic("images", (l) => l, async () => undefined);
    if (ok) toast.success(`${ok} image${ok === 1 ? "" : "s"} added`, { id });
    else toast.dismiss(id);
    setUploading(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-[0.8125rem] font-medium text-white/55">
          Your custom images
        </span>
        <span className="flex items-center gap-1 rounded-full bg-white/[0.07] px-2 py-0.5 text-xs font-semibold tabular-nums text-white/60">
          <EyeOff size={11} /> {images.length} private
        </span>
      </div>

      {/* Stacked link boxes */}
      <div className="flex flex-col gap-1.5">
        <AnimatePresence initial={false}>
          {urlRows.map((img) => (
            <motion.div
              key={img.id}
              layout="position"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-1.5"
            >
              <input
                value={edits[img.id] ?? img.url}
                disabled={img.id.startsWith("temp-")}
                onChange={(e) => setEdits((m) => ({ ...m, [img.id]: e.target.value }))}
                onBlur={() => saveEdit(img)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 py-2 text-base outline-none focus:border-white/30 pointer-fine:sm:text-sm"
              />
              <button
                onClick={() => remove(img)}
                disabled={img.id.startsWith("temp-")}
                aria-label="Remove image link"
                className="rounded-full p-2 text-white/40 hover:bg-red-500/15 hover:text-red-300"
              >
                <X size={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
        <div className="flex items-center gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Paste an image link (https://...)"
            inputMode="url"
            className="min-w-0 flex-1 rounded-xl border border-dashed border-line bg-transparent px-3 py-2 text-base outline-none placeholder:text-white/35 focus:border-white/30 pointer-fine:sm:text-sm"
          />
          <button
            onClick={() => setDraft("")}
            disabled={!draft}
            aria-label="Clear"
            className="rounded-full p-2 text-white/40 hover:bg-white/10 disabled:invisible"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => void onFiles(e.target.files)}
      />
      <button
        onClick={() => fileRef.current?.click()}
        disabled={uploading}
        className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-white/25 bg-white/[0.03] py-2.5 text-sm font-semibold text-white/80 hover:bg-white/[0.07] disabled:opacity-50"
      >
        {uploading ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
        Upload from device
      </button>

      {/* My images only: fixed 9:16 tiles so nothing shifts while they load */}
      {images.length > 0 && (
        <ul className="grid grid-cols-5 gap-1.5 sm:grid-cols-6">
          {images.map((img) => (
            <li key={img.id} className="group skeleton relative aspect-[9/16] overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={img.url}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <button
                onClick={() => remove(img)}
                disabled={img.id.startsWith("temp-")}
                aria-label="Remove image"
                className="immersive glass-float absolute right-1 top-1 rounded-full p-0.5 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[0.6875rem] text-white/40">
        Only you can see these. They&apos;re revealed when one comes up as a round&apos;s photo.
      </p>
    </div>
  );
}

export default memo(CustomImagesPanel);
