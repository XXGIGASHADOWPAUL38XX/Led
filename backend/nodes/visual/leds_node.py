from backend.overrides.point_count_node import PointCountNode

class LedsNode(PointCountNode):
    """Expose LED brightness and RGBA colors to graph and room subscribers.

    Inputs `data` and `brushes` provide arrays; `number_points` records the
    light count. The node performs no rendering or signal transformation."""
    workspace_side = 'right'
    fixture_kind = 'leds_band'
    nodeName = 'LedsNode'
    legacy_names = ('BarGraphChart',)
    ui = {
        "title": "LEDs",
        "description": "Display LED brightness and RGBA colors.",
        "category": "visual",
        "fields": [
            {"name": "data", "control": "port"},
            {"name": "number_points", "control": "slider", "label": "Points", "rebuild": True},
            {"name": "brushes", "control": "port"},
        ],
        "views": [{"kind": "lights", "data": "data", "colors": "brushes", "label": "Lights", "open": True}],
    }

    def __init__(self, data=None, number_points=None, brushes=None, alias: str | None = None) -> None:
        super().__init__(node_name=self.nodeName, terminals={'brushes': {'io': 'in'}, 'data': {'io': 'in'}}, alias=alias)
        self.init_points(number_points, data=(data, ()), brushes=(brushes, (4,)))
