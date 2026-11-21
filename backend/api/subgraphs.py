"""Extract one mapped region from the workspace graph."""
from copy import deepcopy


def group_selection(graph, node_ids):
    selected = set(node_ids)
    graph = deepcopy(graph)
    children = [node for node in graph['nodes'] if node['id'] in selected]
    if len(children) != len(selected) or not children:
        raise ValueError('Select existing processing nodes to map')
    group_id, suffix = 'Map Subgraph', 2
    occupied = {node['id'] for node in graph['nodes']}
    while group_id in occupied:
        group_id = f'Map Subgraph {suffix}'
        suffix += 1
    left = min(node['position'][0] for node in children)
    top = min(node['position'][1] for node in children)
    for node in children:
        node['position'] = [node['position'][0] - left, node['position'][1] - top]

    inner, outer = [], []
    input_binding, output_binding = None, None
    for edge in graph['connections']:
        source, target = edge['source'], edge['target']
        source_inside = source['nodeId'] in selected
        target_inside = target['nodeId'] in selected
        if source_inside and target_inside:
            inner.append(edge)
            continue
        if target_inside:
            if input_binding is not None:
                raise ValueError('A map group accepts one incoming wire')
            input_binding = target
            edge['target'] = {'nodeId': group_id, 'element': 'input_data'}
        if source_inside:
            if output_binding is not None and source != output_binding:
                raise ValueError('A map group exposes one output')
            output_binding = source
            edge['source'] = {'nodeId': group_id, 'element': 'data'}
        outer.append(edge)
    group = {
        'id': group_id, 'type': 'MapSubgraph', 'position': [left, top], 'parameters': {},
        'subgraph': {'graph': {'nodes': children, 'connections': inner}, 'input': input_binding, 'output': output_binding},
    }
    return {
        'nodes': [node for node in graph['nodes'] if node['id'] not in selected] + [group],
        'connections': outer,
    }
