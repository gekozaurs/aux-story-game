"""
Vercel Python function: GET /api/ytmusic?artist=...&title=...&dur=...
                    also GET /api/ytmusic?q=...  (free-text search: {"results": [...]})

Primary resolver for the music pipeline. Searches YouTube Music (unauthenticated)
for clean "song" results and returns the best match plus candidates.

Success (200):
  {"videoId", "title", "artist", "durationSec", "candidates": [...]}
Failure (4xx/5xx): {"error": "<code>", "message": "..."}
  The Next.js resolver treats any non-200 as "fall through to the next tier".

Env:
  MUSIC_YTMUSIC_ENABLED  "0"/"false"/"off" disables this endpoint (503)
  YTMUSIC_SHARED_SECRET  if set, requests must send header x-aux-secret with it
"""

from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
import json
import os
import re
import time
import unicodedata

try:
    from ytmusicapi import YTMusic
    _IMPORT_ERROR = None
except Exception as e:  # pragma: no cover - only when the dependency is missing
    YTMusic = None
    _IMPORT_ERROR = str(e)

_OFF = {"0", "false", "off", "no"}
_client = None  # reused across warm invocations


def _get_client():
    global _client
    if _client is None:
        _client = YTMusic()  # unauthenticated
    return _client


def _norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = s.replace("&", " and ")
    s = re.sub(r"[^\w\s]", " ", s, flags=re.UNICODE).replace("_", " ")
    return re.sub(r"\s+", " ", s).strip()


def _clean_title(t):
    # Drop "(feat. X)", "[Remastered 2011]", " - Radio Edit" style suffixes
    t = re.sub(r"\s*[\(\[][^\)\]]*(feat|ft\.|with |remaster|version|edit|mono|stereo)[^\)\]]*[\)\]]", "", t or "", flags=re.I)
    t = re.sub(r"\s+-\s+.*(remaster|version|edit|mono|stereo).*$", "", t, flags=re.I)
    return t.strip()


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
    artists = ", ".join(a.get("name", "") for a in (item.get("artists") or []) if a.get("name"))
    thumbs = item.get("thumbnails") or []
    return {
        "videoId": item.get("videoId"),
        "title": item.get("title") or "",
        "artist": artists,
        "album": (item.get("album") or {}).get("name"),
        "durationSec": _duration_seconds(item),
        "explicit": bool(item.get("isExplicit")),
        "thumbnail": thumbs[-1]["url"] if thumbs else None,
    }


_UNWANTED = ("live", "cover", "karaoke", "instrumental", "remix", "sped up", "slowed", "nightcore", "acoustic")


def _score(c, artist, title, dur):
    """Higher is better; None means reject."""
    if not c["videoId"]:
        return None
    if dur and c["durationSec"]:
        tol = max(10, round(dur * 0.07))
        diff = abs(c["durationSec"] - dur)
        if diff > tol:
            return None
        dur_bonus = 2 * (1 - diff / tol)
    else:
        dur_bonus = 0

    want_title = _norm(_clean_title(title))
    got_title = _norm(_clean_title(c["title"]))
    if want_title and (want_title in got_title or got_title in want_title):
        title_score = 4
    else:
        want_tokens = set(want_title.split())
        overlap = len(want_tokens & set(got_title.split())) / max(1, len(want_tokens))
        if overlap < 0.5:
            return None
        title_score = 3 * overlap

    primary_artist = _norm(re.split(r",|&| feat\.? | ft\.? | x ", artist or "", flags=re.I)[0])
    artist_score = 3 if primary_artist and primary_artist in _norm(c["artist"]) else 0

    penalty = 0
    raw_title = _norm(c["title"])
    want_raw = _norm(title)
    for w in _UNWANTED:
        if re.search(rf"\b{w}\b", raw_title) and not re.search(rf"\b{w}\b", want_raw):
            penalty += 4

    return title_score + artist_score + dur_bonus - penalty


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
            raw = _get_client().search(f"{artist} {title}".strip(), filter="songs", limit=5)
        except Exception as e:
            # Blocked, rate limited, changed response shape, network error...
            _client = None  # start fresh next time
            return self._send(502, {"error": "upstream_failed", "message": str(e)[:300]})

        candidates = [_normalize(i) for i in (raw or []) if i.get("videoId")]
        ranked = sorted(
            ((s, c) for c in candidates if (s := _score(c, artist, title, dur)) is not None),
            key=lambda sc: sc[0],
            reverse=True,
        )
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
                # Ranked matches first (best included), unmatched raw results excluded
                "candidates": [dict(c, score=round(s, 2)) for s, c in ranked],
            },
            cache="public, s-maxage=86400",
        )
