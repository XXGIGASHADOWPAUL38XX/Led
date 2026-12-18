"""Use array windows when evaluating whole-track graphs."""
from backend.api.runtime import Runtime
from backend.transforms.offline.window import offline_window


def migrate_window_difference(graph, subgraph_input=None):
    converted = set()
    for node in graph['nodes']:
        if node['type'] == 'OfflineWindowDifference':
            converted.add(node['id'])
            node['type'] = 'Transform'
            parameters = node.setdefault('parameters', {})
            if 'values' in parameters:
                parameters['input_value'] = parameters.pop('values')
            start = -int(parameters.pop('past', 50))
            end = int(parameters.pop('future', 50))
            node.setdefault('transforms', {}).setdefault('data', []).insert(0, {
                'kind': 'window', 'mode': 'difference', 'start': start, 'end': end,
            })
        if node.get('subgraph') is not None:
            subgraph = node['subgraph']
            migrate_window_difference(subgraph['graph'], subgraph.get('input'))
    targets = [edge['target'] for edge in graph['connections']]
    if subgraph_input is not None:
        targets.append(subgraph_input)
    for target in targets:
        if target['nodeId'] in converted and target['element'] == 'values':
            target['element'] = 'input_value'


class OfflineRuntime(Runtime):
    def _migrate_graph(self, graph):
        migrate_window_difference(graph)
        super()._migrate_graph(graph)

    def _plan_windows(self, specs, dependencies):
        return {}, {}, {}, set()

    def _window(self, node_id, port, spec, shape, index, resolve):
        return offline_window(spec, shape)
