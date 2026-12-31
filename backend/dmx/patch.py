"""Compile one fixture placement per address range."""
from dataclasses import dataclass
from typing import Annotated

from pydantic import Field

from backend.fixtures.profile import FixtureModel, Slot

from .encoder import Encoder


class PatchEntry(FixtureModel):
    fixtureId: str
    universe: Annotated[int, Field(ge=1, le=63999)] = 1
    address: Slot


class HardwarePatch(FixtureModel):
    entries: list[PatchEntry] = Field(default_factory=list)


@dataclass(frozen=True)
class PatchedFixture:
    fixture_id: str
    universe: int
    slots: slice
    encoder: Encoder


class CompiledPatch:
    def __init__(self, room, patch):
        fixtures = {fixture.id: fixture for fixture in room.fixtures if fixture.kind == 'gdtf'}
        occupied, fixture_ids = {}, set()
        self.fixtures = []
        self.idle = {}
        for entry in patch.entries:
            if entry.fixtureId not in fixtures or entry.fixtureId in fixture_ids:
                raise ValueError(f'Hardware patch requires distinct GDTF fixtures: {entry.fixtureId}')
            fixture_ids.add(entry.fixtureId)
            fixture = fixtures[entry.fixtureId]
            start = entry.address - 1
            end = start + fixture.mode.footprint
            footprint = [(entry.universe, slot) for slot in range(start, end)]
            if end > 512:
                raise ValueError(f'{fixture.name} needs channels {entry.address}–{end} in universe {entry.universe}, which ends at 512')
            conflict = next((occupied[slot] for slot in footprint if slot in occupied), None)
            if conflict is not None:
                raise ValueError(f'{fixture.name} overlaps {conflict} in universe {entry.universe}')
            occupied.update(dict.fromkeys(footprint, fixture.name))
            encoder = Encoder(fixture.mode)
            slots = slice(start, end)
            self.idle.setdefault(entry.universe, bytearray(512))[slots] = encoder.idle
            self.fixtures.append(PatchedFixture(entry.fixtureId, entry.universe, slots, encoder))
        self.idle = {universe: bytes(frame) for universe, frame in self.idle.items()}

    def frames(self, playback):
        rooms = playback['rooms']
        if not playback['transport']['playing'] or not rooms or not rooms[0]['activeClipId'] or rooms[0]['error']:
            return self.idle
        by_fixture = {output['fixtureId']: output['signals'] for output in rooms[0]['values']}
        frames = {universe: bytearray(frame) for universe, frame in self.idle.items()}
        for fixture in self.fixtures:
            signals = by_fixture.get(fixture.fixture_id)
            if signals is not None:
                frames[fixture.universe][fixture.slots] = fixture.encoder.encode(signals)
        return {universe: bytes(frame) for universe, frame in frames.items()}
