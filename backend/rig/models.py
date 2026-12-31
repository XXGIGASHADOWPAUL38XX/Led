"""Commands and snapshots for a room's fixture manager."""
from typing import Annotated, Literal

from pydantic import Field

from backend.api.sequencer.models import Id, ShowFixture, ShowModel, ShowRoom
from backend.dmx.patch import PatchEntry
from backend.fixtures.profile import FixtureMode, Slot


FixtureIds = Annotated[list[Id], Field(min_length=1, max_length=512)]


class RenameFixtures(ShowModel):
    kind: Literal['rename'] = 'rename'
    names: dict[Id, Annotated[str, Field(min_length=1, max_length=200)]]


class PatchFixtures(ShowModel):
    kind: Literal['patch'] = 'patch'
    entries: Annotated[list[PatchEntry], Field(min_length=1, max_length=512)]


class AutoPatchFixtures(ShowModel):
    kind: Literal['autoPatch'] = 'autoPatch'
    fixtureIds: FixtureIds
    universe: Annotated[int, Field(ge=1, le=63999)]
    start: Slot = 1


class RemoveFixtures(ShowModel):
    kind: Literal['unpatch', 'delete']
    fixtureIds: FixtureIds


class AddFixtures(ShowModel):
    kind: Literal['add'] = 'add'
    fixtures: Annotated[list[ShowFixture], Field(min_length=1, max_length=512)]


class ReplaceProfiles(ShowModel):
    kind: Literal['replace'] = 'replace'
    fixtureIds: FixtureIds
    manufacturer: str
    model: str
    profileRevision: Annotated[str, Field(pattern=r'^[a-f0-9]{64}$')]
    mode: FixtureMode


RigOperation = Annotated[
    RenameFixtures | PatchFixtures | AutoPatchFixtures | RemoveFixtures | AddFixtures | ReplaceProfiles,
    Field(discriminator='kind'),
]


class RigRevision(ShowModel):
    revision: str


class RigEdit(RigRevision):
    operations: Annotated[list[RigOperation], Field(min_length=1, max_length=32)]


class RigSnapshot(RigRevision):
    room: ShowRoom
    canUndo: bool


class RigPreview(RigEdit):
    room: ShowRoom


class FixtureDmxChannels(ShowModel):
    universe: int
    address: Slot
    defaults: list[int]
    idle: list[int]
