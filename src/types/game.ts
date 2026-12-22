export type Phase =
  | "LOBBY"
  | "SUBMISSION"
  | "VOTING"
  | "ROUND_RESULTS"
  | "GAME_OVER";

export type Vibe =
  | "all"
  | "late-night-city"
  | "winter-minimal"
  | "golden-hour"
  | "indie-film";

export type StickerPreset = "vinyl" | "album" | "pill" | "none";

export const STICKER_PRESETS: { value: StickerPreset; label: string }[] = [
  { value: "vinyl", label: "Vinyl" },
  { value: "album", label: "Album card" },
  { value: "pill", label: "Small pill" },
  { value: "none", label: "No sticker" },
];

export type FilterKey =
  | "normal"
  | "clarendon"
  | "golden"
  | "vintage"
  | "moody"
  | "matte"
  | "noir";

/** Instagram-style photo filters, in swipe order */
export const FILTERS: { key: FilterKey; label: string; css: string }[] = [
  { key: "normal", label: "Normal", css: "none" },
  { key: "clarendon", label: "Clarendon", css: "contrast(1.2) saturate(1.35)" },
  { key: "golden", label: "Golden", css: "sepia(0.25) saturate(1.3) brightness(1.05)" },
  { key: "vintage", label: "Vintage", css: "contrast(0.9) brightness(1.1) saturate(0.8) sepia(0.15)" },
  { key: "moody", label: "Moody", css: "contrast(1.1) saturate(0.85) hue-rotate(-10deg) brightness(0.95)" },
  { key: "matte", label: "Soft Matte", css: "brightness(1.06) contrast(0.88) saturate(0.92)" },
  { key: "noir", label: "Noir", css: "grayscale(1) contrast(1.2)" },
];

export const filterCss = (k: FilterKey | null | undefined) =>
  FILTERS.find((f) => f.key === k)?.css ?? "none";

/** Freeform sticker size limits (pinch / corner handles) */
export const STICKER_MIN_SCALE = 0.4;
export const STICKER_MAX_SCALE = 2.2;

/** How a story looks: sticker preset/position/size + photo filter */
export interface StoryLook {
  sticker: StickerPreset;
  /** Sticker center in % of the frame; null = the preset's default spot */
  x: number | null;
  y: number | null;
  scale: number;
  /** Degrees, clockwise */
  rotation: number;
  filter: FilterKey;
}

export const DEFAULT_LOOK: StoryLook = {
  sticker: "vinyl",
  x: null,
  y: null,
  scale: 1,
  rotation: 0,
  filter: "normal",
};

/** Where a sticker sits when the player hasn't moved it */
export function stickerHome(sticker: StickerPreset): { x: number; y: number } {
  return sticker === "pill" ? { x: 50, y: 64 } : { x: 50, y: 50 };
}

export function lookOf(s: {
  sticker: StickerPreset;
  sticker_x: number | null;
  sticker_y: number | null;
  sticker_scale: number | null;
  sticker_rotation: number | null;
  filter: FilterKey | null;
}): StoryLook {
  return {
    sticker: s.sticker,
    x: s.sticker_x,
    y: s.sticker_y,
    scale: s.sticker_scale ?? 1,
    rotation: s.sticker_rotation ?? 0,
    filter: s.filter ?? "normal",
  };
}

export interface ImageSources {
  default: boolean;
  boards: boolean;
  custom: boolean;
}

export const DEFAULT_IMAGE_SOURCES: ImageSources = { default: true, boards: true, custom: true };

export interface RoomImage {
  id: string;
  room_code: string;
  added_by: string;
  url: string;
  kind: "url" | "upload";
  storage_path: string | null;
  created_at: string;
}

export const REACTIONS =["🔥", "😭", "💀", "💯", "🥀"] as const;
export type Reaction = (typeof REACTIONS)[number];

export const MAX_BOARDS = 5;
export const MIN_HEARTS = 1;
export const MAX_HEARTS = 10;

export interface RoomSettings {
  rounds: number; // 2..5
  submitSeconds: number; // 60 | 90 | 0 (0 = unlimited)
  skips: number; // -1 unlimited, 0 disabled, 1..3
  snippetSeconds: 15 | 30;
  vibe: Vibe;
  /** Legacy host-pasted URL list. Replaced by room_images; no longer used. */
  customPool: string[];
  anonymous: boolean; // hide who made each story until the final reveal
  /** Round Complete: show the ranked hearts leaderboard (host toggle). Missing = off. */
  showRoundLeaderboard?: boolean;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  rounds: 3,
  submitSeconds: 60,
  skips: 2,
  snippetSeconds: 15,
  vibe: "all",
  customPool: [],
  anonymous: false,
  showRoundLeaderboard: false,
};

export interface Room {
  code: string;
  host_id: string;
  phase: Phase;
  settings: RoomSettings;
  round: number; // 1-based during game, 0 in lobby
  image_url: string | null;
  phase_ends_at: string | null;
  skips_used: number;
  /** Legacy: per-round winners from the old single-vote mode. No longer written. */
  history: HistoryEntry[];
  created_at: string;
  /** VOTING: submission ids in play order, and which one is playing now */
  story_order: string[];
  current_story_index: number;
  story_started_at: string | null; // set by the database
  round_started_at: string | null; // set by the database
  /** Player ids who voted to skip the current photo */
  skip_votes: string[];
  /** Images already shown in this room (kept across games until the pool runs out) */
  used_images: string[];
  /** Why the game ended early (e.g. not enough players), if it did */
  ended_reason: string | null;
  /** Which photo sources are pooled (kept across "Play again") */
  image_sources: ImageSources;
}

export interface Player {
  id: string;
  room_code: string;
  name: string;
  color: string;
  score: number; // legacy, unused: totals are computed from ratings
  joined_at: string;
  /** false = left or disconnected. Their row is kept so they can rejoin. */
  active: boolean;
  left_at: string | null;
}

export interface Submission {
  id: string;
  room_code: string;
  round: number;
  player_id: string;
  video_id: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration_sec: number;
  start_sec: number;
  created_at: string;
  sticker: StickerPreset;
  /** The round's photo, copied in by the database when the song is locked */
  image_url: string | null;
  submitted_at: string; // set by the database
  round_started_at: string | null; // set by the database
  sticker_x: number | null;
  sticker_y: number | null;
  sticker_scale: number;
  sticker_rotation: number;
  filter: FilterKey;
  /** Where the audio comes from: a YouTube video, or a labeled iTunes 30s preview */
  source: TrackSource;
  /** iTunes 30s clip. Plays when source = "preview" (video_id is "" then); otherwise only used to save the story as a video */
  preview_url: string | null;
  /** Backup YouTube ids if video_id won't play */
  alt_video_ids: string[];
  itunes_id: number | null;
}

export interface Rating {
  id: string;
  room_code: string;
  round: number;
  submission_id: string;
  author_id: string;
  rater_id: string;
  hearts: number; // 1..10
  created_at: string;
}

export interface RoomBoard {
  id: string;
  room_code: string;
  url: string;
  rss_url: string;
  label: string;
  added_by: string;
  enabled: boolean;
  created_at: string;
}

/** Legacy shape of rooms.history entries */
export interface HistoryEntry {
  round: number;
  image_url: string;
  winner_name: string;
  votes: number;
  video_id: string;
  title: string;
  artist: string;
  thumbnail: string;
  start_sec: number;
  snippet_seconds: number;
}

export type TrackSource = "youtube" | "preview";

export interface TrackResult {
  /**
   * YouTube video id. Empty for catalog (iTunes) search hits until
   * /api/music/resolve fills it in.
   */
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec: number;
  album?: string | null;
  itunesId?: number | null;
  /** iTunes 30s preview (last-resort audio) */
  previewUrl?: string | null;
  explicit?: boolean;
  /** Set once resolved: "youtube" plays videoId, "preview" plays previewUrl */
  source?: TrackSource;
  altVideoIds?: string[];
}

/** Response of GET /api/music/resolve */
export type ResolveResult =
  | {
      source: "youtube";
      videoId: string;
      altVideoIds: string[];
      resolver: "cache" | "ytmusic" | "youtube_api" | "yt_search";
      title: string;
      artist: string;
      durationSec: number;
      thumbnail: string;
      itunesId: number | null;
    }
  | {
      source: "preview";
      previewUrl: string;
      /** Always shown to players so a 30s clip isn't mistaken for the full song */
      label: string;
      resolver: "itunes";
      title: string;
      artist: string;
      /** Length of the preview clip, not the song */
      durationSec: number;
      thumbnail: string;
      itunesId: number | null;
      /** A YouTube tier failed rather than found nothing: asking again may work */
      retryable: boolean;
    };
