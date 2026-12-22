import type { TrackResult } from "@/types/game";

const yt = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Fallback tracks, used only when the iTunes search itself fails. Real, public video IDs. */
export const MOCK_TRACKS: TrackResult[] = ([
  { videoId: "fJ9rUzIMcZQ", title: "Bohemian Rhapsody", artist: "Queen", durationSec: 359, thumbnail: yt("fJ9rUzIMcZQ") },
  { videoId: "JGwWNGJdvx8", title: "Shape of You", artist: "Ed Sheeran", durationSec: 264, thumbnail: yt("JGwWNGJdvx8") },
  { videoId: "RgKAFK5djSk", title: "See You Again", artist: "Wiz Khalifa ft. Charlie Puth", durationSec: 237, thumbnail: yt("RgKAFK5djSk") },
  { videoId: "OPf0YbXqDm0", title: "Uptown Funk", artist: "Mark Ronson ft. Bruno Mars", durationSec: 270, thumbnail: yt("OPf0YbXqDm0") },
  { videoId: "60ItHLz5WEA", title: "Faded", artist: "Alan Walker", durationSec: 212, thumbnail: yt("60ItHLz5WEA") },
  { videoId: "hT_nvWreIhg", title: "Counting Stars", artist: "OneRepublic", durationSec: 259, thumbnail: yt("hT_nvWreIhg") },
  { videoId: "YQHsXMglC9A", title: "Hello", artist: "Adele", durationSec: 367, thumbnail: yt("YQHsXMglC9A") },
  { videoId: "09R8_2nJtjg", title: "Sugar", artist: "Maroon 5", durationSec: 301, thumbnail: yt("09R8_2nJtjg") },
  { videoId: "lp-EO5I60KA", title: "Thinking Out Loud", artist: "Ed Sheeran", durationSec: 281, thumbnail: yt("lp-EO5I60KA") },
  { videoId: "CevxZvSJLk8", title: "Roar", artist: "Katy Perry", durationSec: 270, thumbnail: yt("CevxZvSJLk8") },
  { videoId: "kJQP7kiw5Fk", title: "Despacito", artist: "Luis Fonsi ft. Daddy Yankee", durationSec: 282, thumbnail: yt("kJQP7kiw5Fk") },
  { videoId: "dQw4w9WgXcQ", title: "Never Gonna Give You Up", artist: "Rick Astley", durationSec: 213, thumbnail: yt("dQw4w9WgXcQ") },
] satisfies TrackResult[]).map((t) => ({ ...t, source: "youtube" as const, itunesId: null, previewUrl: null, altVideoIds: [] }));

/**
 * Reliable vertical placeholder images (picsum.photos seeded, 9:16).
 * Replace with your own favourite aesthetic URLs any time.
 */
const seeds = [
  "winterstreet", "latenightcity", "coastalsunset", "moodycafe", "filmgrain",
  "neonrain", "quietharbor", "fogmorning", "rooftopdusk", "vintagebus",
  "snowpine", "amberlight", "lakecabin", "metrolines", "dunewind",
  "cinemalobby", "tealdusk", "pastelwall", "nightmarket", "oldtown",
];
export const MOCK_IMAGES: string[] = seeds.map(
  (s) => `https://picsum.photos/seed/${s}/1080/1920`
);