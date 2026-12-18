"""Frame-clock history and lookahead for online output transforms."""
import numpy as np

from ..history import HistoryWindow


def stream_window(spec, shape, index, resolve, clock, future):
    if spec.get('axis') is not None:
        raise ValueError('Window axis is only available offline')
    start, end = spec['start'], spec['end']
    initial = spec.get('initial', 0)
    past_end = min(end, 0)
    past_count = max(0, past_end - start + 1)
    history = HistoryWindow(shape, past_count, initial, -past_end) if past_count else None
    clock_ref = spec.get('frameSource')
    frame_clock = resolve(clock_ref) if clock_ref else None
    first_future = max(1, start)
    if end > 0:
        HistoryWindow.validate_memory(shape, end - start + 1, 0)
        output = np.full((end - start + 1, *shape), initial, dtype=float)
    last_frame = last_epoch = None

    def update(value, append):
        nonlocal last_frame, last_epoch
        stamp = clock() if append else None
        epoch, stream_frame = stamp if stamp is not None else (None, None)
        frame = np.asarray(frame_clock.value).item() if frame_clock is not None and append else stream_frame
        if history is not None:
            if epoch != last_epoch:
                history.reset()
                last_frame = None
            if append and (stamp is None or stream_frame is not None) and (frame is None or frame != last_frame):
                history.append(value)
                last_frame = frame
            last_epoch = epoch
            if end <= 0:
                return history.value
            output[:past_count] = history.value
        if append:
            output[past_count:] = future(index, first_future, end, shape, initial)
        return output

    return update
