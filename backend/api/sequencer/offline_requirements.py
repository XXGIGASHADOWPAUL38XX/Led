"""Portable contracts for the Stream Player outputs an online graph actually uses."""
from dataclasses import replace


def contract(port):
    return {'result': port.result, 'shape': list(port.shape), 'dtype': port.dtype, 'hopMs': port.hop_ms}


def wired_outputs(graph):
    outputs = {}
    for edge in graph['connections']:
        source = edge['source']
        if source['element'].startswith('offline:'):
            outputs.setdefault(source['nodeId'], set()).add(source['element'])
    return outputs


def record_requirements(graph, ports):
    available = {port.id: port for port in ports or ()}
    wired = wired_outputs(graph)
    for node in graph['nodes']:
        if node['type'] != 'StreamPlayer':
            continue
        parameters = node['parameters']
        saved = parameters.pop('offline_requirements', {})
        required = {key: saved[key] if key in saved else contract(available[key])
                    for key in sorted(wired.get(node['id'], ())) if key in saved or key in available}
        if required:
            parameters['offline_requirements'] = required


def bind_requirements(graph, ports):
    wired = wired_outputs(graph)
    available = {port.id: port for port in ports or ()}
    aliases = {}
    for node in graph['nodes']:
        if node['type'] != 'StreamPlayer':
            continue
        required = node['parameters'].get('offline_requirements', {})
        for old_id in sorted(wired.get(node['id'], set()) & required.keys()):
            specification = required[old_id]
            name = specification['result']
            exact = available.get(old_id)
            compatible = ([exact] if exact is not None and contract(exact) == specification
                          else [port for port in available.values() if contract(port) == specification])
            if len(compatible) != 1:
                reason = 'is ambiguous' if compatible else 'is missing or incompatible'
                raise ValueError(f'Offline export “{name}” {reason} in the selected player pipeline')
            if old_id in available and available[old_id] != compatible[0]:
                raise ValueError(f'Offline export “{name}” conflicts with another player output')
            if old_id not in available:
                aliases[old_id] = replace(compatible[0], id=old_id)
    if not aliases:
        return ports
    used = set().union(*wired.values())
    remapped = {port.source_id for port in aliases.values()}
    return (*[port for port in ports if port.id not in remapped or port.id in used], *aliases.values())
