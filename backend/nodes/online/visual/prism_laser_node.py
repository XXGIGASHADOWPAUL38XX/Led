"""Live inputs for the simulated Lightwave Prism 60 W projector."""
from .festival_fixture_nodes import LaserProjectorNode, fixture_ui


class PrismLaserNode(LaserProjectorNode):
    nodeName = 'PrismLaser'
    fixture_kind = 'lightwave_prism_60w'
    input_shapes = {**LaserProjectorNode.input_shapes, 'pattern': (1,), 'spread': (1,)}
    ui = fixture_ui(
        'Lightwave Prism 60 W',
        'Simulated patterns: 0 = beam, 1 = fan, 2 = cone. Spread is the full scan angle in degrees.',
        pan='Scan pan (°)', tilt='Scan tilt (°)', dimmer='Dimmer', color='RGB color',
        pattern='Pattern (0–2)', spread='Spread (°)',
    )

    def __init__(self, pan=None, tilt=None, dimmer=None, color=None, pattern=None, spread=None, alias=None, positions=None):
        super().__init__(pan, tilt, dimmer, color, alias, positions)
        self.pattern = self.signal('pattern', pattern, [0])
        self.spread = self.signal('spread', spread, [24])
