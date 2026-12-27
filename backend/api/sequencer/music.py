from concurrent.futures import ThreadPoolExecutor
from collections import OrderedDict
import httpx
import numpy as np
from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadError
from .audio import PCMSource
from backend.playlists.audio_storage import PlaylistAudio
from copy import deepcopy
from backend.nodes.online.playlist_player.soundcloud.player import SCPlaylistPlayer
from backend.registry.catalog import preview_nodes
from .models import ShowSource


class SequencerPlaylist(SCPlaylistPlayer):
    def __init__(self, *args, durations=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.durations = durations or {}

    def _ydl_opts(self):
        return {**super()._ydl_opts(), 'socket_timeout': 15, 'retries': 1}

    @staticmethod
    def track_id(entry):
        return str(entry.get('webpage_url') or entry.get('url') or entry.get('id'))

    def _prepare_entries(self, entries, opts, stop_event):
        entries = [dict(entry) for entry in entries if entry]
        with YoutubeDL({**opts, 'noplaylist': True}) as downloader:
            for entry in entries:
                if stop_event.is_set():
                    break
                if entry.get('duration'):
                    continue
                track_id = self.track_id(entry)
                duration = self.durations.get(track_id)
                url = entry.get('webpage_url') or entry.get('url')
                if duration is None and url:
                    try:
                        info = downloader.extract_info(url, download=False)
                        duration = info.get('duration') if info else None
                    except DownloadError:
                        continue
                if duration is not None:
                    entry['duration'] = duration
        return entries



class ManagedPlaylist(SequencerPlaylist):
    def __init__(self, source, repository):
        super().__init__(playlist_url='', browser='', profile='', alias=source.id)
        self.repository = repository

    @staticmethod
    def _entry_metadata(entry):
        return {'title': entry['title'], 'artist': entry['uploader'], 'duration': entry['duration']}

    def sync(self, tracks):
        with self._data_lock:
            previous = {entry['url']: (entry, pcm, ratio) for entry, pcm, ratio in
                        zip(self._entries, self._tracks, self._seek_ratios)}
            current = []
            for track in tracks:
                entry = {'url': track.trackId, 'audio_object_key': track.audioObjectKey, 'soundcloud_url': track.soundcloudUrl,
                         'audio_source': track.audio_source, 'title': track.title,
                         'uploader': track.artist, 'duration': track.durationMs / 1000, 'genres': track.genres}
                old, pcm, ratio = previous.get(track.trackId, (None, None, 0.0))
                current.append((old, pcm, ratio) if old and old['audio_source'] == track.audio_source
                               else (entry, None, 0.0))
            self._entries = [entry for entry, _, _ in current]
            self._tracks = [audio for _, audio, _ in current]
            self._seek_ratios = [ratio for _, _, ratio in current]

    def _add_worker(self, entry, events, *, existing=False, on_progress=None):
        key = entry['audio_object_key']
        url = entry['soundcloud_url']
        if not key and not url:
            return False
        try:
            path = PlaylistAudio.ensure(self.repository(), key, url, on_progress=on_progress)
            audio = PlaylistAudio.read(path)
        except (ValueError, RuntimeError, OSError, httpx.RequestError, DownloadError):
            return False
        events.put(('track', (entry, audio)))
        return True

def source_definition(node):
    return ShowSource(id=node.name(), playlistUrl=str(node.playlist_url.value), browser=str(node.browser.value),
        profile=str(node.profile.value), prefetchSeconds=float(node.prefetch_seconds.value), cache=bool(node.cache.value))


class MusicLibrary:
    """Reuse loaded workspace music; restore saved sources with two bounded download workers."""
    def __init__(self, workspace):
        self.workspace = workspace
        self.owned = {}
        self.definitions = {}
        self.pending = {}
        self.pcm = OrderedDict()
        self.playlist_repository = None
        self.silence = PCMSource(np.zeros((0, 2), dtype=np.float32), 44100)
        self.workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix='show-music')

    def adopt(self, source, existing):
        if self.definitions.get(source.id) == source and source.id in self.owned:
            return
        with preview_nodes():
            node = SequencerPlaylist(playlist_url=source.playlistUrl, browser=source.browser, profile=source.profile,
                prefetch_seconds=source.prefetchSeconds, cache=source.cache, alias=source.id)
        with existing._data_lock:
            node._entries = deepcopy(existing._entries)
            node._tracks = list(existing._tracks)
            node._seek_ratios = list(existing._seek_ratios)
        previous = self.owned.get(source.id)
        if previous is not None:
            previous.stop(); previous.close()
        self.owned[source.id] = node
        self.definitions[source.id] = source

    def reconcile(self, sources, tracks):
        definitions = {source.id: source for source in sources}
        for source_id, node in list(self.owned.items()):
            if definitions.get(source_id) != self.definitions.get(source_id):
                node.stop(); node.close(); self.owned.pop(source_id)
        self.definitions = definitions
        for source in sources:
            if source.playlistId:
                node = self.owned.get(source.id)
                if node is None:
                    with preview_nodes():
                        node = ManagedPlaylist(source, lambda: self.playlist_repository())
                    self.owned[source.id] = node
                group = [track for track in tracks if track.playerNodeId == source.id]
                keys = {entry['url']: entry['audio_source'] for entry in node._entries}
                for track in group:
                    if keys.get(track.trackId) != track.audio_source:
                        self.pending.pop((node, track.trackId), None)
                node.sync(group)
                continue
            existing = self.workspace.players.get(source.id)
            if source.id not in self.owned:
                with preview_nodes():
                    node = SequencerPlaylist(playlist_url=source.playlistUrl, browser=source.browser,
                        profile=source.profile, prefetch_seconds=source.prefetchSeconds, cache=source.cache, alias=source.id,
                        durations={track.trackId: track.durationMs / 1000 for track in tracks
                                   if track.playerNodeId == source.id})
                self.owned[source.id] = node
                if existing is not None and source_definition(existing).settings_key() == source.settings_key():
                    with existing._data_lock:
                        node._entries = deepcopy(existing._entries)
                        node._tracks = list(existing._tracks)
                        node._seek_ratios = list(existing._seek_ratios)
                elif not self.workspace.preview:
                    node.start(prefetch=False)
        active = set(self.owned.values()) | set(self.workspace.players.values())
        for key, future in list(self.pending.items()):
            if key[0] not in active:
                future.cancel(); self.pending.pop(key)

    def player(self, source_id):
        if source_id in self.owned:
            return self.owned[source_id]
        node = self.workspace.players.get(source_id)
        if node is not None:
            return node
        raise ValueError('The music source is unavailable; import its playlist again')

    @staticmethod
    def index(node, track_id):
        return next((index for index, entry in enumerate(node._entries)
            if SequencerPlaylist.track_id(entry) == track_id), -1)

    def ready(self, track):
        try:
            node = self.player(track.playerNodeId)
        except ValueError:
            return False
        with node._data_lock:
            index = self.index(node, track.trackId)
            return index >= 0 and node._tracks[index] is not None

    def source(self, track):
        if track is None:
            return self.silence
        node = self.player(track.playerNodeId)
        with node._data_lock:
            index = self.index(node, track.trackId)
            if index < 0 or node._tracks[index] is None:
                raise ValueError('Music is still preparing or unavailable. Retry playback, or reload its source playlist.')
            audio, rate = node._tracks[index]
            genre = node.track_genre(node._entries[index])
        key = (node, track.trackId)
        if key not in self.pcm or self.pcm[key].audio is not audio or self.pcm[key].genre != genre:
            self.pcm[key] = PCMSource(audio, rate, genre, track.trackId)
        self.pcm.move_to_end(key)
        while len(self.pcm) > 2:
            self.pcm.popitem(last=False)
        return self.pcm[key]

    def request(self, track, retry=False, *, on_progress=None):
        try:
            node = self.player(track.playerNodeId)
        except ValueError:
            return
        if self.workspace.preview or self.ready(track):
            return
        key = (node, track.trackId)
        previous = self.pending.get(key)
        if previous is not None and (not retry or not previous.done()):
            return previous
        index = self.index(node, track.trackId)
        if index < 0:
            return
        entry = node._entries[index]
        future = self.workers.submit(node._add_worker, entry, node._events, existing=True, on_progress=on_progress)
        self.pending[key] = future
        return future

    def tick(self):
        for node in self.owned.values():
            node.c_update()

    def close(self):
        for node in self.owned.values():
            node.stop(); node.close()
        self.pcm.clear()
        self.workers.shutdown(wait=False, cancel_futures=True)
