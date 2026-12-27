"""Whole-track graph execution using the existing playlist library."""
import asyncio
from dataclasses import dataclass
from functools import partial
from typing import Any, Literal
from uuid import uuid4

import numpy as np

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from backend.nodes.offline.pipeline import OfflinePipeline, read_asset, result_inputs, result_names
from backend.nodes.offline.runtime import workers
from backend.nodes.offline.view_timing import IndexedTimeAxis

from .protocol import MAX_BYTES, to_json
from .schemas import Endpoint, Graph, Model, TemplateEntry
from .sequencer.audio import PCMMonitor
from .sequencer.models import ShowSnapshot


class OfflineTrack(Model):
    roomId: str
    trackId: str
    label: str


class OfflineRun(Model):
    roomId: str
    trackId: str


class OfflineExport(TemplateEntry):
    results: list[str]
    inputs: list[str]
    streamResults: list[str]


class TrackWaveform(Model):
    shape: list[int]
    durationMs: float
    peaks: list[float]


def track_waveform(source):
    audio = source.audio
    count = len(audio)
    if not count:
        return TrackWaveform(shape=list(audio.shape), durationMs=0, peaks=[])
    stride = (count + 511) // 512
    starts = np.arange(0, count, stride)
    peaks = np.maximum(np.maximum.reduceat(audio, starts, axis=0),
                       -np.minimum.reduceat(audio, starts, axis=0)).max(axis=1)
    return TrackWaveform(shape=list(audio.shape), durationMs=1000 * count / source.rate, peaks=peaks.tolist())


class OfflineMonitor(OfflineRun):
    monitor: Endpoint | None = None
    analysisId: str | None = None


class ResultSummary(Model):
    name: str
    shape: list[int]
    scalar: float | None = None
    hopMs: int = 0
    value: Any


class FramePreview(Model):
    value: Any
    count: int
    stride: int


class SegmentedArrayPreview(FramePreview):
    boundaries: Any


class UniformPortTiming(Model):
    kind: Literal['uniform']
    hopMs: float
    originMs: float


class IndexedPortTiming(Model):
    kind: Literal['indexed']
    edgesMs: list[float]


class OfflineAnalysis(Model):
    analysisId: str
    results: list[ResultSummary]
    views: dict[str, dict[str, Any]]
    frames: dict[str, dict[str, FramePreview]]
    frameHops: dict[int, float]
    timing: dict[str, dict[str, UniformPortTiming | IndexedPortTiming]]
    segments: dict[str, SegmentedArrayPreview]


@dataclass(frozen=True)
class Audition:
    id: str
    track_id: str
    audio: np.ndarray
    rate: int
    stems: dict[str, dict[str, np.ndarray]]


def routes(online, offline):
    api = APIRouter(prefix='/api/v1/offline')

    async def load_audio(player, track_id):
        track = next((track for track in player.project.tracks if track.id == track_id), None)
        if track is None:
            raise ValueError('Unknown playlist track')
        if any(source.id == track.playerNodeId and source.playlistId for source in player.project.sources) and not track.audio_source:
            raise ValueError('No audio source is available for this playlist track.')
        download = player.music.request(track, retry=True)
        async with asyncio.timeout(60):
            while not player.music.ready(track):
                if download is not None and download.done() and download.result() is False:
                    raise ValueError('Audio could not be downloaded or decoded.')
                await asyncio.sleep(.2)
        return player.music.source(track)

    @api.get('/exports', response_model=list[OfflineExport])
    async def offline_exports():
        exports = []
        for entry in offline.templates.entries():
            graph = read_asset(offline.templates, entry.id).graph
            exports.append(OfflineExport(**entry.model_dump(), results=result_names(graph),
                                         inputs=[node.id for node in result_inputs(graph)],
                                         streamResults=result_names(graph, stream_only=True)))
        return exports

    @api.get('/tracks', response_model=list[OfflineTrack])
    async def offline_tracks():
        projects = {**online.room_players.saved,
                    **{id_: player.project for id_, player in online.room_players.instances.items()}}
        return [
            OfflineTrack(roomId=room, trackId=track.id, label=f'{track.title} · {track.artist}' if track.artist else track.title)
            for room, project in sorted(projects.items()) for track in project.tracks
        ]

    @api.get('/waveform', response_model=TrackWaveform)
    async def offline_waveform(roomId: str, trackId: str):
        try:
            source = await load_audio(online.room_players.get(roomId), trackId)
            return await asyncio.to_thread(track_waveform, source)
        except TimeoutError:
            raise HTTPException(422, 'The track could not be decoded in time') from None
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    @api.post('/monitor', response_model=ShowSnapshot)
    async def offline_monitor(body: OfflineMonitor):
        try:
            player = online.room_players.get(body.roomId)
            track = next((track for track in player.project.tracks if track.id == body.trackId), None)
            if track is None:
                raise ValueError('Unknown playlist track')
            endpoint = body.monitor
            monitor = None
            if endpoint is not None:
                analyzed = player.offline_analysis
                if (analyzed is None or analyzed.id != body.analysisId or analyzed.track_id != track.id
                        or analyzed.audio is not player.music.source(track).audio):
                    raise ValueError('Run analysis on this track before listening to its stems')
                pcm = analyzed.stems.get(endpoint.nodeId, {}).get(endpoint.element)
                if pcm is None:
                    raise ValueError('This stem is unavailable in the analysis result')
                monitor = PCMMonitor(pcm, analyzed.rate)
            player.offline_monitor = (body.trackId, endpoint, monitor)
            player.tick()
            return JSONResponse(to_json(player.snapshot()))
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    @api.post('/run', response_model=OfflineAnalysis)
    async def offline_run(body: OfflineRun):
        try:
            player = online.room_players.get(body.roomId)
            graph = Graph.model_validate(offline.runtime.graph)
            source = await load_audio(player, body.trackId)
            pipeline = OfflinePipeline(offline.templates, graph=graph)
            _, analysis, _ = await asyncio.get_running_loop().run_in_executor(
                workers, partial(pipeline.execute, source.audio, source.rate, genre=source.genre, track_id=source.track_id))
            values, views, frames = analysis.results, analysis.views, analysis.frames
            size = sum(value.data.nbytes for value in values.values())
            size += sum(len(value.encode()) if type(value) is str else value.nbytes
                        for ports in views.values() for value in ports.values())
            size += sum(value.data.nbytes for ports in frames.values() for value in ports.values())
            size += sum(value.data.nbytes + value.boundaries.nbytes for value in analysis.segments.values())
            size += sum(len(grid.edges_ms) * 8 for ports in analysis.timing.values() for grid in ports.values()
                        if isinstance(grid, IndexedTimeAxis))
            if size > MAX_BYTES // 2:
                raise ValueError('Offline results are too large to return; reduce them before exporting')
            analysis_id = uuid4().hex
            timing = {node: {port: grid.payload()
                             for port, grid in ports.items()} for node, ports in analysis.timing.items()}
            response = JSONResponse(to_json({'analysisId': analysis_id, 'frameHops': analysis.frame_hops, 'timing': timing, 'results': [
                {'name': name, 'shape': list(value.data.shape), 'hopMs': value.hop_ms,
                 'scalar': float(value.data.item()) if value.data.size == 1 and not value.hop_ms else None,
                 'value': value.data}
                for name, value in values.items()
            ], 'views': views, 'frames': {
                id_: {name: {'value': preview.data, 'count': preview.count, 'stride': preview.stride}
                      for name, preview in ports.items()}
                for id_, ports in frames.items()
            }, 'segments': {
                id_: {'value': preview.data, 'count': preview.count, 'stride': preview.stride,
                      'boundaries': preview.boundaries}
                for id_, preview in analysis.segments.items()
            }}))
            player.offline_analysis = Audition(analysis_id, body.trackId, source.audio, source.rate, analysis.stems)
            return response
        except TimeoutError:
            raise HTTPException(422, 'The track could not be decoded in time') from None
        except (ValueError, KeyError, TypeError) as error:
            raise HTTPException(422, str(error)) from None

    return api
