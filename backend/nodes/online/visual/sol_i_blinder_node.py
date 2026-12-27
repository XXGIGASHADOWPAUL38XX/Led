"""Show controls for the Elation SŌL I Blinder."""
from .festival_fixture_nodes import fixture_ui
from .fixture_signal_node import FixtureSignalNode


class SolIBlinderNode(FixtureSignalNode):
    nodeName = 'SolIBlinder'
    fixture_kind = 'elation_sol_i_blinder'
    input_shapes = {
        'dimmer': (1,), 'color': (3,), 'lime': (1,), 'amber': (1,), 'white': (1,),
        'strobe': (1,), 'strobe_mode': (1,), 'color_temperature': (1,), 'green_shift': (1,),
        'dim_to_warm': (1,), 'dmx': (21,),
    }
    ui = fixture_ui(
        'Elation SŌL I Blinder',
        'Automate the six emitters, white balance and shutter effects.',
        dimmer='Dimmer (0–1)', color='RGB color (0–255)', lime='Lime (0–1)', amber='Amber (0–1)',
        white='White (0–1)', strobe='Strobe speed (0–1, 0 = steady)',
        strobe_mode='Strobe mode (0 = regular, 1 = pulse, 2 = random)',
        color_temperature='White temperature (1800–8500 K, 0 = off)',
        green_shift='Green shift (−1 to 1)', dim_to_warm='Dim to warm (0 or 1)',
        dmx='Raw DMX (legacy)',
    )

    def __init__(self, dmx=None, alias=None, *, dimmer=None, color=None, lime=None, amber=None, white=None,
                 strobe=None, strobe_mode=None, color_temperature=None, green_shift=None, dim_to_warm=None):
        super().__init__(alias)
        self.dimmer = self.signal('dimmer', dimmer, [0])
        self.color = self.signal('color', color, [255, 255, 255])
        self.lime = self.signal('lime', lime, [0])
        self.amber = self.signal('amber', amber, [0])
        self.white = self.signal('white', white, [0])
        self.strobe = self.signal('strobe', strobe, [0])
        self.strobe_mode = self.signal('strobe_mode', strobe_mode, [0])
        self.color_temperature = self.signal('color_temperature', color_temperature, [0])
        self.green_shift = self.signal('green_shift', green_shift, [0])
        self.dim_to_warm = self.signal('dim_to_warm', dim_to_warm, [0])
        self.dmx = self.signal('dmx', dmx, [0, 0, 50, *([0] * 18)])
