"""Read-only room coordinates shared by individual lights and fixture groups."""
import numpy as np

from backend.components.elements.parameters import DataElement


def position_matrix(positions):
    matrix = np.asarray(positions, dtype=float)
    if matrix.ndim != 2 or matrix.shape[0] != 3 or not matrix.shape[1] or not np.isfinite(matrix).all():
        raise ValueError('Positions require a finite (3, N) array')
    return matrix


class FixturePositionOutputs:
    @classmethod
    def static_output_values(cls, parameters):
        positions = parameters.get('positions')
        return {} if positions is None else {'position': position_matrix(positions)}

    @classmethod
    def derived_output_shapes(cls, parameters, sizes):
        return {name: value.shape for name, value in cls.static_output_values(parameters).items()}

    def add_position_output(self, positions):
        if positions is not None:
            self.pending_terminals['position'] = {'io': 'out', 'label': 'Position (m)'}
            self.position = DataElement(self, 'position', position_matrix(positions), editable=False)
