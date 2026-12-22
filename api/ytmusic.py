"""
Vercel Python function: GET /api/ytmusic?artist=...&title=...&dur=...
                    also GET /api/ytmusic?q=...  (free-text search: {"results": [...]})

Primary resolver for the music pipeline. Searches YouTube Music (unauthenticated)
for clean "song" results, then (only on a miss) for uploaded videos, and returns
the best match plus candidates.

Success (200):
  {"videoId", "title", "artist", "durationSec", "via": "songs"|"videos", "candidates": [...]}
Failure (4xx/5xx): {"error": "<code>", "message": "..."}
  The Next.js resolver treats any non-200 as "fall through to the next tier".

Env:
  MUSIC_YTMUSIC_ENABLED  "0"/"false"/"off" disables this endpoint (503)
  YTMUSIC_SHARED_SECRET  if set, requests must send header x-aux-secret with it
"""

from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
import functools
import json
import os
import re
import time
import unicodedata

try:
    import requests
    from ytmusicapi import YTMusic
    _IMPORT_ERROR = None
except Exception as e:  # pragma: no cover - only when the dependency is missing
    YTMusic = None
    _IMPORT_ERROR = str(e)

_OFF = {"0", "false", "off", "no"}
_client = None  # reused across warm invocations
# Per request to YouTube Music (typical: 0.3-0.8s). ytmusicapi's own default is 30s.
_UPSTREAM_TIMEOUT_S = 2


def _get_client():
    global _client
    if _client is None:
        session = requests.Session()
        session.request = functools.partial(session.request, timeout=_UPSTREAM_TIMEOUT_S)
        _client = YTMusic(requests_session=session)  # unauthenticated
    return _client


# The matching rules below (_norm to _score) mirror src/lib/music/match.ts.
# Change both together.

# Letters NFKD leaves alone, so "Altın Gün" and "Altin Gün" compare equal
_LETTERS = str.maketrans({"ı": "i", "ø": "o", "ł": "l", "đ": "d", "ß": "ss", "æ": "ae", "œ": "oe"})


def _norm(s):
    """Lowercase, Latin accents stripped, punctuation to spaces. Other scripts stay as they are."""
    s = s or ""
    out = re.sub(r"[\u0300-\u036f]", "", unicodedata.normalize("NFKD", s))
    out = unicodedata.normalize("NFC", out).lower().translate(_LETTERS)
    out = re.sub(r"[^\w\s]", " ", out.replace("&", " and ")).replace("_", " ")
    return re.sub(r"\s+", " ", out).strip() or s.strip().lower()  # all symbols: keep them


# Words that mean "a different recording". Tested on _norm()'d text.
_VERSIONS = {
    name: re.compile(rf"\b(?:{pattern})\b", re.ASCII)
    for name, pattern in {
        "live": r"live|concert|sessions?|performs|unplugged|tiny desk|kexp",
        "remix": r"remix|rework|mashup|bootleg",
        "hardtekk": r"hardtekk?|tekk|hardstyle",
        "slowed": r"slowed|reverb",
        "sped-up": r"sped up|speed up|nightcore",
        "instrumental": r"instrumental|backing track|type beat",
        "karaoke": r"karaoke|tribute|made (?:popular|famous) by|originally performed|in the style of",
        "cover": r"cover|covered",
        "acoustic": r"acoustic",
        "a-cappella": r"a ?capp?ella",
        "piano": r"piano (?:version|cover|tutorial)",
        "extended": r"extended",
        "demo": r"demo",
        "re-recording": r"taylor s version|re ?record(?:ed|ing)",
        "8d": r"8d",
        "bass-boosted": r"bass boost(?:ed)?",
        "reaction": r"reaction",
    }.items()
}


def _versions(s):
    n = _norm(s)
    return {name for name, rx in _VERSIONS.items() if rx.search(n)}


_HARMLESS_BRACKET = re.compile(
    r"\s*[(\[](?:\s*(?:(?:feat|ft|featuring|with|from|explicit|clean|mono|stereo)\b"
    r"|(?:single|album|original) version|original mix|radio edit|bonus track)"
    r"|[^)\]]*\bremaster)[^)\]]*[)\]]",
    re.I,
)
_HARMLESS_SUFFIX = re.compile(
    r"\s+[-–—]\s+(?:(?:feat|ft)\b.*|[^-–—]*\bremaster.*|(?:single|album|original) version"
    r"|original mix|radio edit|bonus track|explicit|clean|mono|stereo)\s*$",
    re.I,
)


def _clean_title(t):
    """Drop tags that don't change the recording: "(feat. X)", "[Remastered 2011]", " - Radio Edit".
    "(Taylor's Version)" and "[Extended Version]" stay: they are different songs."""
    keep_versions = lambda m: m.group(0) if _versions(m.group(0)) else ""  # noqa: E731
    return _HARMLESS_SUFFIX.sub(keep_versions, _HARMLESS_BRACKET.sub(keep_versions, t or "")).strip()


def _artist_parts(artist):
    """Every credited name, first one first."""
    parts = re.split(r",\s*|\s&\s|\s(?:feat|ft)\.?\s|\sx\s", artist or "", flags=re.I)
    return [_norm(p) for p in parts if p.strip()]


def _duration_seconds(item):
    if isinstance(item.get("duration_seconds"), (int, float)):
        return int(item["duration_seconds"])
    d = item.get("duration") or ""
    try:
        parts = [int(p) for p in d.split(":")]
    except ValueError:
        return 0
    total = 0
    for p in parts:
        total = total * 60 + p
    return total


def _normalize(item):
    names = [a["name"] for a in (item.get("artists") or []) if a.get("name")]
    thumbs = item.get("thumbnails") or []
    return {
        "videoId": item.get("videoId"),
        "title": item.get("title") or "",
        "artist": ", ".join(names),
        "artists": names,
        "album": (item.get("album") or {}).get("name"),
        "durationSec": _duration_seconds(item),
        "explicit": bool(item.get("isExplicit")),
        "thumbnail": thumbs[-1]["url"] if thumbs else None,
    }


def _squash(s):
    return s.replace(" ", "")


def _has_name(hay, name):
    """`name` as whole words (any position for scripts that don't space words)."""
    return f" {name} " in f" {hay} " if name.isascii() else name in hay


def _song_credit(c, name):
    """Catalog songs list their artists, so a name must match one exactly. The
    title is no proof: karaoke tracks say "Made Popular By Drake"."""
    listed = [c["artist"], *c["artists"], *(p for a in c["artists"] for p in _artist_parts(a))]
    return 3 if _squash(name) in {_squash(_norm(a)) for a in listed} else 0


def _video_credit(c, name, title):
    """Uploads: by channel (3) or in the video title (2)."""
    channel = re.sub(r"(vevo| topic| official)$", "", _norm(c["artist"])).strip()
    s, ch = _squash(name), _squash(channel)
    if _has_name(channel, name) or ch == s or (len(s) >= 5 and ch.startswith(s)):
        return 3
    # Take the song's own name out first, so a song named like the artist proves nothing
    rest = re.sub(r"\s+", " ", _norm(c["title"]).replace(_norm(_clean_title(title)), " ", 1))
    return 2 if _has_name(rest, name) else 0


def _artist_score(c, artist, title, is_video):
    """0 = not this artist. One less when only a featured artist is named."""
    parts = _artist_parts(artist)
    if not parts:
        return 1  # no artist asked for: nothing to check
    credit = (lambda n: _video_credit(c, n, title)) if is_video else (lambda n: _song_credit(c, n))
    main = max(credit(_norm(artist)), credit(parts[0]))
    if main:
        return main
    guest = max((credit(p) for p in parts[1:] if len(p) > 1), default=0)
    return guest - 1 if guest else 0


def _title_words(title):
    """The song's own words: no version words ("hardtekk"), no censored ones ("N***a")."""
    t = _norm(re.sub(r"\S*\*\S*", " ", _clean_title(title)))
    for rx in _VERSIONS.values():
        t = rx.sub(" ", t, count=1)
    return set(t.split())


def _score(c, artist, title, dur, is_video=False):
    """Higher is better; None means reject. The artist must be credited, the length
    must fit, and both must be the same version (a remix only matches a remix)."""
    if not c["videoId"]:
        return None
    dur_bonus = 0
    if dur and c["durationSec"]:
        tol = max(10, int(dur * 0.07 + 0.5))
        diff = abs(c["durationSec"] - dur)
        if diff > tol:
            return None
        dur_bonus = 2 * (1 - diff / tol)

    want_versions, got_versions = _versions(title), _versions(c["title"])
    # A band called "Live" isn't a live take
    if want_versions - got_versions or got_versions - want_versions - _versions(artist):
        return None

    artist_score = _artist_score(c, artist, title, is_video)
    if not artist_score:
        return None

    want_title, got_title = _norm(_clean_title(title)), _norm(_clean_title(c["title"]))
    if want_title == got_title:
        title_score = 5
    elif want_title and got_title and (want_title in got_title or got_title in want_title):
        title_score = 4
    else:
        want_words = _title_words(title)
        overlap = len(want_words & _title_words(c["title"])) / max(1, len(want_words))
        if overlap <= 0.5:
            return None
        title_score = 3 * overlap

    bonus = 0
    if is_video:
        raw = _norm(c["title"])
        if re.search(r"\s[-–—]\s*Topic$", c["artist"], re.I):
            bonus += 3
        if "official audio" in raw:
            bonus += 2
        elif "official video" in raw or "official music video" in raw:
            bonus += 1
        if "lyric" in raw:
            bonus -= 1
        if re.search(r"\bclean\b", raw) and not re.search(r"\bclean\b", _norm(title)):
            bonus -= 1

    return title_score + artist_score + dur_bonus + bonus


def _find(artist, title, dur):
    """Search "songs", then "videos" only if no song matched (covers, older and
    local uploads often exist only as videos). Returns (via, ranked, raw candidates)."""
    seen = []
    for via in ("songs", "videos"):
        raw = _get_client().search(f"{artist} {title}".strip(), filter=via, limit=5)
        candidates = [_normalize(i) for i in (raw or []) if i.get("videoId")]
        seen += candidates
        ranked = sorted(
            ((s, c) for c in candidates if (s := _score(c, artist, title, dur, via == "videos")) is not None),
            key=lambda sc: sc[0],
            reverse=True,
        )
        if ranked:
            return via, ranked, seen
    return None, [], seen


class handler(BaseHTTPRequestHandler):
    def _send(self, status, payload, cache=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", cache or "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        global _client
        if os.environ.get("MUSIC_YTMUSIC_ENABLED", "").strip().lower() in _OFF:
            return self._send(503, {"error": "disabled", "message": "ytmusic resolver is turned off"})

        secret = os.environ.get("YTMUSIC_SHARED_SECRET")
        if secret and self.headers.get("x-aux-secret") != secret:
            return self._send(401, {"error": "unauthorized", "message": "missing or wrong x-aux-secret"})

        if YTMusic is None:
            return self._send(500, {"error": "dependency_missing", "message": _IMPORT_ERROR})

        qs = parse_qs(urlparse(self.path).query)

        # Warm-up ping (sent when a round starts): pay the cold start and the
        # YouTube Music visitor-id fetch (~0.8s) now, not on the first real pick
        if qs.get("warm"):
            t0 = time.perf_counter()
            try:
                _get_client().headers  # noqa: B018 - property fetches the visitor id once
                ok = True
            except Exception:
                _client = None
                ok = False
            return self._send(200, {"warm": ok, "ms": round((time.perf_counter() - t0) * 1000)})

        # Free-text song search (song search box fallback): raw "songs" results,
        # YouTube Music's own ranking and typo tolerance, no scoring
        query = (qs.get("q", [""])[0] or "").strip()[:100]
        if query:
            try:
                raw = _get_client().search(query, filter="songs", limit=10)
            except Exception as e:
                _client = None
                return self._send(502, {"error": "upstream_failed", "message": str(e)[:300]})
            results = [_normalize(i) for i in (raw or []) if i.get("videoId")][:10]
            return self._send(200, {"results": results}, cache="public, s-maxage=3600")

        artist = (qs.get("artist", [""])[0] or "").strip()[:200]
        title = (qs.get("title", [""])[0] or "").strip()[:200]
        try:
            dur = int(float(qs.get("dur", ["0"])[0] or 0))
        except ValueError:
            dur = 0
        if not title:
            return self._send(400, {"error": "bad_request", "message": "title is required"})

        try:
            via, ranked, candidates = _find(artist, title, dur)
        except Exception as e:
            # Blocked, rate limited, changed response shape, network error...
            _client = None  # start fresh next time
            return self._send(502, {"error": "upstream_failed", "message": str(e)[:300]})

        if not ranked:
            return self._send(404, {"error": "no_match", "message": "no song matched", "candidates": candidates})

        best = ranked[0][1]
        return self._send(
            200,
            {
                "videoId": best["videoId"],
                "title": best["title"],
                "artist": best["artist"],
                "durationSec": best["durationSec"],
                "via": via,
                # Ranked matches first (best included), unmatched raw results excluded
                "candidates": [dict(c, score=round(s, 2)) for s, c in ranked],
            },
            cache="public, s-maxage=86400",
        )
