"""Aim fixtures between two editable paths in room coordinates."""
import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.pipelines.pipeline import VisualPipeline

from .fixture_positions import position_matrix
from .path_geometry import DEFAULT_PATHS, MotionPaths, aim_angles
from .target_profile import MotionProfiles


class TiltPanMotionNode(CNode, VisualPipeline):
    nodeName = 'TiltPanMotion'
    input_shapes = {'positions': (3, 0)}
    ui = {
        'title': 'Tilt / pan motion',
        'description': 'Aim an ordered fixture group between two 3D paths.',
        'category': 'motion',
        'fields': [
            {'name': 'progress', 'control': 'slider', 'label': 'Progress'},
            {'name': 'positions', 'control': 'port', 'label': 'Position'},
            {'name': 'paths', 'control': 'motion-path', 'label': 'Edit motion', 'rebuild': True},
        ],
        'views': [
            {'kind': 'bars', 'data': 'pan', 'label': 'Pan', 'unit': '°'},
            {'kind': 'bars', 'data': 'tilt', 'label': 'Tilt', 'unit': '°'},
        ],
    }

    def __init__(self, progress=0.0, positions=None, paths=None, shape=None, alias=None, profiles=None):
        super().__init__(self.nodeName, {
            'progress': {'io': 'in', 'acceptsShapes': [[], [1]]},
            'positions': {'io': 'in'},
            'pan': {'io': 'out', 'adaptiveShape': positions is None and shape is None},
            'tilt': {'io': 'out', 'adaptiveShape': positions is None and shape is None},
            'targets': {'io': 'out', 'internal': True},
        }, alias=alias)
        self.progress = Parameter(self, 'progress', progress, minimum=0, maximum=1)
        if self.progress._value_source is not None:
            self.progress.minimum = self.progress.maximum = None
        dimensions = self.position_shape(shape if shape is not None else (3, 1))
        self.positions = DataElement(self, 'positions', np.zeros(dimensions) if positions is None else positions)
        _, count = self.position_shape(position_matrix(self.positions.value).shape)
        self.shape = Parameter(self, 'shape', (3, count), minimum=1, maximum=65536, integer=True)
        self.bind_size('shape', positions=None)
        self.paths = Parameter(self, 'paths', [list(map(list, path)) for path in DEFAULT_PATHS] if paths is None else paths)
        self.curves = MotionPaths(self.paths.value)
        self.paths.valueChanged.connect(self.update_paths)
        self.fractions = np.array([0.5]) if count == 1 else np.linspace(0, 1, count)
        target_profiles = MotionProfiles() if profiles is None else MotionProfiles.model_validate(profiles)
        self.profiles = Parameter(self, 'profiles', target_profiles.model_dump(mode='json'), kind='target-profiles')
        self.offsets = target_profiles.offsets(self.fractions)
        self.profiles.valueChanged.connect(self.update_profiles)
        self.pan = DataElement(self, 'pan', np.zeros((1, count)))
        self.tilt = DataElement(self, 'tilt', np.zeros((1, count)))
        self.targets = DataElement(self, 'targets', np.zeros((3, count)))
        self.c_update()

    @staticmethod
    def position_shape(shape):
        if len(shape) != 2 or shape[0] != 3 or not 1 <= shape[1] <= 64:
            raise ValueError('Motion requires 1–64 fixtures in a (3, N) position array')
        return tuple(shape)

    @classmethod
    def derived_output_shapes(cls, parameters, sizes):
        shape = sizes.get('shape', parameters.get('shape'))
        if shape is None:
            return {}
        _, count = cls.position_shape(shape)
        return {'pan': (1, count), 'tilt': (1, count)}

    def update_paths(self, paths):
        self.curves = MotionPaths(paths)

    @staticmethod
    def migrate_graph(node, graph):
        parameters = node.setdefault('parameters', {})
        profile = parameters.pop('profile', None)
        if profile is not None:
            parameters.setdefault('profiles', {'start': profile, 'end': profile})

    def update_profiles(self, profiles):
        self.offsets = MotionProfiles.model_validate(profiles).offsets(self.fractions)

    def validate_parameters(self, changes):
        progress = np.asarray(changes.get('progress', self.progress.value))
        if progress.shape not in ((), (1,)):
            raise ValueError('Progress requires one numeric value')
        if 'paths' in changes:
            MotionPaths(changes['paths'])
        if 'profiles' in changes:
            MotionProfiles.model_validate(changes['profiles']).offsets(self.fractions)

    def stream_value(self, name, element):
        return np.asarray(element.value).reshape(1) if name == 'progress' else super().stream_value(name, element)

    def c_update(self):
        value = float(np.asarray(self.progress.value).item())
        progress = np.clip(value, 0, 1) if np.isfinite(value) else 0
        start, end = self.offsets
        targets = self.curves.targets(progress, self.fractions, start + (end - start) * progress)
        pan, tilt = aim_angles(self.positions.value, targets)
        self.targets.value[...] = targets
        self.pan.value[0] = pan
        self.tilt.value[0] = tilt
