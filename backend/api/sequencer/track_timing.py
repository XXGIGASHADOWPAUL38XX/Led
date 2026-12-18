"""The musical grid delivered by the player’s tempo, meter, and section stages."""
import numpy as np

from backend.nodes.offline.pipeline import read_asset, result_inputs
from .models import PlayerOfflineStage, ShowModel

TEMPO_TEMPLATE = 'Tempo Detection Feature Similarity.led'
METER_TEMPLATE = 'Beats Per Bar 3 or 4.led'
SECTION_TEMPLATE = 'aa6377ea81f047b2b83be96f04000dfc.led'


class TrackTiming(ShowModel):
    beatStartsMs: list[int]
    barStartsMs: list[int]
    sectionStartsMs: list[int]
    detectedSectionStartsMs: list[int] | None = None

    def with_sections(self, starts):
        if starts is None:
            return self
        bars = set(self.barStartsMs)
        return self.model_copy(update={
            'sectionStartsMs': [start for start in starts if start in bars],
            'detectedSectionStartsMs': self.sectionStartsMs,
        })


def default_timing_stages(library):
    if library is None:
        return []
    stages = []
    for template_id in (TEMPO_TEMPLATE, METER_TEMPLATE, SECTION_TEMPLATE):
        try:
            asset = read_asset(library, template_id)
        except (FileNotFoundError, KeyError):
            return []
        stages.append(PlayerOfflineStage(
            id=template_id, templateId=template_id,
            inputs={node.id: {'stageId': node.parameters['asset_id'], 'resultName': node.parameters['result_name']}
                    for node in result_inputs(asset.graph)},
        ))
    return stages


def track_timing(pipeline, completed, final_stage, duration_ms):
    if 'Section starts' not in completed[final_stage]:
        return None
    # Follow the same bindings that provided the final stage’s bar coordinates.
    meter = next((node for node in result_inputs(pipeline.graphs[final_stage])
                  if node.parameters['result_name'] == 'Bar starts'), None)
    if meter is None:
        return None
    meter_id = meter.parameters['asset_id']
    tempo = next((node for node in result_inputs(pipeline.graphs[meter_id])
                  if node.parameters['result_name'] == 'Beat starts'), None)
    if tempo is None:
        return None
    beat_results = completed[tempo.parameters['asset_id']]
    frame_ms = beat_results.get('Frame duration')
    if frame_ms is None:
        return None
    hop = frame_ms.data.item()
    if not np.isfinite(hop) or hop <= 0:
        raise ValueError('Timeline frame duration must be positive')

    def times(result):
        starts = np.rint(result.data * hop).astype(np.int64)
        return np.unique(starts[(starts >= 0) & (starts < duration_ms)]).tolist()

    bars = times(completed[meter_id]['Bar starts'])
    sections = set(times(completed[final_stage]['Section starts']))
    return TrackTiming(beatStartsMs=times(beat_results['Beat starts']), barStartsMs=bars,
                       sectionStartsMs=[start for start in bars if start > 0 and start in sections])
