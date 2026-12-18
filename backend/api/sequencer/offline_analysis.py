"""Prepare and run the offline stages owned by one player project."""
from dataclasses import dataclass
import logging

from backend.nodes.offline.pipeline import OfflinePipeline, read_asset, result_names
from backend.nodes.offline.runtime import run, workers
from backend.nodes.online.stream.offline_attachments import OfflinePort, port_name
from .track_timing import TrackTiming, track_timing

logger = logging.getLogger(__name__)
BATCH_SIZE = 10
DECODE_TIMEOUT = 60


@dataclass(frozen=True)
class AnalyzedTrack:
    outputs: dict
    timing: TrackTiming | None


@dataclass(frozen=True)
class PreparedOfflinePipeline:
    pipeline: OfflinePipeline | None = None
    final_stage: str = ''
    ports: tuple[OfflinePort, ...] | None = None
    error: str = ''

    @staticmethod
    def output_ports(asset, template_id):
        if not result_names(asset.graph, stream_only=True):
            return ()
        ports = []
        for name, result in run(asset.graph).items():
            if result.stream:
                frame = result.frame(0)
                ports.append(OfflinePort(port_name(template_id, name), name, f'{asset.metadata.name} · {name}',
                                         frame.shape, frame.dtype.str))
        return tuple(ports)

    @classmethod
    def build(cls, library, stages):
        if not stages:
            return cls()
        final = stages[-1]
        try:
            pipeline = OfflinePipeline.for_player(library, stages)
            ports = cls.output_ports(pipeline.assets[final.id], final.templateId)
            return cls(pipeline, final.id, ports)
        except (OSError, ValueError, TypeError, KeyError) as error:
            # Keep the final template's declared ports available while its player inputs are being edited.
            ports = ()
            try:
                asset = read_asset(library, final.templateId)
                ports = cls.output_ports(asset, final.templateId)
            except (OSError, ValueError, TypeError, KeyError):
                pass
            return cls(final_stage=final.id, ports=ports, error=str(error))

    def analyze(self, source, duration_ms=None):
        completed, _, _ = self.pipeline.execute(source.audio, source.rate, genre=source.genre)
        results = completed[self.final_stage]
        for port in self.ports:
            if results[port.result].frame(0).shape != port.shape:
                raise ValueError(f'{port.label} changes shape between tracks. Export a fixed-shape value or a timed series.')
        timing = track_timing(self.pipeline, completed, self.final_stage,
                              duration_ms if duration_ms is not None else len(source.audio) * 1000 / source.rate)
        return AnalyzedTrack({port.result: results[port.result] for port in self.ports}, timing)


class PlayerOfflineAnalysis:
    def __init__(self):
        self.plan = PreparedOfflinePipeline()
        self.pending = {}
        self.batch = {}
        self.completed = {}
        self.errors = {}

    def reset(self):
        for future in self.pending.values():
            future.cancel()
        self.pending.clear()
        self.batch.clear()
        self.completed.clear()
        self.errors.clear()

    def reconcile(self, plan, previous, current):
        if plan is not self.plan or previous.sources != current.sources:
            self.reset()
            self.plan = plan
            return
        previous_tracks = {track.id: (track.playerNodeId, track.trackId) for track in previous.tracks}
        current_tracks = {track.id: (track.playerNodeId, track.trackId) for track in current.tracks}
        for id_, source in previous_tracks.items():
            if current_tracks.get(id_) != source:
                future = self.pending.pop(id_, None)
                if future is not None:
                    future.cancel()
                self.batch.pop(id_, None)
                self.completed.pop(id_, None)
                self.errors.pop(id_, None)

    def ready(self, track):
        return self.plan.ports is None or track.id in self.completed

    def require_ready(self, track):
        if not self.ready(track):
            raise ValueError(self.plan.error or self.errors.get(track.id) or 'Offline analysis is still preparing for this track')

    def timing(self, track):
        analyzed = self.completed.get(track.id)
        return analyzed.timing.with_sections(track.sectionStartsMs) if analyzed and analyzed.timing else None

    def outputs(self, track):
        if self.plan.ports is None:
            return None
        analyzed = self.completed.get(track.id) if track is not None else None
        return analyzed.outputs if analyzed is not None else {}

    def statuses(self, tracks):
        if self.plan.ports is None:
            return {}
        return {track.id: {'state': 'error' if track.id in self.errors else
                                   'ready' if track.id in self.completed else 'pending',
                           'error': self.errors.get(track.id, '')}
                for track in tracks}

    def tick(self, music, tracks, now):
        if self.plan.pipeline is None:
            return
        for id_, future in list(self.pending.items()):
            if not future.done():
                continue
            self.pending.pop(id_)
            self.batch.pop(id_)
            try:
                self.completed[id_] = future.result()
            except Exception as error:
                logger.exception('Offline analysis failed for track %s', id_)
                self.errors[id_] = str(error) or 'Offline analysis failed'
        if not self.batch:
            waiting = [track for track in tracks if track.id not in self.completed and track.id not in self.errors]
            self.batch = {track.id: now for track in waiting[:BATCH_SIZE]}
            for track in waiting[:BATCH_SIZE]:
                music.request(track, retry=True)
        for track in tracks:
            id_ = track.id
            if id_ not in self.batch or id_ in self.pending:
                continue
            if music.ready(track):
                source = music.source(track)
                self.pending[id_] = workers.submit(self.plan.analyze, source, track.durationMs)
            elif now - self.batch[id_] >= DECODE_TIMEOUT:
                self.batch.pop(id_)
                self.errors[id_] = 'Audio could not be decoded for offline analysis'
            else:
                music.request(track)
