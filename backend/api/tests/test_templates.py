from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from backend.api.protocol import encode
from backend.api.templates import TemplateLibrary


class TemplateLibraryTests(unittest.TestCase):
    def test_saved_metadata_survives_listing_and_legacy_files_use_their_name(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            metadata = {'name': 'Evening lights', 'genre': 'Ambient', 'creator': 'Alex', 'description': 'Warm colors'}
            (root / 'saved.led').write_bytes(encode({'type': 'template', 'payload': {'metadata': metadata}}))
            (root / 'legacy.led').write_bytes(encode({'type': 'template', 'payload': {}}))
            library = TemplateLibrary(root, root / 'init_template.led')
            entries = {entry.id: entry.metadata.model_dump() for entry in library.entries()}
            self.assertEqual(entries['saved.led'], metadata)
            self.assertEqual(entries['legacy.led'], {'name': 'legacy', 'genre': None, 'creator': None, 'description': None})
