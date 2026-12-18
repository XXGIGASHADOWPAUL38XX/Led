"""Deterministic browser-test server: cached synthetic music, no network or audio device."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
from backend.api.templates import TemplateLibrary
from backend.api.assets import AssetRepository, SavedRoom, SavedPlayer
from backend.api.sequencer.models import ShowRoom
from backend.api.protocol import encode, decode
import numpy as np
import uvicorn
from backend.api.runtime import Runtime
from backend.api.server import Server, create_app, uvicorn_options


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8001)
    args = parser.parse_args()
    runtime = Runtime(preview=True)
    runtime.load({'nodes': [{'id': 'Test playlist', 'type': 'SCPlaylistPlayer', 'parameters': {'playlist_url': ''}}], 'connections': []})
    player = runtime.players['Test playlist']
    player._entries = [{'url': f'https://soundcloud.com/fixture/music-{name}', 'duration': duration} for name, duration in [('one', 30), ('two', 45), ('three', 20)]]
    player._tracks = [(np.zeros((duration * 44100, 2), dtype=np.float32), 44100) for duration in (30, 45, 20)]
    player._seek_ratios = [0, 0, 0]
    def saved_template(name, color, legacy=False):
        graph = {'nodes': [{'id': 'strip', 'type': 'LedsNode', 'position': [600, 0],
            'parameters': {'number_points': 6, 'data': [1] * 6, 'brushes': [color] * 6}}], 'connections': []}
        if legacy:
            graph['nodes'].extend([
                {'id': 'Legacy playlist', 'type': 'SCPlaylistPlayer', 'position': [0, 0],
                 'parameters': {'playlist_url': 'https://soundcloud.com/other/sets/other', 'browser': 'other', 'profile': 'other'}},
                {'id': 'Audio', 'type': 'StreamPlayer', 'position': [300, 0], 'parameters': {}},
            ])
            graph['connections'] = [{'id': source, 'source': {'nodeId': 'Legacy playlist', 'element': source},
                'target': {'nodeId': 'Audio', 'element': target}}
                for source, target in [('audio', 'audio_in'), ('sample_rate', 'sample_rate_in'), ('enqueue_token', 'enqueue_token')]]
        return encode({'type': 'template', 'payload': {'version': 1, 'graph': graph, 'ui': {},
            'metadata': {'name': name, 'genre': None, 'author': 'Expert', 'roomId': 'default', 'description': None}}})

    with TemporaryDirectory(prefix='led-player-templates-') as directory:
        mapped = Path(__file__).resolve().parents[2] / 'templates' / 'node_templates' / 'Mapped RMS.led'
        Path(directory, mapped.name).write_bytes(mapped.read_bytes())
        for name, color in [('Green wash', [0, 255, 0, 255]), ('Blue wash', [0, 0, 255, 255]), ('legacy', [255, 0, 0, 255])]:
            Path(directory, f'{name}.led').write_bytes(saved_template(name, color, legacy=name == 'legacy'))
        server = Server(runtime, templates=TemplateLibrary(directory=directory))
        server.sequencer.templates = server.templates
        server.room_players.templates = server.templates
        server.room_assets = AssetRepository(Path(directory) / "rooms", SavedRoom, "room", ".ledroom")
        server.player_assets = AssetRepository(Path(directory) / "players", SavedPlayer, "player", ".ledplayer")
        server.room_players.register(ShowRoom(id="other", name="Other room"))
        foreign = decode(saved_template("Other wash", [0, 0, 255, 255]))
        foreign["payload"]["metadata"]["roomId"] = "other"
        Path(directory, "Other wash.led").write_bytes(encode(foreign))
        app = create_app(server)

        @app.put('/test/template')
        async def add_library_file():
            Path(directory, 'Reactive library.led').write_bytes(saved_template('Reactive library', [255, 255, 0, 255]))
            return {}

        @app.delete('/test/template')
        async def remove_library_file():
            Path(directory, 'Reactive library.led').unlink(missing_ok=True)
            return {}

        uvicorn.run(app, host='127.0.0.1', port=args.port, **uvicorn_options)


if __name__ == '__main__':
    main()
