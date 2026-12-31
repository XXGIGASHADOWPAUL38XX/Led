"""Dispatch authenticated ASGI traffic to private Led runtimes."""
import asyncio
from contextlib import AsyncExitStack
from hashlib import sha256
from pathlib import Path
import re
from shutil import copyfile
import time

from starlette.datastructures import Headers
from starlette.responses import JSONResponse

from .auth import SupabaseAuth
from backend.fixtures.catalog import GdtfCatalog
from backend.nodes.offline.pipeline import read_asset
from backend.playlists.repository import PlaylistRepository
from .runtime import Runtime
from .sequencer.projects import RoomProjects
from .sequencer.track_timing import METER_TEMPLATE, SECTION_TEMPLATE, SPECTRUM_TEMPLATE, TEMPO_TEMPLATE, enable_spectrum_stream
from .templates import TEMPLATE_ROOT, TemplateLibrary


# Install new bundled graphs and refresh known older copies.
OFFLINE_TEMPLATE_UPGRADES = {
    TEMPO_TEMPLATE: {
        '674fb278ba028700f9c8598e3c3f3b39308a0944923bb8b534937ff752086444',
    },
    METER_TEMPLATE: {
        'b4e41d63ab8e4998ce9f19c9bf01d8197860535e71df1884e4ab5c7d49df128d',
    },
    SECTION_TEMPLATE: {
        '0aade146e5e3a66272b0cfd1d80e23c17f54dcaaf297a5ae0b63b9561612477f',
        '6bd833e9589feb7334e912472e37c7104e90c0d48a389b6fe0266feafda5603e',
    },
    SPECTRUM_TEMPLATE: {
        'bce6621f9f012416684c65e668d692997f145106c9a83e440b2de912e1ef2b91',
        '2f31b2cfa4f9c00b669cc07123794c90c4fa83befad98b576c201a1da077b612',
        'c104d0eb448dc076ae632dc2d09276167ba0e9dcbbfb80477251efb7e9e07243',
        'f264c6114f23dcf5915e1b8d035ee1591ac536b5176d7552e1b620ae49430a0a',
    },
    'PCA RGB Sections - Temp.led': {
        '29cf4437e4bf99957469899a68d1c8a7a5ecee46350adcacd39374b1dc8114c1',
    },
    'Large Group Detection - Pre-PCA Temp.led': set(),
    'Sequencer Recognition - Temp.led': set(),
    'Feature Sequencer Recognition - Temp.led': set(),
    'FFT Bin Ranking.led': {
        '21cd3351c68c322d6f619e18d760700838ac05f3edb48e51518b0630e596f444',
        '0362e9caeebd11a8e114946631a7362e2810168e46cb404fc7d27a04758edbd9',
        'bc11ef32e38eceff2c949db5ae156367b391b84aafc6b550ab2ebde4d13eabbe',
        'e8f8d4c1a9a7402a4a9e849db6af0460fe8b5279d39d6beb988300c1e89bcc86',
    },
}


class Workspaces:
    def __init__(self, build_app, server_class, origin_pattern, initial_graph, *, directory=None):
        self.build_app = build_app
        self.server_class = server_class
        self.origin_pattern = origin_pattern
        self.initial_graph = initial_graph
        self.directory = directory if directory is not None else Path.home() / '.local' / 'share' / 'led' / 'users'
        self.workspaces = {}
        self.lock = asyncio.Lock()
        self.lifespans = AsyncExitStack()
        self.auth = SupabaseAuth()
        self.fixture_catalog = GdtfCatalog(TEMPLATE_ROOT / '.fixture-catalog.json')

    async def get(self, identity):
        user_id = identity.user_id
        async with self.lock:
            if user_id not in self.workspaces:
                root = self.directory / str(user_id)
                first_use = not root.exists()
                for folder, suffix in (('node_templates', '.led'), ('offline_node', '.led'), ('rooms', '.ledroom')):
                    target = root / folder
                    target.mkdir(parents=True, exist_ok=True)
                    if first_use:
                        for path in (TEMPLATE_ROOT / folder).glob(f'*{suffix}'):
                            copyfile(path, target / path.name)
                for relative in (
                    'rooms/untold-2025-main-stage.ledroom',
                    'rooms/bill-graham-civic-auditorium.ledroom',
                    'node_templates/Bill Graham - zerky.led',
                    'players/Bill Graham Player.ledplayer',
                ):
                    asset = TEMPLATE_ROOT / relative
                    target = root / relative
                    if asset.is_file() and not target.exists():
                        target.parent.mkdir(parents=True, exist_ok=True)
                        copyfile(asset, target)
                offline = TemplateLibrary(root / 'offline_node', offline=True)
                bundled = TemplateLibrary(offline=True)
                bundled_paths = bundled.paths()
                for name, old_versions in OFFLINE_TEMPLATE_UPGRADES.items():
                    target = offline.directory / name
                    if name in bundled_paths and (not target.exists() or (
                            old_versions and sha256(target.read_bytes()).hexdigest() in old_versions)):
                        offline.write(name, read_asset(bundled, name))
                if SPECTRUM_TEMPLATE in offline.paths():
                    spectrum = read_asset(offline, SPECTRUM_TEMPLATE)
                    if enable_spectrum_stream(spectrum):
                        offline.write(SPECTRUM_TEMPLATE, spectrum)
                runtime = Runtime()
                runtime.load(self.initial_graph)
                templates = TemplateLibrary(root / 'node_templates', initial=root / 'node_templates' / 'init_template.led')
                templates.root = root
                server = self.server_class(runtime, templates=templates, projects=RoomProjects(root / 'projects'),
                                           fixture_catalog=self.fixture_catalog)
                app = self.build_app(server)
                await self.lifespans.enter_async_context(app.router.lifespan_context(app))
                self.workspaces[user_id] = app
            app = self.workspaces[user_id]
            app.state.room_players.playlist_repository = PlaylistRepository(self.auth.url, self.auth.key, identity)
            return app

    async def __call__(self, scope, receive, send):
        if scope['type'] == 'lifespan':
            if (await receive())['type'] == 'lifespan.startup':
                await send({'type': 'lifespan.startup.complete'})
                if (await receive())['type'] == 'lifespan.shutdown':
                    await self.lifespans.aclose()
                    await self.fixture_catalog.close()
                    await self.auth.client.aclose()
                    await send({'type': 'lifespan.shutdown.complete'})
            return
        if scope['type'] == 'websocket':
            await self.websocket(scope, receive, send)
            return
        auth = Headers(scope=scope).get('authorization', '')
        scheme, _, token = auth.partition(' ')
        identity = await self.auth.verify(token) if scheme.lower() == 'bearer' else None
        if identity is None:
            await JSONResponse({'detail': 'Sign in to Led.'}, status_code=401)(scope, receive, send)
            return
        scope.setdefault('state', {})['identity'] = identity
        await (await self.get(identity))(scope, receive, send)

    async def websocket(self, scope, receive, send):
        headers = Headers(scope=scope)
        origin = headers.get('origin')
        incoming = await receive()
        if (incoming['type'] != 'websocket.connect' or scope['path'] not in ('/ws', '/offline/ws')
                or origin is None or not re.fullmatch(self.origin_pattern, origin)):
            await send({'type': 'websocket.close', 'code': 1008})
            return
        await send({'type': 'websocket.accept'})
        try:
            packet = await asyncio.wait_for(receive(), timeout=12)
        except TimeoutError:
            packet = {}
        identity = await self.auth.verify(packet.get('text')) if packet.get('type') == 'websocket.receive' else None
        if identity is None:
            await send({'type': 'websocket.close', 'code': 1008, 'reason': 'Sign in to Led'})
            return
        app = await self.get(identity)
        scope.setdefault('state', {})['identity'] = identity
        await send({'type': 'websocket.send', 'text': 'authenticated'})
        first = True
        closed = False

        async def open_receive():
            nonlocal first
            if first:
                first = False
                return incoming
            return await receive()

        async def open_send(message):
            nonlocal closed
            if message['type'] == 'websocket.close':
                closed = True
            if message['type'] != 'websocket.accept':
                await send(message)

        try:
            await asyncio.wait_for(app(scope, open_receive, open_send), max(0, identity.expires - time.time()))
        except TimeoutError:
            if not closed:
                await send({'type': 'websocket.close', 'code': 1008, 'reason': 'Session expired'})
