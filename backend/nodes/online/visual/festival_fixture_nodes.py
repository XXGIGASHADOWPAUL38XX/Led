"""Graph inputs for fixture families used by festival room layouts."""
import numpy as np

from backend.components.elements.parameters import Parameter, validate_shape
from .fixture_signal_node import FixtureSignalNode
from .moving_head_beam_node import MovingHeadBeamNode


def fixture_ui(title, description, **ports):
    return {
        'title': title, 'description': description, 'category': 'visual', 'views': [],
        'fields': [{'name': name, 'control': 'port', 'label': label} for name, label in ports.items()],
    }


class MovingHeadSpotNode(MovingHeadBeamNode):
    nodeName = 'MovingHeadSpot'
    fixture_kind = 'moving_head_spot'
    input_shapes = {**MovingHeadBeamNode.input_shapes, 'gobo': (1,)}
    ui = fixture_ui('Moving-head spot', 'Aim a spot and select a gobo pattern (0–2).',
                    pan='Pan (°)', tilt='Tilt (°)', dimmer='Dimmer', color='RGB color', gobo='Gobo')

    def __init__(self, pan=None, tilt=None, dimmer=None, color=None, gobo=None, alias=None, positions=None):
        super().__init__(pan, tilt, dimmer, color, alias, positions)
        self.gobo = self.signal('gobo', gobo, [0])


class MovingHeadWashNode(MovingHeadBeamNode):
    nodeName = 'MovingHeadWash'
    fixture_kind = 'moving_head_wash'
    ui = fixture_ui('Moving-head wash', 'Aim a soft, wide color wash.',
                    pan='Pan (°)', tilt='Tilt (°)', dimmer='Dimmer', color='RGB color')


class LaserProjectorNode(MovingHeadBeamNode):
    nodeName = 'LaserProjector'
    fixture_kind = 'laser_projector'
    ui = fixture_ui('Laser projector', 'Aim and color a simulated laser fan.',
                    pan='Scan pan (°)', tilt='Scan tilt (°)', dimmer='Dimmer', color='RGB color')


class StrobeFixtureNode(FixtureSignalNode):
    nodeName = 'RoomStrobe'
    fixture_kind = 'strobe'
    input_shapes = {'dimmer': (1,), 'color': (3,), 'rate': (1,)}
    ui = fixture_ui('LED strobe', 'Set flash rate in Hz, or use rate zero for steady light.',
                    dimmer='Dimmer', color='RGB color', rate='Rate (Hz)')

    def __init__(self, dimmer=None, color=None, rate=None, alias=None):
        super().__init__(alias)
        self.dimmer = self.signal('dimmer', dimmer, [0])
        self.color = self.signal('color', color, [255, 255, 255])
        self.rate = self.signal('rate', rate, [0])


class HazerNode(FixtureSignalNode):
    nodeName = 'RoomHazer'
    fixture_kind = 'hazer'
    input_shapes = {'density': (1,)}
    ui = fixture_ui('Hazer', 'Set simulated haze density from 0 to 1.', density='Density')

    def __init__(self, density=None, alias=None):
        super().__init__(alias)
        self.density = self.signal('density', density, [0])


class LedVideoPanelNode(FixtureSignalNode):
    nodeName = 'LedVideoPanel'
    fixture_kind = 'led_video_panel'
    ui = fixture_ui('LED video panel', 'Stream an RGB image with shape rows × columns × 3.', pixels='RGB image')

    @classmethod
    def required_input_shapes(cls, parameters):
        return {'pixels': validate_shape((parameters.get('rows', 16), parameters.get('columns', 16), 3))}

    def __init__(self, rows=16, columns=16, pixels=None, alias=None):
        if int(rows) != rows or int(columns) != columns or not (1 <= rows <= 128 and 1 <= columns <= 128):
            raise ValueError('Panel rows and columns must be integers between 1 and 128')
        self.input_shapes = {'pixels': (int(rows), int(columns), 3)}
        super().__init__(alias)
        self.rows = Parameter(self, 'rows', rows, minimum=1, maximum=128, integer=True)
        self.columns = Parameter(self, 'columns', columns, minimum=1, maximum=128, integer=True)
        self.pixels = self.signal('pixels', pixels, np.zeros(self.input_shapes['pixels']))
