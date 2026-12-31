"""Allocate free DMX slots for an ordered set of fixtures."""
from backend.dmx.patch import PatchEntry


def next_addresses(fixtures, selected, existing, universe, start):
    occupied = sorted((entry.address, entry.address + fixtures[entry.fixtureId].mode.footprint)
                      for entry in existing if entry.universe == universe)
    result = []
    for fixture in selected:
        width = fixture.mode.footprint
        for first, end in occupied:
            if start + width <= first:
                break
            if start < end:
                start = end
        if start + width > 513:
            raise ValueError(f'{fixture.name} needs {width} free channels in universe {universe}')
        result.append(PatchEntry(fixtureId=fixture.id, universe=universe, address=start))
        start += width
    return result
