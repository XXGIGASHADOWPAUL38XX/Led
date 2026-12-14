"""Runtime adapters for declared wire policies."""
import numpy as np

from backend.components.elements.element_value import ElementValue
from backend.components.elements.parameters import DataElement


def broadcast_value(value, shape):
    array = np.asarray(value)
    if array.size == 1 and array.dtype.kind in 'biuf':
        return np.broadcast_to(array.reshape(()), shape)
    return value


def broadcast_source(source, shape):
    """Read through the source buffer. Reuse the view until the buffer changes."""
    previous = cache = None

    def read():
        nonlocal previous, cache
        value = source.value
        if value is not previous or cache is None:
            previous = value
            cache = broadcast_value(value, shape)
        return cache

    reference = ElementValue(None)
    adapter = DataElement(source.node, source.name, reference, register_in_node=False)
    reference.value = read
    adapter.valueChanged = source.valueChanged
    return adapter
