"""Prepare and run the offline stages owned by one player project."""
from concurrent.futures import CancelledError
from dataclasses import dataclass
import logging
from queue import Empty, SimpleQueue
from threading import Event
from uuid import uuid4

from backend.nodes.offline.pipeline import OfflinePipeline, read_asset, result_inputs, result_names
from backend.nodes.offline.runtime import run, workers
from backend.nodes.online.stream.offline_attachments import OfflinePort, port_name
from .models import AnalysisTrackProgress, PlaylistAnalysisProgress
from .track_timing import SPECTRUM_TEMPLATE, TrackTiming, track_timing

logger = logging.getLogger(__name__)
DECODE_TIMEOUT = 60
PLAN_ERRORS = (OSError, ValueError, TypeError, KeyError)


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
    def output_ports(asset, stage, results):
        ports = []
        for name, result in results.items():
            if result.stream:
                frame = result.frame(0)
                ports.append(OfflinePort(port_name(stage.templateId, name), name, f'{asset.metadata.name} · {name}',
                                         frame.shape, frame.dtype.str, result.hop_ms, stage.templateId,
                                         asset.metadata.name, stage.id))
        return tuple(ports)

    @classmethod
    def build(cls, library, stages):
        if not stages:
            return cls()
        final = next((stage for stage in reversed(stages) if stage.templateId != SPECTRUM_TEMPLATE), stages[-1])
        error = ''
        try:
            pipeline = OfflinePipeline.for_player(library, stages)
        except PLAN_ERRORS as failure:
            pipeline, error = None, str(failure)

        previews = {}

        def preview(stage_id):
            if stage_id not in previews:
                graph = pipeline.graphs[stage_id]
                sources = {node.parameters['asset_id'] for node in result_inputs(graph)}
                previews[stage_id] = run(graph, inputs={source: preview(source) for source in sorted(sources)})
            return previews[stage_id]

        ports = []
        for stage in stages:
            try:
                asset = pipeline.assets[stage.id] if pipeline else read_asset(library, stage.templateId)
                if not result_names(asset.graph, stream_only=True):
                    continue
                # Bound probes give dependent streams the upstream shape. Use the template's
                # standalone preview when draft wiring or a silent probe cannot produce results.
                try:
                    results = preview(stage.id) if pipeline else run(asset.graph)
                except PLAN_ERRORS:
                    results = run(asset.graph)
                ports.extend(cls.output_ports(asset, stage, results))
            except PLAN_ERRORS as failure:
                error = error or str(failure)
        return cls(pipeline if not error else None, final.id, tuple(ports), error)

    def analyze(self, source, duration_ms, on_stage):
        completed, _, _ = self.pipeline.execute(
            source.audio, source.rate, genre=source.genre, track_id=source.track_id, on_stage=on_stage)
        results = {}
        for port in self.ports:
            result = completed[port.stage_id][port.result]
            frame = result.frame(0)
            if frame.shape != port.shape:
                raise ValueError(f'{port.label} changes shape between tracks. Export a fixed-shape value or a timed series.')
            results[port.id] = result
        timing = track_timing(self.pipeline, completed, self.final_stage, duration_ms)
        return AnalyzedTrack(results, timing)


class PlayerOfflineAnalysis:
    def __init__(self):
        self.plan = PreparedOfflinePipeline()
        self.job = None
        self.events = SimpleQueue()
        self.stop = Event()
        self.task = None
        self.preparing = None
        self.download = None
        self.completed = {}
        self.errors = {}
        self.timings = {}
        self.timing_revisions = {}
        self.revision = 0

    def stop_job(self):
        self.stop.set()
        if self.task is not None:
            self.task[2].cancel()
        if self.download is not None:
            self.download.cancel()
        self.preparing = None
        self.job = None

    def reset(self):
        self.stop_job()
        self.completed.clear()
        self.errors.clear()
        self.timings.clear()
        self.timing_revisions.clear()

    def start(self, tracks, stages):
        self.stop_job()
        self.errors.clear()
        self.timings = {id_: timing for id_, timing in self.timings.items() if id_ in self.completed}
        self.timing_revisions = {id_: version for id_, version in self.timing_revisions.items() if id_ in self.completed}
        if not tracks:
            return
        names = ([asset.metadata.name for asset in self.plan.pipeline.assets.values()]
                 if self.plan.pipeline else [stage.templateId.removesuffix('.led') for stage in stages])
        self.events = SimpleQueue()
        self.stop = Event()
        self.job = PlaylistAnalysisProgress(id=uuid4().hex, stages=names, tracks={
            track.id: (AnalysisTrackProgress(step=len(names) + 1, state='ready') if track.id in self.completed
                       else AnalysisTrackProgress())
            for track in tracks
        })

    def enqueue(self, tracks, stages):
        if self.job is None:
            self.start(tracks, stages)
            return
        queued = {track.id: AnalysisTrackProgress() for track in tracks if track.id not in self.job.tracks}
        if queued:
            self.job.tracks.update(queued)
            self.job.revision += 1

    def reconcile(self, plan, previous, current):
        if plan is not self.plan or previous.sources != current.sources:
            restart = self.job is not None and previous.sources == current.sources
            self.reset()
            self.plan = plan
            if restart:
                self.start(current.tracks, current.offlineStages)
            return
        current_tracks = {track.id: (track.playerNodeId, track.trackId, track.audio_source) for track in current.tracks}
        for track in previous.tracks:
            id_ = track.id
            if current_tracks.get(id_) != (track.playerNodeId, track.trackId, track.audio_source):
                if self.job is not None and self.job.tracks.pop(id_, None) is not None:
                    self.job.revision += 1
                if self.preparing and self.preparing[0] == id_:
                    self.preparing = None
                self.completed.pop(id_, None)
                self.errors.pop(id_, None)
                self.timings.pop(id_, None)
                self.timing_revisions.pop(id_, None)

    def ready(self, track):
        return self.plan.ports is None or track.id in self.completed

    def require_ready(self, track):
        if not self.ready(track):
            raise ValueError(self.plan.error or self.errors.get(track.id) or 'Offline analysis is still preparing for this track')

    def timing(self, track):
        timing = self.timings.get(track.id)
        return timing.with_sections(track.sectionStartsMs) if timing is not None else None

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
                           'error': self.errors.get(track.id, ''),
                           'timingRevision': self.timing_revisions.get(track.id, 0)}
                for track in tracks}

    @property
    def busy(self):
        return (self.download is not None and not self.download.done()
                or self.task is not None and not self.task[2].done())

    @property
    def queued(self):
        return self.job is not None and any(progress.state in ('queued', 'running')
                                            for progress in self.job.tracks.values())

    def publish_timing(self, track_id, timing):
        if timing is not None and timing != self.timings.get(track_id):
            self.timings[track_id] = timing
            self.revision += 1
            self.timing_revisions[track_id] = self.revision

    def drain_progress(self):
        while True:
            try:
                track_id, step, percent, timing = self.events.get_nowait()
            except Empty:
                return
            progress = self.job.tracks.get(track_id) if self.job else None
            if progress is not None and progress.state == 'running' and step >= progress.step:
                if (progress.step, progress.percent) != (step, percent):
                    self.job.revision += 1
                progress.step = step
                progress.percent = percent
                self.publish_timing(track_id, timing)

    def finish(self, track_id, analyzed=None, error=''):
        progress = self.job.tracks[track_id]
        self.job.revision += 1
        progress.percent = None
        if error:
            self.errors[track_id] = error
            progress.state = 'error'
            progress.error = error
        else:
            self.completed[track_id] = analyzed
            self.publish_timing(track_id, analyzed.timing)
            progress.state = 'ready'
            progress.step = len(self.job.stages) + 1

    def analyze(self, track, source):
        plan, events, stop = self.plan, self.events, self.stop
        steps = {stage: index for index, stage in enumerate(plan.pipeline.graphs, 1)}

        def on_stage(stage, results):
            if stop.is_set():
                raise CancelledError()
            timing = None if results is None else track_timing(plan.pipeline, results, plan.final_stage, track.durationMs)
            events.put((track.id, steps[stage] + (results is not None), None, timing))

        self.task = (self.job.id, track.id, workers.submit(plan.analyze, source, track.durationMs, on_stage))

    def poll(self):
        self.drain_progress()
        if self.task is not None and self.task[2].done():
            job_id, track_id, future = self.task
            self.task = None
            if self.job is not None and self.job.id == job_id and track_id in self.job.tracks:
                self.drain_progress()
                try:
                    self.finish(track_id, future.result())
                except Exception as error:
                    logger.exception('Offline analysis failed for track %s', track_id)
                    progress = self.job.tracks[track_id]
                    progress.step = min(progress.step, len(self.job.stages))
                    self.finish(track_id, error=str(error) or 'Offline analysis failed')

    def tick(self, music, tracks, now):
        if self.busy or not self.queued:
            return
        track = next((track for track in tracks if track.id in self.job.tracks
                      and self.job.tracks[track.id].state in ('queued', 'running')), None)
        if track is None:
            return
        progress = self.job.tracks[track.id]
        if progress.state == 'queued':
            progress.state = 'running'
            self.job.revision += 1
        if music.ready(track):
            self.download = self.preparing = None
            progress.step = 1
            progress.percent = None
            self.job.revision += 1
            if self.plan.error:
                self.finish(track.id, error=self.plan.error)
            elif self.plan.pipeline is None:
                self.finish(track.id, AnalyzedTrack({}, None))
            else:
                self.analyze(track, music.source(track))
            return
        selected = self.preparing is None or self.preparing[0] != track.id
        if selected:
            self.preparing = (track.id, now)
            self.download = None
        failed = self.download is not None and self.download.result() is False
        if failed or now - self.preparing[1] >= DECODE_TIMEOUT:
            self.download = self.preparing = None
            self.finish(track.id, error='Audio could not be downloaded or decoded')
        elif self.download is None:
            events = self.events
            self.download = music.request(track, retry=True,
                                          on_progress=lambda percent: events.put((track.id, 0, percent, None)))
