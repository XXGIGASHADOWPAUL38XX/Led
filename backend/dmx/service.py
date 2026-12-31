"""A local ENTTEC output worker for one explicitly armed Player."""
from threading import Event, Thread
from time import monotonic

from serial import Serial, SerialException
from serial.tools.list_ports import comports

from .usb_pro import universe_packet


def devices():
    return [port.device for port in comports() if port.vid == 0x0403 and port.pid == 0x6001]


class DmxOutput:
    def __init__(self, player, room, patch, device):
        if device not in devices():
            raise ValueError('Select a connected ENTTEC-compatible USB interface')
        if len(patch.idle) != 1:
            raise ValueError('The ENTTEC USB Pro requires exactly one patched universe')
        self.player = player
        self.room = room
        self.patch = patch
        self.universe, idle = next(iter(patch.idle.items()))
        self.idle = universe_packet(idle)
        self.latest = (monotonic(), self.idle)
        self.error = ''
        self.done = Event()
        self.worker = Thread(target=self.run, name='led-dmx', daemon=True)
        self.device = device

    def start(self):
        self.worker.start()

    def update(self):
        if self.done.is_set():
            return
        try:
            if self.player.project.rooms != [self.room] or self.player.room_catalog.get(self.room.id) != self.room:
                raise ValueError('Room changed while output was armed. Arm it again to use the new patch.')
            frame = {
                'transport': {'playing': self.player.playing},
                'rooms': [self.player.rooms[self.room.id].frame(self.room, bound_only=True)],
            }
            self.latest = (monotonic(), universe_packet(self.patch.frames(frame)[self.universe]))
        except (ValueError, KeyError, IndexError, TypeError) as error:
            self.error = str(error)
            self.done.set()

    def run(self):
        try:
            with Serial(self.device, 57600, write_timeout=.2, exclusive=True) as usb:
                usb.write(self.idle)
                try:
                    while not self.done.wait(.025):
                        created, data = self.latest
                        usb.write(data if monotonic() - created < .25 else self.idle)
                finally:
                    usb.write(self.idle)
        except (OSError, SerialException) as error:
            self.error = str(error)
        finally:
            self.done.set()

    def close(self):
        self.done.set()
        self.worker.join(timeout=1)
