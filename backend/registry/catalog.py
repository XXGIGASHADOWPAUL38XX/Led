"""Shared processing node metadata and isolated construction."""
import inspect
from backend.updatable.updatable import preview_nodes


class NodeCatalog:
    """Inspect registered node constructors and their Elements at runtime."""
    def __init__(self, classes=None):
        from backend.registry.registry import nodes
        from backend.nodes.online.simple.constant_array import ConstantArrayNode
        from backend.components.elements.parameters import Parameter

        selected = nodes if classes is None else classes
        self.classes = {cls.nodeName: cls for cls in selected}
        self.aliases = {name: cls.nodeName for cls in selected for name in cls.legacy_names}
        self.defaults, self.descriptions = {}, {}
        self.prototypes = []
        self.by_type = {}
        self.offline_library = None
        with preview_nodes():
            support = ConstantArrayNode(alias="ConstantArray.support")
            self.prototypes.append(support)
            for name, cls in self.classes.items():
                kwargs = {}
                if name == "Gathering":
                    kwargs.update(input_datas=[support.data], input_booleans=[support.length])
                node = cls(**kwargs)
                self.prototypes.append(node)
                self.by_type[name] = node
                if name == "ESP32":
                    node.close()
                fields = []
                for parameter in inspect.signature(cls).parameters:
                    if parameter.startswith("_") or parameter in ("alias", "parent", "terminals", "node_selector"):
                        continue
                    element = vars(node).get(parameter)
                    if type(element) is Parameter:
                        details = element.kind
                        if element.kind == "number":
                            details += f" [{element.minimum}, {element.maximum}], integer={element.integer}, optional={element.optional}"
                    else:
                        details = type(element).__name__
                    fields.append(f"{parameter}: {details}")
                self.defaults[name] = {key: value for key, value in kwargs.items()
                                       if key not in ("input_datas", "input_booleans")}
                self.descriptions[name] = f"{inspect.getdoc(cls) or name} Parameters: {', '.join(fields)}"
            if "SCPlaylistPlayer" in self.classes:
                self.defaults["SCPlaylistPlayer"]["playlist_url"] = inspect.signature(
                    self.classes["SCPlaylistPlayer"]).parameters["playlist_url"].default
