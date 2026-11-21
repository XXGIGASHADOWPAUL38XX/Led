"""The current player project for each room, stored separately from exported assets."""
from hashlib import sha256
import logging

from ..assets import AssetRepository
from .models import ShowProject


logger = logging.getLogger(__name__)


class RoomProjects:
    def __init__(self, directory):
        self.repository = AssetRepository(directory, ShowProject, 'room-project', '.ledproject')

    @staticmethod
    def key(room_id):
        return sha256(room_id.encode()).hexdigest() + '.ledproject'

    def load(self):
        for key in sorted(self.repository.paths()):
            try:
                project = self.repository.read(key)
                if project.roomId is None or key != self.key(project.roomId):
                    raise ValueError('The saved project belongs to a different room')
            except (OSError, ValueError, TypeError, KeyError) as error:
                logger.warning('Could not read saved room project %s: %s', key, error)
                continue
            yield project

    def save(self, project):
        try:
            self.repository.write(self.key(project.roomId), project)
        except OSError as error:
            raise ValueError(f'Could not save room player: {error.strerror}') from error
