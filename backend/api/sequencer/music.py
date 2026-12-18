from concurrent.futures import ThreadPoolExecutor
from collections import OrderedDict
import numpy as np
from .audio import PCMSource
from copy import deepcopy
from backend.nodes.online.playlist_player.soundcloud.player import SCPlaylistPlayer
from backend.registry.catalog import preview_nodes
from .models import ShowSource


class SequencerPlaylist(SCPlaylistPlayer):
    def _ydl_opts(self):
        return {**super()._ydl_opts(), 'socket_timeout': 15, 'retries': 1}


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
            existing = self.workspace.players.get(source.id)
            if source.id not in self.owned:
                with preview_nodes():
                    node = SequencerPlaylist(playlist_url=source.playlistUrl, browser=source.browser,
                        profile=source.profile, prefetch_seconds=source.prefetchSeconds, cache=source.cache, alias=source.id)
                self.owned[source.id] = node
                if existing is not None and source_definition(existing).settings_key() == source.settings_key():
                    with existing._data_lock:
                        node._entries = deepcopy(existing._entries)
                        node._tracks = list(existing._tracks)
                        node._seek_ratios = list(existing._seek_ratios)
                elif not self.workspace.preview:
                    node.start()
        active = set(self.owned.values()) | set(self.workspace.players.values())
        for key, future in list(self.pending.items()):
            if key[0] not in active:
                future.cancel(); self.pending.pop(key)
        for track in tracks[:2]:
            self.request(track)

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
            if str(entry.get('webpage_url') or entry.get('url') or entry.get('id')) == track_id), -1)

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
            self.pcm[key] = PCMSource(audio, rate, genre)
        self.pcm.move_to_end(key)
        while len(self.pcm) > 2:
            self.pcm.popitem(last=False)
        return self.pcm[key]

    def request(self, track, retry=False):
        try:
            node = self.player(track.playerNodeId)
        except ValueError:
            return
        if self.workspace.preview or self.ready(track):
            return
        key = (node, track.trackId)
        previous = self.pending.get(key)
        if previous is not None and (not retry or not previous.done()):
            return
        index = self.index(node, track.trackId)
        if index < 0:
            return
        entry = node._entries[index]
        self.pending[key] = self.workers.submit(node._add_worker, entry, node._events, existing=True)

    def tick(self):
        for node in self.owned.values():
            node.c_update()

    def close(self):
        for node in self.owned.values():
            node.stop(); node.close()
        self.pcm.clear()
        self.workers.shutdown(wait=False, cancel_futures=True)
