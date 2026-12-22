"use client";

import { HEIGHT, WIDTH, captureScene, type Scene } from "./exportScene";
import { loadMedia, toPng } from "./exportStory";
import { clampStart, previewStart } from "./utils";

const FPS = 30;
const SAMPLE_RATE = 48_000;
const FADE_SEC = 0.25;
const VIDEO_CODEC = "avc";
const AUDIO_CODEC = "aac";

export interface VideoCut {
  /** Apple's 30s preview of the song: the only audio a browser is allowed to read */
  previewUrl: string | null;
  startSec: number;
  snippetSec: number;
  /** The player heard this very clip, so startSec is a position in it (not in the full song) */
  heardPreview: boolean;
}

/** `whyPng`: why a video turned into a picture */
export interface SavedStory {
  ext: "mp4" | "png";
  blob: Blob;
  whyPng?: "no-preview" | "unsupported" | "failed";
}

/** One play of the snippet, faded out over its last moments */
async function loadSnippet(
  url: string,
  { startSec, snippetSec, heardPreview }: VideoCut,
  signal: AbortSignal
): Promise<AudioBuffer> {
  const file = await (await loadMedia(url, "audio", signal)).arrayBuffer();
  // Offline contexts hold no audio hardware: nothing to close, no tap needed
  const clip = await new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(file);
  const start = heardPreview
    ? previewStart(startSec, clip.duration) // same rule as the player, even if the clip ends early
    : clampStart(startSec, clip.duration, snippetSec);
  const length = Math.min(snippetSec, clip.duration - start);

  const ctx = new OfflineAudioContext(2, Math.round(length * SAMPLE_RATE), SAMPLE_RATE);
  const source = ctx.createBufferSource();
  source.buffer = clip;
  const fade = ctx.createGain();
  fade.gain.setValueAtTime(1, Math.max(0, length - FADE_SEC));
  fade.gain.linearRampToValueAtTime(0, length);
  source.connect(fade).connect(ctx.destination);
  source.start(0, start);
  return ctx.startRendering();
}

async function canEncode() {
  const { QUALITY_HIGH, canEncodeAudio, canEncodeVideo } = await import("mediabunny");
  const [video, audio] = await Promise.all([
    canEncodeVideo(VIDEO_CODEC, { width: WIDTH, height: HEIGHT, quality: QUALITY_HIGH }),
    canEncodeAudio(AUDIO_CODEC, { numberOfChannels: 2, sampleRate: SAMPLE_RATE, quality: QUALITY_HIGH }),
  ]);
  return video && audio;
}

async function encode(
  { frame, paint }: Scene,
  audio: AudioBuffer,
  signal: AbortSignal,
  onProgress: (done: number) => void
): Promise<Blob> {
  const { AudioBufferSource, BufferTarget, Mp4OutputFormat, Output, QUALITY_HIGH, VideoSample, VideoSampleSource } =
    await import("mediabunny");
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const video = new VideoSampleSource({ codec: VIDEO_CODEC, quality: QUALITY_HIGH });
  const sound = new AudioBufferSource({ codec: AUDIO_CODEC, quality: QUALITY_HIGH });
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(sound);
  let picture = new VideoSample(frame, { timestamp: 0 });

  try {
    await output.start();
    const addSound = sound.add(audio).then(() => sound.close());
    const addFrames = (async () => {
      const total = Math.ceil(audio.duration * FPS);
      for (let i = 0; i < total; i++) {
        signal.throwIfAborted();
        const at = i / FPS;
        // A still picture is read from the canvas once; only its timestamp moves
        if (paint) {
          paint(at, total > 1 ? i / (total - 1) : 1, audio.duration);
          picture.close();
          picture = new VideoSample(frame, { timestamp: at });
        } else {
          picture.setTimestamp(at);
        }
        // The last frame is cut short so picture and sound end together
        picture.setDuration(Math.min(1 / FPS, audio.duration - at));
        await video.add(picture);
        onProgress((i + 1) / total);
      }
      video.close();
    })();
    await Promise.all([addSound, addFrames]);
    signal.throwIfAborted();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {}); // frees the encoders
    throw e;
  } finally {
    picture.close();
  }
  return new Blob([target.buffer!], { type: "video/mp4" });
}

/**
 * Saves the story on screen as an MP4 that lasts exactly one play of its
 * snippet. When the sound can't be had, the opening frame comes back as a
 * PNG: never a silent or broken video. Once the scene is captured the export no
 * longer needs the card, so the game can move on meanwhile.
 */
export async function renderStoryVideo(
  card: HTMLElement,
  cut: VideoCut,
  signal: AbortSignal,
  onProgress: (done: number) => void
): Promise<SavedStory> {
  const { previewUrl } = cut;
  // No download when there's nothing to play or nothing to encode it with
  const loadSound = async () => {
    if (!previewUrl) return "no-preview";
    return (await canEncode()) ? loadSnippet(previewUrl, cut, signal) : "unsupported";
  };
  const sound = loadSound();
  sound.catch(() => {}); // handled below, once the scene is safe
  const scene = await captureScene(card, cut.snippetSec);
  const openingPng = () => {
    scene.paint?.(0, 0, cut.snippetSec);
    return toPng(scene.frame);
  };
  signal.throwIfAborted();
  try {
    const audio = await sound;
    if (typeof audio === "string") return { ext: "png", blob: await openingPng(), whyPng: audio };
    return { ext: "mp4", blob: await encode(scene, audio, signal, onProgress) };
  } catch (e) {
    signal.throwIfAborted();
    console.warn("Story video failed, saving a picture instead", e);
    return { ext: "png", blob: await openingPng(), whyPng: "failed" };
  }
}
