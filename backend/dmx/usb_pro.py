"""ENTTEC DMX USB Pro framing (API v1.44, Output Only Send DMX, label 6)."""
import numpy as np


def fixture_packet(slots, address, footprint):
    values = np.asarray(slots)
    if (values.shape != (footprint,) or values.dtype.kind not in 'biuf' or not np.isfinite(values).all()
            or np.any((values < 0) | (values > 255) | (values != np.rint(values)))):
        raise ValueError(f'Expected {footprint} integer DMX slots (0–255)')
    if not 1 <= address <= 513 - footprint:
        raise ValueError('The fixture footprint crosses the end of the DMX universe')
    payload = bytearray(513)  # Zero start code, followed by 512 slots.
    payload[address:address + footprint] = values.astype(np.uint8).tobytes()
    return b'\x7e\x06' + len(payload).to_bytes(2, 'little') + payload + b'\xe7'
