from contextlib import contextmanager
from contextvars import ContextVar


audio_updatable_objects = []
visual_updatable_objects = []
_preview_updates = ContextVar('preview_updates', default=None)


def previewing():
    return _preview_updates.get() is not None


@contextmanager
def preview_nodes():
    updates = ([], [])
    token = _preview_updates.set(updates)
    try:
        yield updates
    finally:
        _preview_updates.reset(token)


class Updatable:
    def __init__(self):
        pass

    def c_update(self):
        pass


class AudioUpdatable(Updatable):
    def __init__(self):
        super().__init__()
        preview = _preview_updates.get()
        (audio_updatable_objects if preview is None else preview[0]).append(self)

    def c_update(self):
        super().c_update()


class VisualUpdatable(Updatable):
    def __init__(self):
        super().__init__()
        preview = _preview_updates.get()
        (visual_updatable_objects if preview is None else preview[1]).append(self)

    def c_update(self):
        super().c_update()
