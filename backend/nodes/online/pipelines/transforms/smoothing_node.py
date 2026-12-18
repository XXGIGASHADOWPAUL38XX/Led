from backend.components.elements.parameters import Parameter, DataElement, ReferenceElement, NodeReferenceElement
from backend.updatable.updatable import AudioUpdatable

import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.overrides.CNode import CNode
from backend.nodes.online.window.window import WindowNode
from backend.windows_fcts.window_fct import WindowFct
from backend.nodes.online.windows_fcts.averaged_window_fct import AveragedWindowFct

class SmoothingNode(CNode, AudioUpdatable):
    """Wrap a history window and aggregation function for signal smoothing.

    Input `input_value` is a vector; output `data` has its last-axis length.
    Configure positive history `length`, update delay `offset`, `avg_axis`
    (default 0), and optional `window_function` (default AveragedWindowFct).
    Child nodes retain history; c_update attempts to copy the aggregate and
    keeps the previous output if that copy fails."""

    nodeName = "Smoothing"
    ui = {
        "title": "Smoothing",
        "description": "Wrap a history window and aggregation function for signal smoothing.",
        "category": "transforms",
        "fields": [
            {"name": "input_value", "control": "port"},
            {"name": "length", "control": "slider", "rebuild": True},
            {
                "name": "window_function",
                "control": "node-reference",
                "nodeTypes": [
                    "AveragedWindowFct",
                    "CeilWindowFct",
                    "DecreasingAvgWindowFct",
                    "MinWindowFct",
                    "MaxWindowFct",
                    "SumWindowFct",
                ],
            },
            {"name": "avg_axis", "control": "axis", "label": "Reduction axes"},
            {"name": "offset", "control": "slider"},
        ],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
            self,
            input_value: np.ndarray = np.zeros(0),
            length: int = 1,
            window_function: WindowFct | None = None,
            avg_axis: int | tuple[int, ...] | None = 0,
            offset: int = 0,
            alias: str | None = None,
    ) -> None:
        terminals = {
            "input_value": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)

        self.input_value = DataElement(self, 'input_value', ElementValue(input_value))

        self.length = Parameter(self, 'length', length, minimum=1, maximum=4096, integer=True)
        self.window = ReferenceElement(self, 'window', WindowNode(input_data=self.input_value, length=self.length.value, offset=offset, parent=self))

        window_function = NodeReferenceElement(self, 'window_function', ElementValue(AveragedWindowFct(self.window.value, avg_axis=avg_axis, parent=self)) if not window_function else window_function)
        self.window_function = window_function
        self.average_window = window_function
        self.avg_axis = self.average_window.value.avg_axis
        self.offset = self.window.value.offset

        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(self.input_value.value.shape[-1])))
        self.length.valueChanged.connect(self._sync_length)

    def _sync_length(self, value):
        self.data.value = np.zeros(self.input_value.value.shape[-1])
        self.window.value.length.value = value

    def c_update(self):
        if not hasattr(self, "average_window"):
            return
        try:
            self.data.value[...] = self.average_window.value.data.value
        except Exception as e:
            pass

    # def connected(self, localTerm, remoteTerm):
    #     super().connected(localTerm, remoteTerm)
