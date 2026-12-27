"""Wireable scalar controls for Remap Range steps."""
from functools import partial
from uuid import NAMESPACE_URL, uuid5

import numpy as np

from backend.components.elements.parameters import DataElement
from backend.nodes.shared.array_ops import remap_ranges


PREFIX = '@remap/'
RANGES = ('inputRange', 'outputRange')
LABELS = {'inputRange': 'Input', 'outputRange': 'Output'}


def controls(step):
    if step['kind'] == 'remap' and 'id' in step:
        for key in RANGES:
            for index in range(2):
                yield f'{PREFIX}{step["id"]}/{key}/{index}', key, index


def assign_ids(chains):
    seen = set()
    for port, _, steps in chains:
        for index, step in enumerate(steps):
            if step['kind'] == 'remap':
                if 'id' not in step:
                    step['id'] = uuid5(NAMESPACE_URL, f'led:remap:{port}/{index}').hex
                id_ = step['id']
                if id_ in seen:
                    raise ValueError('Remap steps must have unique IDs')
                seen.add(id_)


def scalar(value):
    data = np.asarray(value)
    if data.shape not in ((), (1,)) or data.dtype.kind not in 'biuf' or not np.isfinite(data).all():
        return None
    return float(data.item())


def attach_controls(node, chain, incoming, resolve):
    linked = {}
    for step in chain:
        for name, key, index in controls(step):
            source = resolve(incoming[name]) if name in incoming else None
            if name in incoming and (source is None or scalar(source.value) is None):
                raise ValueError('Remap endpoints require a finite scalar')
            value = np.array([step[key][index]]) if source is None else source
            element = DataElement(node, name, value)
            vars(node)[name] = element
            node.pending_terminals[name] = {
                'io': 'in', 'label': f'Remap {LABELS[key]} {index + 1}', 'acceptsShapes': [[], [1]],
            }
            if source is not None:
                linked[name] = element
    return linked


def compile_remap(step, bindings):
    inputs, outputs = remap_ranges(step['inputRange'], step['outputRange'])
    if inputs[0] == inputs[1]:
        raise ValueError('Remap input range must have a nonzero span')
    endpoints = [(key, index, bindings[name]) for name, key, index in controls(step) if bindings and name in bindings]
    if not endpoints:
        return partial(np.interp, xp=inputs, fp=outputs)

    def apply(array):
        ranges = {key: list(step[key]) for key in RANGES}
        for key, index, element in endpoints:
            value = scalar(element.value)
            if value is not None:
                ranges[key][index] = value
        if ranges['inputRange'][0] == ranges['inputRange'][1]:
            ranges['inputRange'] = step['inputRange']
        inputs, outputs = remap_ranges(ranges['inputRange'], ranges['outputRange'])
        return np.interp(array, inputs, outputs)

    return apply
