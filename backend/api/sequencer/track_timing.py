"""The musical grid and frame colors delivered by offline player stages."""
from typing import Annotated

import numpy as np
from pydantic import Field

from backend.nodes.offline.pipeline import read_asset, result_inputs, result_names
from ..protocol import to_json
from ..schemas import Connection, Endpoint, Finite
from .models import PlayerOfflineStage, ShowModel

TEMPO_TEMPLATE = 'Tempo Detection Feature Similarity.led'
METER_TEMPLATE = 'Beats Per Bar 3 or 4.led'
SECTION_TEMPLATE = 'LargeGroupDetection.led'
SPECTRUM_TEMPLATE = 'Track Spectrum Colors.led'
RETIRED_SECTION_TEMPLATES = {
    'aa6377ea81f047b2b83be96f04000dfc.led',
    'LargeGroupDetection - Caustics Temp.led',
    'Large Group Detection - Bar Hierarchy.led',
    'Large Group Detection - Context and Cadence.led',
    'Large Group Detection - Within-Bar Rhythm.led',
}


def enable_spectrum_stream(asset):
    results = {node.parameters.get('result_name'): node for node in asset.graph.nodes
               if node.type == 'OfflineResult'}
    rgb, duration = results.get('Frame RGB'), results.get('Frame duration')
    if rgb is None or duration is None or rgb.parameters.get('stream_output', True):
        return False
    clock = next((edge.source for edge in asset.graph.connections
                  if edge.target.nodeId == duration.id and edge.target.element == 'value'), None)
    if clock is None:
        return False
    target = Endpoint(nodeId=rgb.id, element='frame_duration')
    if not any(edge.target == target for edge in asset.graph.connections):
        asset.graph.connections.append(Connection(id=f'{rgb.id}/frame_duration', source=clock, target=target))
    rgb.parameters['stream_output'] = True
    return True


class FrameSpectrum(ShowModel):
    hopMs: Annotated[Finite, Field(gt=0)]
    colors: dict


class TrackTiming(ShowModel):
    beatStartsMs: list[int]
    barStartsMs: list[int]
    sectionStartsMs: list[int]
    detectedSectionStartsMs: list[int] | None = None
    spectrum: FrameSpectrum | None = None
    sectionsReady: bool = True

    def with_sections(self, starts):
        if starts is None or not self.sectionsReady:
            return self
        bars = set(self.barStartsMs)
        return self.model_copy(update={
            'sectionStartsMs': [start for start in starts if start in bars],
            'detectedSectionStartsMs': self.sectionStartsMs,
        })


def spectrum_stage(library, tempo_id):
    if SPECTRUM_TEMPLATE in library.paths():
        graph = read_asset(library, SPECTRUM_TEMPLATE).graph
        return PlayerOfflineStage(id=SPECTRUM_TEMPLATE, templateId=SPECTRUM_TEMPLATE, inputs={
            node.id: {'stageId': tempo_id, 'resultName': node.parameters['result_name']}
            for node in result_inputs(graph)
        })
    return None


def default_timing_stages(library):
    if library is None:
        return []
    stages = []
    for template_id in (TEMPO_TEMPLATE, METER_TEMPLATE, SECTION_TEMPLATE, SPECTRUM_TEMPLATE):
        try:
            asset = read_asset(library, template_id)
        except (FileNotFoundError, KeyError):
            if template_id == SPECTRUM_TEMPLATE:
                continue
            return []
        stages.append(PlayerOfflineStage(
            id=template_id, templateId=template_id,
            inputs={node.id: {'stageId': node.parameters['asset_id'], 'resultName': node.parameters['result_name']}
                    for node in result_inputs(asset.graph)},
        ))
    return stages


def track_timing(pipeline, completed, final_stage, duration_ms):
    def producer(result):
        return next((stage for stage in reversed(completed) if result in completed[stage]), None)

    def bound_stage(stage, result):
        if stage is None:
            return None
        return next((node.parameters['asset_id'] for node in result_inputs(pipeline.graphs[stage])
                     if node.parameters['result_name'] == result), None)

    # Prefer the same bindings that supply the final section grid as soon as their results exist.
    section_id = final_stage if 'Section starts' in result_names(pipeline.graphs[final_stage]) else producer('Section starts')
    meter_id = bound_stage(section_id, 'Bar starts') or producer('Bar starts')
    tempo_id = bound_stage(meter_id, 'Beat starts') or producer('Beat starts')
    beat_results = completed.get(tempo_id, {})
    frame_ms = beat_results.get('Frame duration')
    if frame_ms is None:
        return None
    hop = frame_ms.data.item()
    if not np.isfinite(hop) or hop <= 0:
        raise ValueError('Timeline frame duration must be positive')

    def times(result):
        starts = np.rint(result.data * hop).astype(np.int64)
        return np.unique(starts[(starts >= 0) & (starts < duration_ms)]).tolist()

    beat_result = beat_results['Beat starts']
    beat_starts = times(beat_result)
    spectrum = None
    rgb_results = completed.get(producer('Frame RGB'), {})
    rgb_duration = rgb_results.get('Frame duration')
    if rgb_duration is not None and rgb_duration.data.size == 1:
        rgb = rgb_results['Frame RGB'].data
        rgb_hop = rgb_duration.data.item()
        if rgb.dtype == np.uint8 and rgb.ndim == 2 and rgb.shape[1] == 3 and np.isfinite(rgb_hop) and rgb_hop > 0:
            spectrum = FrameSpectrum(hopMs=rgb_hop, colors=to_json(rgb))
    bar_result = completed.get(meter_id, {}).get('Bar starts')
    section_result = completed.get(section_id, {}).get('Section starts')
    bars = [] if bar_result is None else times(bar_result)
    sections = set() if section_result is None else set(times(section_result))
    return TrackTiming(beatStartsMs=beat_starts, barStartsMs=bars, spectrum=spectrum,
                       sectionStartsMs=[start for start in bars if start > 0 and start in sections],
                       sectionsReady=section_result is not None)
