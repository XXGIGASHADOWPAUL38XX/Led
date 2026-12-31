"""Portable CSV for already identified fixtures in a room."""
import csv
from io import StringIO

from pydantic import Field

from backend.api.sequencer.models import ShowModel
from backend.dmx.patch import PatchEntry
from .models import PatchFixtures


COLUMNS = ('Fixture ID', 'Name', 'Manufacturer', 'Model', 'Mode', 'Universe', 'Address', 'End', 'Group')


class PatchSheet(ShowModel):
    csv: str = Field(max_length=1_000_000)


def spreadsheet_text(value):
    return "'" + value if value.startswith(('=', '+', '-', '@', '\t', '\r')) else value


def export_patch(room):
    output = StringIO(newline='')
    writer = csv.writer(output)
    writer.writerow(COLUMNS)
    by_id = {fixture.id: fixture for fixture in room.fixtures}
    groups = {id_: group.name for group in room.fixtureGroups for id_ in group.fixtureIds}
    for entry in sorted(room.hardwarePatch.entries, key=lambda item: (item.universe, item.address)):
        fixture = by_id.get(entry.fixtureId)
        if fixture is not None and fixture.kind == 'gdtf':
            writer.writerow([
                *map(spreadsheet_text, (fixture.id, fixture.name, fixture.manufacturer, fixture.model, fixture.mode.name)),
                entry.universe, entry.address, entry.address + fixture.mode.footprint - 1,
                spreadsheet_text(groups.get(fixture.id, '')),
            ])
    return PatchSheet(csv=output.getvalue())


def import_patch(room, sheet):
    rows = csv.DictReader(StringIO(sheet.csv.removeprefix('\ufeff')), strict=True)
    by_id = {fixture.id: fixture for fixture in room.fixtures}
    by_name = {}
    for fixture in room.fixtures:
        by_name.setdefault(fixture.name.casefold(), []).append(fixture)
    try:
        headers = set(rows.fieldnames or ())
        if not {'Universe', 'Address'} <= headers or not headers.intersection(('Fixture ID', 'Name')):
            raise ValueError('Use the patch sheet columns Name or Fixture ID, Universe, and Address.')
        entries = []
        for row in rows:
            if len(entries) >= 512:
                raise ValueError('Import at most 512 patch rows at a time.')
            key = row.get('Fixture ID') or ''
            name = row.get('Name') or ''
            exact = by_id.get(key)
            matches = [exact] if exact is not None else by_name.get(name.casefold(), [])
            if len(matches) != 1 or matches[0].kind != 'gdtf':
                raise ValueError(f'Row {rows.line_num} needs one matching installed GDTF fixture: {name or key}')
            fixture = matches[0]
            for column, value in (('Manufacturer', fixture.manufacturer), ('Model', fixture.model), ('Mode', fixture.mode.name)):
                text = row.get(column)
                if text and text.casefold() != spreadsheet_text(value).casefold():
                    raise ValueError(f'Row {rows.line_num} has a different {column.lower()} for {fixture.name}')
            try:
                entries.append(PatchEntry(fixtureId=fixture.id, universe=row['Universe'], address=row['Address']))
            except ValueError:
                raise ValueError(f'Row {rows.line_num} needs a valid universe and address') from None
    except csv.Error as error:
        raise ValueError(f'Invalid CSV on row {rows.line_num}: {error}') from None
    if not entries:
        raise ValueError('The patch sheet has no fixture rows.')
    return PatchFixtures(entries=entries)
