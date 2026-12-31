"""Read patches from older installations until their room is next committed."""
from hashlib import sha256

from backend.api.assets import AssetRepository
from backend.dmx.patch import HardwarePatch


class LegacyPatches:
    def __init__(self, directory):
        self.repository = AssetRepository(directory, HardwarePatch, 'hardware-patch', '.ledpatch')

    def read(self, room_id):
        key = sha256(room_id.encode()).hexdigest() + '.ledpatch'
        try:
            return self.repository.read(key)
        except (KeyError, FileNotFoundError):
            return HardwarePatch()
