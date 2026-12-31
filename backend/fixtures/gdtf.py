"""Import bounded GDTF archives through pygdtf. DMX offsets are always one-based."""
from collections import Counter
from hashlib import sha256
from io import BytesIO
import re
from zipfile import BadZipFile, ZipFile
from xml.etree.ElementTree import ParseError

import pygdtf
from pygdtf.geometries import Geometry, GeometryBeam

from .profile import Channel, Control, FixtureMode, FixtureProfile, RESERVED_CONTROLS

MAX_ARCHIVE_BYTES = 16 * 1024 * 1024
MAX_DESCRIPTION_BYTES = 4 * 1024 * 1024

ADDITIVE = {'ColorAdd_R': 0, 'ColorAdd_G': 1, 'ColorAdd_B': 2}
SUBTRACTIVE = {'ColorSub_C': 0, 'ColorSub_M': 1, 'ColorSub_Y': 2}
COLOR_CHANNELS = ADDITIVE | SUBTRACTIVE
AIM = {'Pan': 'pan', 'Tilt': 'tilt'}
LEVELS = {'Dimmer': 'dimmer', 'ColorAdd_W': 'white', 'ColorAdd_L': 'lime', 'ColorAdd_A': 'amber'}


def channel_value(value, width, *, upper=False):
    shift = 8 * (width - value.byte_count)
    if shift < 0:
        return value.value >> -shift
    return (value.value << shift) + ((1 << shift) - 1 if upper else 0)


def candidates(channel):
    functions = [function for logical in channel.logical_channels for function in logical.channel_functions]
    return [function for function in functions if str(function.attribute) not in {'None', 'NoFeature'}]


def beam_angle(source, mode):
    root = source.geometries.get_geometry_by_name(mode.geometry)
    if not isinstance(root, Geometry):
        return None
    beams = [root] if type(root) is GeometryBeam else source.geometries.get_geometry_by_type(root, GeometryBeam)
    return next((beam.beam_angle for beam in beams if 0 < beam.beam_angle <= 180), None)


def import_mode(mode, angle):
    source = [channel for channel in mode.dmx_channels if channel.offset]
    by_break = {channel.dmx_break for channel in source}
    warnings = []
    if len(by_break) > 1:
        warnings.append('This mode uses multiple DMX breaks. Select a single-break mode for hardware output.')
        first = next(iter(source)).dmx_break
        source = [channel for channel in source if channel.dmx_break == first]

    entries = [(channel, candidates(channel)) for channel in source]
    geometries = {}
    for channel, functions in entries:
        for function in functions:
            attribute = str(function.attribute)
            if attribute in COLOR_CHANNELS:
                geometries.setdefault(channel.geometry, set()).add(attribute)
    rgb_geometry, = geometries if len(geometries) == 1 else (None,)
    color = geometries.get(rgb_geometry) in (set(ADDITIVE), set(SUBTRACTIVE))
    counts = Counter(str(function.attribute) for _, functions in entries for function in functions)
    channels, controls = [], {}
    for channel, functions in entries:
        offsets = channel.offset
        width = len(offsets)
        default = channel_value(channel.default, width) if channel.default else 0
        mapping = {}
        # Only named shutter positions are used. Interpolating between them could select strobe.
        shutter_values = {}
        if any(str(function.attribute).startswith('Shutter') for function in functions):
            for function in functions:
                if not str(function.attribute).startswith('Shutter') or function.mode_master.str_link:
                    continue
                for setting in function.channel_sets:
                    name = (setting.name or '').strip().casefold()
                    if name in {'closed', 'shutter closed', 'open', 'shutter open'}:
                        shutter_values[name.removeprefix('shutter ')] = channel_value(setting.dmx_from, width)
        if shutter_values.keys() == {'closed', 'open'}:
            port = 'shutter' if 'shutter' not in controls else f'shutter_{offsets[0]}'
            values = [shutter_values['closed'], shutter_values['open']]
            # Open by default only when intensity can independently be set to zero.
            has_dimmer = any(str(function.attribute) == 'Dimmer' for _, items in entries for function in items)
            controls[port] = Control(id=port, label='Shutter (0 closed, 1 open)', default=[int(has_dimmer or default == values[1])])
            mapping = dict(control=port, steps=values, idle=values[0])
        # A channel with competing writable functions requires explicit function selection.
        # A dimmer with separate reset/unused ranges can use just its intensity range.
        eligible = [function for function in functions if str(function.attribute) == 'Dimmer']
        if not eligible and len(functions) == 1:
            eligible = functions
        if not mapping and len(eligible) == 1:
            function, = eligible
            attribute = str(function.attribute)
            reserved = attribute.lower().startswith(('reset', 'control', 'lamp', 'macro'))
            if not reserved and not function.mode_master.str_link and not function.dmx_profile.str_link and function.dmx_invert.value != 'Yes':
                component = 0
                low, high = 0, 1
                unit = 'normalized'
                steps = None
                if color and attribute in COLOR_CHANNELS and channel.geometry == rgb_geometry and counts[attribute] == 1:
                    port, label, high = 'color', 'RGB color (0–255)', 255
                    component = COLOR_CHANNELS[attribute]
                    unit = 'rgb-byte'
                elif attribute in AIM and function.physical_from.value != function.physical_to.value:
                    port, label = AIM[attribute], f'{attribute} (°)'
                    low, high = function.physical_from.value, function.physical_to.value
                    unit = 'degrees'
                elif function.wheel.str_link and len(function.channel_sets) > 1:
                    port = 'gobo' if attribute == 'Gobo1' else attribute
                    label = f'{function.name or attribute} (slot index)'
                    unit = 'index'
                    ordered = sorted(function.channel_sets, key=lambda group: channel_value(group.dmx_from, width))
                    steps = [channel_value(group.dmx_from, width) for group in ordered]
                    high = len(steps) - 1
                else:
                    port, label = LEVELS.get(attribute, attribute), function.name or attribute
                if counts[attribute] > 1 and port != 'color':
                    port = f'{port}_{channel.geometry or offsets[0]}'
                    label = f'{label} · {channel.geometry or offsets[0]}'
                port = re.sub(r'[^A-Za-z0-9_]', '_', port)[:80]
                if not port or not port[0].isalpha() or port in RESERVED_CONTROLS or (port in controls and port != 'color'):
                    port = f'channel_{offsets[0]}'
                start = channel_value(function.dmx_from, width)
                end = channel_value(function.dmx_to, width, upper=True)
                if attribute in SUBTRACTIVE and port == 'color':
                    start, end = end, start
                if high < low:
                    low, high, start, end = high, low, end, start
                fraction = min(1, max(0, (default - start) / (end - start))) if end != start else 0
                value = 0 if attribute == 'Dimmer' else low + (high - low) * fraction
                if steps is not None:
                    value = sum(slot <= default for slot in steps) - 1
                    value = max(0, value)
                initial = controls.setdefault(port, Control(
                    id=port, label=label, unit=unit, minimum=low, maximum=high,
                    default=[0, 0, 0] if port == 'color' else [value],
                ))
                initial.default[component] = value
                mapping = dict(control=port, component=component, start=start, end=end, steps=steps)
                if attribute == 'Dimmer':
                    if function.physical_from.value == 0:
                        mapping['idle'] = start
                    elif function.physical_to.value == 0:
                        mapping.update(start=end, end=start, idle=end)
        if not mapping and functions:
            warnings.append(f'Slot {offsets[0]} uses its profile default. Shared, conditional, curved, or device-control functions are not exposed.')
        channels.append(Channel(offsets=offsets, default=default, **mapping))

    return FixtureMode(name=mode.name, channels=channels, controls=list(controls.values()),
                       warnings=warnings, dmx_supported=len(by_break) == 1, beam_angle=angle)


def import_gdtf(data, share_revision=None):
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError('GDTF archive exceeds 16 MB')
    try:
        with ZipFile(BytesIO(data)) as archive:
            description = archive.getinfo('description.xml')
            if description.file_size > MAX_DESCRIPTION_BYTES:
                raise ValueError('GDTF description exceeds 4 MB')
            if '<!DOCTYPE' in archive.read(description).decode('utf-8-sig').upper():
                raise ValueError('GDTF descriptions cannot contain a document type declaration')
        with pygdtf.FixtureType(BytesIO(data)) as source:
            modes = [import_mode(mode, beam_angle(source, mode)) for mode in source.dmx_modes
                     if any(channel.offset for channel in mode.dmx_channels)]
            if not modes:
                raise ValueError('GDTF file has no addressable DMX modes')
            return FixtureProfile(
                manufacturer=source.manufacturer or 'Unknown manufacturer', model=source.name or 'Unnamed fixture',
                fixture_type=source.fixture_type_id or sha256(data).hexdigest(),
                revision=sha256(data).hexdigest(), source='gdtf' if share_revision is None else 'gdtf-share',
                share_revision=share_revision, modes=modes,
            )
    except (BadZipFile, KeyError, ParseError, AttributeError, IndexError, TypeError, RecursionError, ZeroDivisionError) as error:
        raise ValueError(f'Invalid GDTF fixture description: {error}') from error
