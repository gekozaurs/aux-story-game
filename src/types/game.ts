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

export const REACTIONS = ["🔥", "😭", "💀", "💯", "🥀"] as const;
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
  customPool: string[]; // host-pasted image URLs
  anonymous: boolean; // hide who made each story until the final reveal
}

export const DEFAULT_SETTINGS: RoomSettings = {
  rounds: 3,
  submitSeconds: 60,
  skips: 2,
  snippetSeconds: 15,
  vibe: "all",
  customPool: [],
  anonymous: false,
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

export interface TrackResult {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSec: number;
}
