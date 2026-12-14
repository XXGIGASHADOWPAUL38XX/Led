import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class OnsetGateNode(CNode, AudioUpdatable):
    """Emit the first frame of a run above a supplied local baseline."""

    nodeName = 'OnsetGate'
    input_shapes = {'flux': (1,), 'baseline': (1,), 'frame_clock': (4,)}
    ui = {
        'title': 'Onset Gate',
        'description': 'Emit one onset when flux crosses above its local baseline.',
        'category': 'features',
        'fields': [{'name': name, 'control': 'port'} for name in ('flux', 'baseline', 'frame_clock')]
        + [{'name': 'onset_ratio', 'control': 'slider', 'label': 'Onset ratio'},
           {'name': 'baseline_floor', 'control': 'slider', 'label': 'Baseline floor', 'step': 0.00001}],
        'views': [{'kind': 'trigger', 'data': 'data', 'label': 'Onset'}],
    }

    def __init__(self, flux=None, baseline=None, frame_clock=None, onset_ratio=1.5, baseline_floor=1e-5, alias=None):
        super().__init__(self.nodeName, {name: {'io': 'in'} for name in self.input_shapes} | {'data': {'io': 'out'}}, alias=alias)
        self.flux = DataElement(self, 'flux', np.zeros(1) if flux is None else flux)
        self.baseline = DataElement(self, 'baseline', np.zeros(1) if baseline is None else baseline)
        self.frame_clock = DataElement(self, 'frame_clock', frame_clock)
        self.onset_ratio = Parameter(self, 'onset_ratio', onset_ratio, minimum=0.01, maximum=100)
        self.baseline_floor = Parameter(self, 'baseline_floor', baseline_floor, minimum=0, maximum=1)
        self.data = AnalysableElement(self, 'data', np.zeros(1))
        self.epoch = self.last_frame = None
        self.above = False

    def c_update(self):
        clock = self.frame_clock.value
        if clock is not None:
            epoch = tuple(clock[:2])
            frame = clock[2]
            if epoch != self.epoch:
                self.epoch, self.last_frame, self.above = epoch, None, False
            if frame < 0:
                self.data.value[0] = 0
                return
            if frame == self.last_frame:
                return
            self.last_frame = frame
        above = self.flux.value[0] > self.onset_ratio.value * max(self.baseline.value[0], self.baseline_floor.value)
        self.data.value[0] = above and not self.above
        self.above = above
