from backend.components.elements.parameters import Parameter, DataElement
import hashlib
import os
import pickle
import tempfile
import threading
import time
from urllib.parse import unquote, urlparse

import numpy as np
import soundfile as sf
import static_ffmpeg
from queue import SimpleQueue, Empty
from yt_dlp import YoutubeDL

from backend.updatable.updatable import AudioUpdatable
from config import SAMPLE_RATE
from backend.components.elements.element_value import ElementValue

from backend.overrides.CNode import CNode

class SCPlaylistPlayer(CNode, AudioUpdatable):
    """Download, cache, and control playback of a SoundCloud playlist.

    No input terminals; configure `playlist_url`, browser/profile cookies,
    `prefetch_seconds`, and `cache`. Outputs `audio` shaped (samples, 2),
    `sample_rate` in Hz, and changing `enqueue_token` connect to StreamPlayer
    inputs. Play/seek publishes remaining track audio; pause publishes empty
    audio. Call `start()` to load the playlist in the background.
    `c_update()` applies worker results on the processing thread."""

    nodeName = "SCPlaylistPlayer"
    ui = {
        "title": "SCPlaylist Player",
        "description": "Download, cache, and control playback of a SoundCloud playlist.",
        "category": "player",
        "fields": [
            {"name": "playlist_url", "control": "text"},
            {"name": "browser", "control": "text"},
            {"name": "profile", "control": "text"},
            {"name": "prefetch_seconds", "control": "slider", "unit": "s"},
            {"name": "cache", "control": "switch"},
        ],
        "views": [
            {"kind": "playlist"},
            {"kind": "history", "data": "audio", "label": "Audio", "open": False},
            {"kind": "meter", "data": "sample_rate", "label": "Sample rate", "open": False},
            {"kind": "meter", "data": "enqueue_token", "label": "Enqueue token", "open": False},
        ],
    }
    entries_cache_path = os.path.expanduser("~/.cache/led/sc_playlist_entries.pkl")
    tracks_cache_path = os.path.expanduser("~/.cache/led/sc_playlist_tracks.pkl")

    def __init__(self, playlist_url="https://soundcloud.com/trg-electro/sets/led", browser="chrome", profile="Default", prefetch_seconds=10, cache=True, alias=None):
        super().__init__(self.nodeName, {name: {"io": "out"} for name in ("audio", "sample_rate", "enqueue_token", "genre")}, alias=alias)
        self.playlist_url = Parameter(self, 'playlist_url', playlist_url, kind='text')
        self.browser = Parameter(self, 'browser', browser, kind='text')
        self.profile = Parameter(self, 'profile', profile, kind='text')
        self.prefetch_seconds = Parameter(self, 'prefetch_seconds', float(prefetch_seconds), minimum=0, maximum=300)
        self.cache = Parameter(self, 'cache', bool(cache), kind='boolean')
        self.audio = DataElement(self, 'audio', ElementValue(np.zeros((0, 2), dtype=np.float32)))
        self.sample_rate = DataElement(self, 'sample_rate', ElementValue(0))
        self.enqueue_token = DataElement(self, 'enqueue_token', ElementValue(0))
        self.genre = DataElement(self, 'genre', '')
        self._events = SimpleQueue()
        self.loading = False
        self._thread = None
        self._stop_event = threading.Event()
        self._data_lock = threading.Lock()
        self._tracks = []
        self._entries = []
        self._seek_ratios = []
        self._current_track_index = -1
        self._is_playing = False
        self._track_started_at = 0.0
        self._track_start_position = 0.0

    @staticmethod
    def migrate_parameters(parameters):
        return {name: value for name, value in parameters.items() if name != "offline_pipelines"}

    def _ydl_opts(self):
        opts = {"quiet": True, "format": "bestaudio"}
        browser = str(self.browser.value).strip()
        profile = str(self.profile.value).strip()
        if browser:
            opts["cookiesfrombrowser"] = (browser, profile) if profile else (browser,)
        return opts

    @staticmethod
    def _load_cache(path):
        try:
            with open(path, "rb") as f:
                return pickle.load(f)
        except Exception:
            return {}

    @staticmethod
    def _save_cache(path, cache):
        directory = os.path.dirname(path)
        os.makedirs(directory, exist_ok=True)
        file = tempfile.NamedTemporaryFile(dir=directory, delete=False)
        try:
            with file:
                pickle.dump(cache, file)
            os.replace(file.name, path)
        finally:
            if os.path.exists(file.name):
                os.unlink(file.name)

    @classmethod
    def _track_cache_key(cls, track_url, opts):
        return hashlib.sha256(f"{track_url}|{repr(sorted(opts.items()))}".encode()).hexdigest()

    @classmethod
    def _download_track(cls, entry, opts, use_cache=True, cache=None, *, on_progress=None):
        track_url = entry.get("url")
        if not track_url:
            return np.zeros((0, 2), dtype=np.float32), SAMPLE_RATE
        key = cls._track_cache_key(track_url, opts)
        cache = cache if cache is not None else (cls._load_cache(cls.tracks_cache_path) if use_cache else {})
        if key in cache:
            audio, sample_rate, *metadata = cache[key]
            if metadata and metadata[0] is not None:
                entry["genres"] = metadata[0]
            return audio, sample_rate
        with tempfile.TemporaryDirectory() as tmp:
            static_ffmpeg.add_paths()
            download_opts = dict(opts)
            download_opts["outtmpl"] = os.path.join(tmp, "track.%(ext)s")
            download_opts["postprocessors"] = [{"key": "FFmpegExtractAudio", "preferredcodec": "wav", "preferredquality": "0"}]
            if on_progress is not None:
                last = None

                def report(event):
                    nonlocal last
                    total = event.get("total_bytes") or event.get("total_bytes_estimate")
                    if total and event.get("status") == "downloading":
                        percent = min(99, int(100 * (event.get("downloaded_bytes") or 0) / total))
                        if last != percent:
                            last = percent
                            on_progress(percent)

                download_opts["progress_hooks"] = [report]
            with YoutubeDL(download_opts) as downloader:
                info = downloader.extract_info(track_url, download=True)
            genres = cls._track_genres(info)
            audio, sample_rate = sf.read(os.path.join(tmp, "track.wav"), dtype="float32", always_2d=True)
            if audio.shape[1] == 1:
                audio = np.repeat(audio, 2, axis=1)
            result = audio, int(sample_rate)
        entry["genres"] = genres
        cache[key] = (*result, genres)
        return result

    @staticmethod
    def _track_genres(info):
        return tuple(genre for genre in (info.get("genres") or ()) if genre)

    @staticmethod
    def track_genre(entry):
        return next(iter(entry.get("genres") or ()), "")

    @staticmethod
    def _entry_metadata(entry):
        url = entry.get("url", "")
        parts = [part for part in urlparse(url).path.split("/") if part]
        return {
            "artist": unquote(parts[0].replace("-", " ")) if parts else entry.get("uploader", ""),
            "title": unquote(parts[1].replace("-", " ")) if len(parts) > 1 else entry.get("title", ""),
            "duration": float(entry.get("duration") or 0),
        }

    @staticmethod
    def _extract_entries(url, opts):
        playlist_opts = dict(opts)
        playlist_opts.update(extract_flat="in_playlist", lazy_playlist=True)
        with YoutubeDL(playlist_opts) as ydl:
            return ydl.extract_info(url, download=False).get("entries", [])

    def _prepare_entries(self, entries, opts, stop_event):
        return list(entries)

    def _worker(self, playlist_url, opts, stop_event, events, prefetch):
        try:
            entries_cache = self._load_cache(self.entries_cache_path) if bool(self.cache.value) else {}
            entries_key = hashlib.sha256(f"{playlist_url}|{repr(sorted(opts.items()))}".encode()).hexdigest()
            entries = entries_cache.get(entries_key)
            if entries is None:
                entries = list(self._extract_entries(playlist_url, opts))
                entries_cache[entries_key] = entries
                if bool(self.cache.value):
                    self._save_cache(self.entries_cache_path, entries_cache)
            entries = self._prepare_entries(entries, opts, stop_event)
        except Exception:
            events.put(("loading", False))
            return
        if stop_event.is_set():
            return
        events.put(("playlist", entries))
        if not prefetch or self.prefetch_seconds.value <= 0:
            events.put(("loading", False))
            return
        track_cache = self._load_cache(self.tracks_cache_path) if bool(self.cache.value) else {}
        prefetched_seconds = 0.0
        for index, entry in enumerate(entries):
            if stop_event.is_set():
                break
            if prefetched_seconds >= float(self.prefetch_seconds.value):
                break
            events.put(("download", (entry, "downloading")))
            try:
                track = self._download_track(entry, opts, bool(self.cache.value), track_cache)
            except Exception:
                events.put(("download", (entry, "failed")))
                continue
            prefetched_seconds += float(entry.get("duration") or 0.0)
            events.put(("track", (entry, track)))
        if bool(self.cache.value):
            self._save_cache(self.tracks_cache_path, track_cache)
        events.put(("loading", False))

    def add_music(self, entry):
        threading.Thread(target=self._add_worker, args=(entry, self._events), daemon=True).start()

    def _add_worker(self, entry, events, *, existing=False, on_progress=None):
        try:
            opts = self._ydl_opts()
            track_cache = self._load_cache(self.tracks_cache_path) if bool(self.cache.value) else {}
            cached_tracks = len(track_cache)
            progress = {"on_progress": on_progress} if on_progress is not None else {}
            track = self._download_track(entry, opts, bool(self.cache.value), track_cache, **progress)
            if bool(self.cache.value) and len(track_cache) != cached_tracks:
                self._save_cache(self.tracks_cache_path, track_cache)
        except Exception:
            events.put(("loading", False))
            return False
        events.put(("track" if existing else "add", (entry, track)))
        return True

    def remove_music(self, index):
        with self._data_lock:
            if not 0 <= index < len(self._entries):
                return
            self._entries.pop(index)
            self._tracks.pop(index)
            self._seek_ratios.pop(index)

    def _drain_events(self):
        while True:
            try:
                kind, value = self._events.get_nowait()
            except Empty:
                return
            if kind == "loading":
                self.loading = value
            elif kind == "playlist":
                self._entries = value
                for entry in value:
                    entry["_download_state"] = "queued"
                self._tracks = [None] * len(value)
                self._seek_ratios = [0.0] * len(value)
            elif kind == "download":
                entry, status = value
                entry["_download_state"] = status
            elif kind == "add":
                entry, track = value
                self._entries.append(entry)
                self._tracks.append(track)
                self._seek_ratios.append(0.0)
            elif kind == "track":
                entry, track = value
                index = next((at for at, item in enumerate(self._entries) if item is entry), None)
                if index is not None:
                    self._tracks[index] = track
                    entry["_download_state"] = "ready"

    def on_play_requested(self, index):
        with self._data_lock:
            track = self._tracks[index]
            genre = self.track_genre(self._entries[index])
            ratio = self._seek_ratios[index]
            if ratio >= 1:
                ratio = self._seek_ratios[index] = 0.0
            self._current_track_index = index
        if track is None:
            return
        audio, sample_rate = track
        start = int(ratio * audio.shape[0])
        self._track_start_position = start / float(sample_rate or SAMPLE_RATE)
        self._track_started_at = time.monotonic()
        self.audio.value = audio[start:]
        self.sample_rate.value = int(sample_rate)
        self.genre.value = genre
        self.enqueue_token.value = int(self.enqueue_token.value) + 1
        self._is_playing = True

    def on_pause_requested(self, index):
        if index != self._current_track_index:
            return
        self.audio.value = np.zeros((0, 2), dtype=np.float32)
        self.enqueue_token.value = int(self.enqueue_token.value) + 1
        self._seek_ratios[index] = self._current_position_ratio()
        self._track_start_position = self._current_position()
        self._is_playing = False

    def on_seek_requested(self, index, ratio):
        with self._data_lock:
            self._seek_ratios[index] = float(ratio)
            track = self._tracks[index]
        if index != self._current_track_index or track is None:
            return
        audio, sample_rate = track
        start = int(float(ratio) * audio.shape[0])
        self._track_start_position = start / float(sample_rate or SAMPLE_RATE)
        self._track_started_at = time.monotonic()
        if not self._is_playing:
            return
        self.audio.value = audio[start:]
        self.sample_rate.value = int(sample_rate)
        self.enqueue_token.value = int(self.enqueue_token.value) + 1

    def track_duration(self, index):
        track = self._tracks[index]
        if track is None:
            return float(self._entries[index].get("duration") or 0)
        audio, sample_rate = track
        return audio.shape[0] / float(sample_rate or SAMPLE_RATE)

    def _current_position_ratio(self):
        if self._current_track_index < 0:
            return 0.0
        duration = self.track_duration(self._current_track_index)
        return min(1.0, self._current_position() / duration) if duration else 0.0

    def _current_position(self):
        if self._current_track_index < 0:
            return 0.0
        position = self._track_start_position + (time.monotonic() - self._track_started_at if self._is_playing else 0)
        return min(self.track_duration(self._current_track_index), position)

    def _update_playback_position(self):
        if self._current_track_index < 0 or not self._is_playing:
            return
        ratio = self._current_position_ratio()
        with self._data_lock:
            self._seek_ratios[self._current_track_index] = ratio
        if ratio >= 1:
            self.on_pause_requested(self._current_track_index)

    def parameters_changed(self, name):
        if name == 'playlist_url':
            self.stop()
            # In-flight workers retain their old event queue and cancellation token.
            self._events = SimpleQueue()
            self._stop_event = threading.Event()
            self._thread = None
            self.loading = False
            self._entries, self._tracks, self._seek_ratios = [], [], []
            self.genre.value = ''
            self._current_track_index = -1
            self._track_start_position = 0.0

    def start(self, *, prefetch=True):
        if self._thread is not None and self._thread.is_alive():
            return
        self.loading = True
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._worker, args=(str(self.playlist_url.value).strip(), self._ydl_opts(), self._stop_event, self._events, prefetch), daemon=True)
        self._thread.start()

    def stop(self):
        self._stop_event.set()
        self.audio.value = np.zeros((0, 2), dtype=np.float32)
        self.enqueue_token.value = int(self.enqueue_token.value) + 1
        self._is_playing = False

    def c_update(self):
        self._drain_events()
        self._update_playback_position()
        return self.audio
