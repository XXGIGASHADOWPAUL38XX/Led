"""Node template lookup and persistence within the configured library."""
from pathlib import Path

from .protocol import MAX_BYTES, decode
from .schemas import TemplateEntry, TemplateMetadata, NodeAsset
from .assets import AssetRepository


TEMPLATE_ROOT = Path(__file__).resolve().parents[1] / 'templates'


class TemplateLibrary(AssetRepository[NodeAsset]):
    def __init__(self, directory=None, initial=None, *, offline=False):
        self.offline = offline
        self.root = TEMPLATE_ROOT if directory is None else Path(directory)
        name = 'offline_node' if offline else 'node_templates'
        folder = self.root / name if directory is None else self.root
        super().__init__(folder, NodeAsset, 'template', '.led')
        self.initial = Path(initial) if initial is not None else TEMPLATE_ROOT / 'node_templates/init_template.led'

    def _paths(self):
        paths = {path.name: path for path in self.directory.glob('*.led') if path.is_file()}
        if not self.offline and self.initial.is_file():
            paths.setdefault(self.initial.name, self.initial)
        return paths

    def by_name(self, name):
        matches = [entry for entry in self.entries() if entry.metadata.name == name]
        if len(matches) > 1:
            for entry in matches:
                if entry.id == f'{name}{self.suffix}':
                    return entry
            raise ValueError('Several templates share this name.')
        return matches[0] if matches else None

    def save(self, asset: NodeAsset):
        existing = self.by_name(asset.metadata.name)
        if existing is None:
            return super().save(asset)
        self.write(existing.id, asset)
        return TemplateEntry(id=existing.id, metadata=asset.metadata)

    def read(self, template_id):
        path = self._paths()[template_id]
        if path.stat().st_size > MAX_BYTES:
            raise ValueError('Template exceeds 64 MB.')
        return path.read_bytes()

    def signature(self):
        """Cheap change detection; contents are decoded only when the library is requested."""
        entries = []
        for name, path in sorted(self._paths().items()):
            stat = path.stat()
            entries.append((name, stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size))
        return tuple(entries)

    def entries(self):
        entries = []
        for name, path in sorted(self._paths().items()):
            metadata = decode(self.read(name))['payload'].get('metadata')
            information = TemplateMetadata(name=path.stem) if metadata is None else TemplateMetadata.model_validate(metadata)
            entries.append(TemplateEntry(id=name, metadata=information))
        return entries
