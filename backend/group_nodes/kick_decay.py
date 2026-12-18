from backend.components.elements.parameters import DataElement
import numpy as np
from config import FFT_SIZE
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.enums.gradiant.trigger_mode import TriggerMode
from backend.nodes.online.group_node import GroupNode
from backend.nodes.online.pipelines.auditory.filter.low_filter import LowFilterPipelineNode
from backend.nodes.online.pipelines.auditory.rms import RMSPipelineNode
from backend.nodes.online.trigger.trigger import TriggerNode
from backend.nodes.online.window.window import WindowNode
from backend.nodes.online.windows_fcts.decreasing_avg_window_fct import DecreasingAvgWindowFct

class KickDecayNode(GroupNode):
    """Detect low-frequency attacks and produce a decaying intensity signal.

    Input `buffer_data` is channels-first audio. Output `data` is a
    one-element array from low-pass filtering, RMS threshold onset pulses,
    and weighted-max history. Configure `lowpass_freq` in Hz, `threshold`
    in RMS units, and `decay_length` in audio updates."""
    nodeName = 'KickDecay'
    ui = {
        "title": "Kick Decay",
        "description": "Detect low-frequency attacks and produce a decaying intensity signal.",
        "category": "groups",
        "fields": [
            {"name": "buffer_data", "control": "port"},
            {"name": "lowpass_freq", "control": "slider", "unit": "Hz"},
            {"name": "threshold", "control": "slider"},
            {"name": "decay_length", "control": "slider", "scale": "logarithmic", "rebuild": True},
        ],
        "views": [{"kind": "meter", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(self, buffer_data: np.ndarray=np.zeros((2, FFT_SIZE)), lowpass_freq: float=300, threshold: float=0.35, decay_length: int=5, alias: str | None=None) -> None:
        super().__init__(nodes=[], terminals={'buffer_data': {'io': 'in'}, 'data': {'io': 'out'}}, alias=alias)
        self.buffer_data = DataElement(self, 'buffer_data', ElementValue(buffer_data))
        self.low_filter_node = LowFilterPipelineNode(buffer_data=buffer_data, lowpass_freq=lowpass_freq, alias=f'{self.alias}_low_filter')
        self.rms_node = RMSPipelineNode(buffer_data=self.low_filter_node.data, alias=f'{self.alias}_rms')
        self.trigger_node = TriggerNode(input_data=self.rms_node.data, trigger_mode=TriggerMode.GREATER, threshold=threshold, alias=f'{self.alias}_trigger')
        self.window_node = WindowNode(input_data=self.trigger_node.data, length=decay_length, alias=f'{self.alias}_window')
        self.window_function = DecreasingAvgWindowFct(window=self.window_node, avg_axis=0, alias=f'{self.alias}_window_function')
        self.lowpass_freq = self.low_filter_node.lowpass_freq
        self.threshold = self.trigger_node.threshold
        self.decay_length = self.window_node.length
        self.data = AnalysableElement(self, 'data', ElementValue(self.window_function.data))
        self.set_nodes([self.low_filter_node, self.rms_node, self.trigger_node, self.window_node, self.window_function])
