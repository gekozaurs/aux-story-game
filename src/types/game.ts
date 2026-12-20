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

export interface RoomSettings {
  rounds: number; // 2..5
  submitSeconds: number; // 60 | 90 | 0 (0 = unlimited)
  skips: number; // -1 unlimited, 0 disabled, 1..3
  snippetSeconds: 15 | 30;
  vibe: Vibe;
  customPool: string[]; // host-pasted image URLs
}

export const DEFAULT_SETTINGS: RoomSettings = {
  rounds: 3,
  submitSeconds: 60,
  skips: 2,
  snippetSeconds: 15,
  vibe: "all",
  customPool: [],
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
  history: HistoryEntry[];
  created_at: string;
}

export interface Player {
  id: string;
  room_code: string;
  name: string;
  color: string;
  score: number;
  joined_at: string;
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
}

export interface Vote {
  id: string;
  room_code: string;
  round: number;
  voter_id: string;
  submission_id: string;
  created_at: string;
}

/** Saved at the end of each round for the final recap carousel */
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

export const POINTS_PER_VOTE = 100;