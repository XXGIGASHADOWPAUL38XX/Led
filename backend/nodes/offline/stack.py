"""Stack whole-track data using the offline array memory budget."""
from backend.nodes.online.pipelines.transforms.stack_node import StackNode


class OfflineStackNode(StackNode):
    shape_limit = 256 * 1024**2
