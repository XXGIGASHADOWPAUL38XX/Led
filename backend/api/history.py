"""Bounded command inverses; array frames and playback never enter history."""
from collections import deque
from copy import deepcopy


class History:
    structural = {"node.add", "node.remove", "node.configure", "connection.add", "connection.remove", "graph.load", "graph.restore", "graph.paste", "subgraph.update", "subgraph.group"}
    commands = structural | {"element.set", "graph.move"}

    def __init__(self, runtime):
        self.runtime = runtime
        self.entries = deque(maxlen=100)

    def capture(self, kind, payload):
        if kind == "element.set":
            element = {item["name"]: item for item in self.runtime.describe(self.runtime.nodes[payload["nodeId"]])["elements"]}[payload["element"]]
            value = self.runtime.element(payload["nodeId"], payload["element"]).value if element["kind"] == "data" else element["value"]
            return kind, {"nodeId": payload["nodeId"], "element": payload["element"],
                          "value": deepcopy(value)}
        if kind == "graph.move":
            desired = payload["positions"]
            positions = {node["id"]: node["position"][:] for node in self.runtime.graph["nodes"] if node["id"] in desired}
            return None if positions == desired else ("graph.move", {"positions": positions})
        return "graph.restore", {"graph": deepcopy(self.runtime.graph)}

    def record(self, inverse, session, kind, payload):
        group = payload.get("historyGroup")
        key = (session, group, kind, payload.get("nodeId"), payload.get("element")) if group is not None else None
        if key is None or not self.entries or self.entries[-1][1] != key:
            self.entries.append((inverse, key))

    def peek(self):
        if not self.entries:
            raise ValueError("Nothing to undo")
        return self.entries[-1][0]

    def discard_incompatible_groups(self, binding):
        kept = [entry for entry in self.entries if entry[0][0] != "graph.restore"
                or binding.changed_wired_group(entry[0][1]["graph"]) is None]
        if len(kept) == len(self.entries):
            return False
        self.entries = deque(kept, maxlen=self.entries.maxlen)
        return True
