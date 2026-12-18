"""Map a scalar key to a configured value with a fallback."""
import json

import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def map_key(value):
    if isinstance(value, np.ndarray):
        if value.size != 1:
            raise ValueError('Map Value needs one key')
        value = value.item()
    return str(value).strip().casefold()


def map_output(value):
    if type(value) is str:
        return value
    data = np.atleast_1d(np.asarray(value))
    if not data.size or data.dtype.kind not in 'biuf' or not np.isfinite(data).all():
        raise ValueError('Map values must be text or nonempty finite numeric arrays')
    return data


class MapValueNode(CNode, AudioUpdatable):
    """Look up a case-insensitive key in an editable JSON object."""

    nodeName = 'MapValue'
    ui = {
        'title': 'Map Value',
        'description': 'Look up a key and return its mapped value or the default.',
        'category': 'transforms',
        'fields': [{'name': 'key', 'control': 'port', 'label': 'Key'},
                   {'name': 'mapping', 'control': 'table_mapping', 'label': 'Mapping', 'rebuild': True},
                   {'name': 'default', 'control': 'text', 'label': 'Default (JSON)', 'rebuild': True}],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Mapped value'}],
    }

    def __init__(self, key='', mapping='{}', default='0', alias=None):
        super().__init__(self.nodeName, {'key': {'io': 'in', 'variadic': True}, 'data': {'io': 'out'}}, alias=alias)
        self.key = DataElement(self, 'key', key)
        self.mapping = Parameter(self, 'mapping', mapping, kind='text')
        self.default = Parameter(self, 'default', default, kind='text')
        entries = json.loads(mapping)
        if type(entries) is not dict:
            raise ValueError('Map Value mapping must be a JSON object')
        self.fallback = map_output(json.loads(default))
        self.entries = {map_key(key): map_output(value) for key, value in entries.items()}
        if len(self.entries) != len(entries):
            raise ValueError('Map Value keys must be distinct after normalization')
        values = [self.fallback, *self.entries.values()]
        if any((type(value) is str) != (type(self.fallback) is str)
               or np.shape(value) != np.shape(self.fallback) for value in values):
            raise ValueError('Map values and the default must have the same type and shape')
        if type(self.fallback) is not str:
            dtype = np.result_type(*values)
            self.fallback = self.fallback.astype(dtype, copy=False)
            self.entries = {key: value.astype(dtype, copy=False) for key, value in self.entries.items()}
        self.data = DataElement(self, 'data', None)
        self.current_key = None
        self.c_update()

    def validate_parameters(self, changes):
        if {'mapping', 'default'} & changes.keys():
            raise ValueError('Configure Map Value to rebuild its mapping')

    def c_update(self):
        key = map_key(self.key.value)
        if key != self.current_key:
            self.data.value = self.entries.get(key, self.fallback)
            self.current_key = key
