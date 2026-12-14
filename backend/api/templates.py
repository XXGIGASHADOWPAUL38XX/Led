"""Node template lookup and persistence within the configured library."""
from pathlib import Path

from .protocol import MAX_BYTES, decode
from .schemas import TemplateEntry, TemplateMetadata, NodeAsset
from .assets import AssetRepository


class TemplateLibrary(AssetRepository[NodeAsset]):
    def __init__(self, directory=None, initial=None):
        root = Path(__file__).resolve().parents[2]
        super().__init__(Path(directory) if directory is not None else root / 'backend/templates', NodeAsset, 'template', '.led')
        self.initial = Path(initial) if initial is not None else root / 'frontend/public/templates/init_template.led'

    def _paths(self):
        paths = {path.name: path for path in self.directory.glob('*.led') if path.is_file()}
        if self.initial.is_file():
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
