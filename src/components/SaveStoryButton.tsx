"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Check, Download, Image as ImageIcon, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { StoryChangedError, downloadBlob, renderStory, storyFileName } from "@/lib/exportStory";
import { renderStoryVideo, type SavedStory } from "@/lib/exportVideo";
import type { PlayerTrack } from "./StoryPlayer";

const SAVED_MS = 2000;
const WHY_PNG = {
  "no-preview": "This song has no downloadable audio, so it was saved as a picture.",
  unsupported: "This browser can't make videos, so the story was saved as a picture.",
  failed: "The song's audio couldn't be added, so the story was saved as a picture.",
};

type Kind = "video" | "image";
type Status = { is: "idle" } | { is: "saving"; kind: Kind; percent: number } | { is: "saved"; kind: Kind };

/** Two keys in the story rail: download the card on screen as a video or a PNG */
function SaveStoryButton({
  cardRef,
  roomCode,
  track,
  startSec,
  snippetSec,
}: {
  cardRef: React.RefObject<HTMLDivElement | null>;
  roomCode: string;
  track: PlayerTrack;
  startSec: number;
  snippetSec: number;
}) {
  const [status, setStatus] = useState<Status>({ is: "idle" });
  const job = useRef<AbortController>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = async (kind: Kind) => {
    const card = cardRef.current;
    if (!card || status.is === "saving") return;
    clearTimeout(timer.current);
    const { signal } = (job.current = new AbortController());
    setStatus({ is: "saving", kind, percent: 0 });
    // One toast per story: the next story can be saved while this one finishes
    const id = `save-${roomCode}-${track.title}`;
    try {
      const heardPreview = track.source === "preview";
      const cut = { previewUrl: track.previewUrl ?? null, startSec, snippetSec, heardPreview };
      let shown = 0;
      const onProgress = (done: number) => {
        const percent = Math.floor(done * 100);
        if (signal.aborted || percent === shown) return;
        shown = percent;
        setStatus({ is: "saving", kind, percent });
      };
      const saved: SavedStory =
        kind === "video"
          ? await renderStoryVideo(card, cut, signal, onProgress)
          : { ext: "png", blob: await renderStory(card) };
      if (signal.aborted) return;
      downloadBlob(saved.blob, storyFileName(roomCode, track.title, saved.ext));
      if (saved.whyPng) {
        toast.message(WHY_PNG[saved.whyPng], { id, duration: 6000 });
      } else if (saved.ext === "mp4" && !heardPreview) {
        toast.success("Video saved", {
          id,
          duration: 6000,
          description: "Its sound is the song's 30-second preview, so it may be a different part than you heard.",
        });
      } else {
        toast.success(saved.ext === "mp4" ? "Video saved" : "Picture saved", { id });
      }
      setStatus({ is: "saved", kind: saved.ext === "mp4" ? "video" : "image" });
      timer.current = setTimeout(() => setStatus({ is: "idle" }), SAVED_MS);
    } catch (e) {
      if (signal.aborted) return; // cancelled: the button is already idle again
      console.warn("Story export failed", e);
      toast.error(
        e instanceof StoryChangedError
          ? "The next story started before this one was saved."
          : "Couldn't save this story. Its photo or cover art blocks downloads, or the connection dropped.",
        { id, duration: 5000 }
      );
      setStatus({ is: "idle" });
    }
  };

  const cancel = () => {
    job.current?.abort();
    setStatus({ is: "idle" });
  };

  const stateOf = (kind: Kind) => (status.is !== "idle" && status.kind === kind ? status.is : "idle");
  const video = stateOf("video");
  const image = stateOf("image");
  const percent = status.is === "saving" ? status.percent : 0;
  const videoLabel = { idle: "Save story as a video", saving: "Cancel saving video", saved: "Video saved" }[video];
  const imageLabel = { idle: "Save story as a picture", saving: "Saving picture…", saved: "Picture saved" }[image];
  const VideoIcon = { idle: Download, saving: X, saved: Check }[video];
  const PictureIcon = { idle: ImageIcon, saving: Loader2, saved: Check }[image];

  return (
    // aria-disabled, not disabled: keyboard focus stays put while it renders
    <div className="save-keys" role="group" aria-label="Save story">
      <button
        type="button"
        onClick={video === "saving" ? cancel : () => save("video")}
        aria-label={videoLabel}
        aria-disabled={image === "saving"}
        title={videoLabel}
        data-state={video}
        className="save-key save-key-video"
      >
        <VideoIcon size={16} strokeWidth={2.8} aria-hidden />
        <span aria-hidden>{video === "saving" ? `${percent}%` : "Video"}</span>
        {video === "saving" && (
          <span
            role="progressbar"
            aria-label="Saving video"
            aria-valuenow={percent}
            className="save-key-bar"
            style={{ transform: `scaleX(${percent / 100})` }}
          />
        )}
      </button>
      <button
        type="button"
        onClick={() => save("image")}
        aria-label={imageLabel}
        aria-disabled={status.is === "saving"}
        title={imageLabel}
        data-state={image}
        className="save-key save-key-image"
      >
        <PictureIcon
          size={16}
          strokeWidth={2.6}
          className={image === "saving" ? "animate-spin" : undefined}
          aria-hidden
        />
        <span aria-hidden>PNG</span>
      </button>
    </div>
  );
}

export default memo(SaveStoryButton);
