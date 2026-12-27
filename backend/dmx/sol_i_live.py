"""Mirror one SŌL I Blinder in Led Player to a dedicated ENTTEC DMX USB Pro universe."""
import argparse
from getpass import getpass

from serial import Serial
from websockets.sync.client import connect

from backend.api.protocol import decode, encode
from backend.nodes.online.visual.sol_i_blinder_node import SolIBlinderNode
from .usb_pro import fixture_packet


def player_slots(payload, room_id, fixture_id):
    show = payload.get('show')
    if not show or not show['transport']['playing']:
        return None
    for room in show['rooms']:
        if room['roomId'] == room_id and room['activeClipId'] and not room['error']:
            return next((value['signals'].get('dmx') for value in room['values']
                         if value['fixtureId'] == fixture_id), None)
    return None


def mirror(socket, usb, room, fixture, address, player=None):
    footprint, = SolIBlinderNode.input_shapes['dmx']
    blackout = fixture_packet([0] * footprint, address, footprint)
    previous = blackout
    usb.write(blackout)
    try:
        socket.send(encode({'type': 'show.watch', 'payload': {
            'enabled': True, 'roomId': room, 'roomIds': [room], 'playerId': player,
        }}))
        while True:
            message = decode(socket.recv(timeout=1))
            if message['type'] == 'error':
                raise ValueError(message['payload']['message'])
            if message['type'] != 'frame':
                continue
            payload = message['payload']
            slots = player_slots(payload, room, fixture)
            packet = blackout if slots is None else fixture_packet(slots, address, footprint)
            if packet != previous:
                usb.write(packet)
                previous = packet
            socket.send(encode({'type': 'frame.ack', 'payload': {'sequence': payload['sequence']}}))
    finally:
        usb.write(blackout)
        usb.flush()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000, help='Local Led API port')
    parser.add_argument('--device', required=True, help='ENTTEC DMX USB Pro serial device')
    parser.add_argument('--room', default='untold-2025-main-stage')
    parser.add_argument('--player', help='Saved player ID from the Player URL, if using a saved player')
    parser.add_argument('--fixture', default='room-fixture:untold-sol-i-001')
    parser.add_argument('--address', type=int, default=1, help='Physical fixture start address (1–492)')
    args = parser.parse_args()
    fixture_packet([0] * 21, args.address, 21)
    token = getpass('Led access token: ')
    try:
        with connect(f'ws://127.0.0.1:{args.port}/ws', origin='http://127.0.0.1:3000', max_size=64 * 1024**2) as socket:
            socket.send(token)
            if socket.recv(timeout=12) != 'authenticated':
                raise ValueError('Led authentication failed')
            with Serial(args.device, 57600, write_timeout=1) as usb:
                mirror(socket, usb, args.room, args.fixture, args.address, args.player)
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
