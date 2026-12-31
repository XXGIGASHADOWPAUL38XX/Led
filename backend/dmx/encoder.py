"""Encode compiled profile controls into fixture-local channel values."""
from dataclasses import dataclass
from math import isfinite


@dataclass(frozen=True)
class Write:
    slots: tuple[int, ...]
    signal: str
    component: int
    low: float
    high: float
    start: int
    end: int
    steps: tuple[int, ...]

    def apply(self, frame, signals):
        value = float(signals[self.signal][self.component])
        if not isfinite(value):
            raise ValueError(f'Fixture control {self.signal} must be finite')
        fraction = min(1., max(0., (value - self.low) / (self.high - self.low)))
        encoded = (self.steps[int(fraction * (len(self.steps) - 1) + .5)] if self.steps
                   else int(self.start + fraction * (self.end - self.start) + .5))
        for slot, byte in zip(self.slots, encoded.to_bytes(len(self.slots), 'big')):
            frame[slot] = byte


class Encoder:
    def __init__(self, mode):
        if not mode.dmx_supported:
            raise ValueError('This fixture mode is unsupported for hardware output')
        controls = {control.id: control for control in mode.controls}
        self.default = bytearray(mode.footprint)
        idle = bytearray(mode.footprint)
        self.writes = []
        for channel in mode.channels:
            slots = tuple(offset - 1 for offset in channel.offsets)
            safe = channel.default if channel.idle is None else channel.idle
            for slot, default_byte, idle_byte in zip(
                slots, channel.default.to_bytes(len(slots), 'big'), safe.to_bytes(len(slots), 'big'),
            ):
                self.default[slot] = default_byte
                idle[slot] = idle_byte
            if channel.control is not None:
                control = controls[channel.control]
                self.writes.append(Write(slots, control.id, channel.component, control.minimum,
                                         control.maximum, channel.start, channel.end, tuple(channel.steps or ())))
        if not any(channel.idle is not None for channel in mode.channels):
            raise ValueError('This mode has no verified dimmer-off mapping')
        self.idle = bytes(idle)

    def encode(self, signals):
        frame = self.default.copy()
        for write in self.writes:
            if write.signal in signals:
                write.apply(frame, signals)
        return frame
