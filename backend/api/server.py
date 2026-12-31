"""Run the headless processing API: python -m backend.api.server --port 8000."""
import argparse
import asyncio
from contextlib import asynccontextmanager, suppress
import logging
import re
import time

from fastapi import FastAPI, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

from backend.components.elements.signal import drain_signals

from .catalog import Catalog
from .handlers import Handlers
from .openapi import document
from .protocol import MAX_BYTES, decode, encode, event
from .rest import routes
from .router import Router
from .schemas import CatalogNode, Model
from .templates import TEMPLATE_ROOT, TemplateLibrary
from .offline import routes as offline_routes
from .assets import AssetRepository, SavedRoom, SavedPlayer, routes as asset_routes
from .playlists import routes as playlist_routes
from .fixtures import routes as fixture_routes
from .rig import routes as rig_routes
from backend.rig.service import RigService
from backend.fixtures.catalog import GdtfCatalog
from .sequencer.players import RoomPlayers
from .sequencer.models import ShowWatch
from .sequencer.runtime import analysis_hop, manages_analysis
from .sequencer.rest import routes as sequencer_routes

logger = logging.getLogger(__name__)
# Only the local frontend (any port) or non-browser clients may drive the lights.
LOCAL_ORIGIN = r"http://(localhost|127\.0\.0\.1)(:\d+)?"
# Compression trades CPU for bandwidth; packed numeric frames stay raw.
# The WebSocket carries what must stay live; everything else is an HTTP resource (backend/api/rest.py).
WEBSOCKET_COMMANDS = {"element.set", "streams.update", "frame.ack"}
uvicorn_options = {"ws_max_size": MAX_BYTES, "ws_max_queue": 16, "ws_per_message_deflate": False}


class Session:
    def __init__(self, socket):
        self.socket = socket
        self.outbox = asyncio.Queue(maxsize=128)
        self.subscriptions = set()
        self.in_flight = None
        self.sequence = 0
        self.show_enabled = False
        self.show_rooms = set()
        self.player_room = "default"
        self.player_id = None

    async def send(self, message):
        # Never grow an unbounded reliable queue for an unresponsive client.
        try:
            self.outbox.put_nowait(encode(message))
        except asyncio.QueueFull:
            await self.socket.close(code=1013, reason="Client is too slow; reconnect for a snapshot")

    async def write(self):
        while True:
            await self.socket.send_bytes(await self.outbox.get())


class Server:
    def __init__(self, runtime, *, templates=None, projects=None, offline=False, fixture_catalog=None):
        self.runtime = runtime
        self.sessions = set()
        self.catalog = Catalog(runtime.catalog.classes)
        self.templates = TemplateLibrary() if templates is None else templates
        self.offline = offline
        self.owns_fixture_catalog = not offline and fixture_catalog is None
        self.fixture_catalog = (GdtfCatalog(self.templates.root / '.fixture-catalog.json')
                                if self.owns_fixture_catalog else fixture_catalog)
        self.dmx_output = None
        if not offline:
            runtime.catalog.offline_library = (TemplateLibrary(offline=True) if self.templates.root == TEMPLATE_ROOT
                                               else TemplateLibrary(self.templates.root / 'offline_node', offline=True))
        self.room_assets = AssetRepository(self.templates.root / "rooms", SavedRoom, "room", ".ledroom")
        self.player_assets = AssetRepository(self.templates.root / "players", SavedPlayer, "player", ".ledplayer")
        self.room_players = RoomPlayers(runtime, self.templates, projects)
        self.room_players.assets = self.player_assets
        if not offline:
            for asset_id in sorted(self.room_assets.paths()):
                self.room_players.register(self.room_assets.read(asset_id).room)
            self.room_players.load_projects()
        self.sequencer = None if offline else self.room_players.get("default")
        self.handlers = Handlers(runtime, self.broadcast, lambda: {**runtime.players, **{key: node for player in self.room_players.all() for key, node in player.music.owned.items()}},
                                 activate_room=None if offline else self.room_players.get)
        self.router = Router(self.handlers)
        self.rigs = None if offline else RigService(self)

    async def broadcast(self, message):
        if self.sessions:
            await asyncio.gather(*(session.send(message) for session in tuple(self.sessions)))

    async def connect(self, socket: WebSocket):
        origin = socket.headers.get("origin")
        if origin is not None and not re.fullmatch(LOCAL_ORIGIN, origin):
            await socket.close(code=1008, reason="Origin not allowed")
            return
        await socket.accept()
        session = Session(socket)
        self.sessions.add(session)
        writer = asyncio.create_task(session.write())
        try:
            await self.greet(session)
            while (packet := await socket.receive())["type"] != "websocket.disconnect":
                await self.receive(session, packet)
            logger.info("WebSocket closed: peer=%s code=%s reason=%s", socket.client, packet.get("code"), packet.get("reason"))
        except WebSocketDisconnect as error:
            logger.warning("WebSocket disconnected: peer=%s code=%s reason=%s", socket.client, error.code, error.reason)
        finally:
            self.sessions.discard(session)
            writer.cancel()
            with suppress(asyncio.CancelledError, WebSocketDisconnect, RuntimeError):
                await writer

    async def greet(self, session):
        """A new session starts from the current state; commands are never replayed."""
        await session.send(event("graph.snapshot", self.runtime.snapshot(), self.runtime.revision))
        if self.sequencer is not None:
            await session.send(event('show.snapshot', self.sequencer.snapshot(), self.runtime.revision))
        await session.send(event("history.update", {"canUndo": bool(self.router.history.entries)}, self.runtime.revision))
        await session.send(event("jev.update", self.router.generation.state, self.runtime.revision))
        if self.router.generation.preview is not None:
            await session.send(event("jev.preview", self.router.generation.preview, self.runtime.revision))

    async def receive(self, session, packet):
        request_id = None
        try:
            message = decode(packet.get("bytes"))
            request_id = message.get("requestId")
            if message['type'] == 'show.watch':
                if self.offline:
                    raise ValueError('Playback belongs to the online workspace')
                watch = ShowWatch.model_validate(message.get('payload', {}))
                if watch.enabled:
                    self.room_players.get(watch.roomId, watch.playerId)
                session.player_room = watch.roomId
                session.player_id = watch.playerId
                session.show_enabled = watch.enabled
                session.show_rooms = set(watch.roomIds)
                await session.send(event('ack', {'command': 'show.watch', 'result': {}}, self.runtime.revision, request_id))
                return
            if message["type"] not in WEBSOCKET_COMMANDS:
                raise ValueError(f"{message['type']} is served by the HTTP API")
            await self.router.dispatch(session, message)
        except (ValueError, TypeError, KeyError) as error:
            await session.send(event("error", {"message": str(error)}, self.runtime.revision, request_id))

    async def processing(self):
        next_frame = time.monotonic()
        next_library_check = next_frame
        library_signature = None
        while True:
            binding = self.runtime.room_binding
            owned = (binding is not None and any(self.runtime.uses_player(player.room_id, player.player_id) for player in self.room_players.all())
                     and manages_analysis(self.runtime, analysis_hop(self.runtime)))
            if owned:
                drain_signals()
            elif not self.offline:
                for error in self.runtime.tick():
                    await self.broadcast(event("error", {**error, "processing": True}, self.runtime.revision))
            players = self.room_players.all()
            for player in players:
                player.tick()
            if not any(player.offline_pipeline.busy for player in players):
                preparing = next((player for player in players if player.offline_pipeline.queued), None)
                if preparing is not None:
                    preparing.prepare_offline()
            for update in self.runtime.setting_updates():
                await self.broadcast(event("state.update", update, self.runtime.revision))
            now = time.monotonic()
            if now >= next_library_check:
                next_library_check = now + 1
                try:
                    signature = (self.templates.signature(), self.room_assets.signature(), self.player_assets.signature())
                except FileNotFoundError:
                    signature = library_signature
                if signature != library_signature:
                    library_signature = signature
                    await self.broadcast(event("templates.changed", {}, self.runtime.revision))
            if now >= next_frame:
                next_frame = now + 0.05
                for update in self.runtime.schema_updates():
                    await self.broadcast(event("state.update", update, self.runtime.revision))
                if self.dmx_output is not None:
                    self.dmx_output.update()
                await self.send_frames()
            await asyncio.sleep(0.005)

    async def send_frames(self):
        """One frame per session in flight at most: a slow client skips frames instead of queueing them."""
        players = [self.handlers.player_state(node) for node in self.handlers.players().values()]
        for session in tuple(self.sessions):
            if session.in_flight is not None or not (session.subscriptions or players or session.show_enabled):
                continue
            session.sequence += 1
            session.in_flight = session.sequence
            payload = {"sequence": session.sequence, "values": self.runtime.frame(session.subscriptions), "players": players}
            if session.show_enabled:
                payload['show'] = self.room_players.get(session.player_room, session.player_id).frame(session.show_rooms)
            await session.send(event("frame", payload, self.runtime.revision))



class Health(Model):
    status: str
    revision: int


def create_app(server):
    offline_server = None
    if server is not None:
        from backend.nodes.offline.graph_runtime import OfflineRuntime
        from backend.nodes.offline.runtime import catalog, initial_graph
        templates = server.runtime.catalog.offline_library
        runtime = OfflineRuntime(catalog(), preview=True, replay=True)
        runtime.load(initial_graph())
        offline_server = Server(runtime, templates=templates, offline=True)

    @asynccontextmanager
    async def lifespan(app):
        services = (server, offline_server)
        processing = [asyncio.create_task(service.processing()) for service in services]
        try:
            yield
        finally:
            for task in processing:
                task.cancel()
            await asyncio.gather(*processing, return_exceptions=True)
            for service in services:
                await service.router.generation.cancel()
                if service.dmx_output is not None:
                    await asyncio.to_thread(service.dmx_output.close)
                if service.owns_fixture_catalog:
                    await service.fixture_catalog.close()
                service.room_players.close()
                service.runtime.close()

    app = FastAPI(title="LED backend", version="1", lifespan=lifespan,
                  generate_unique_id_function=lambda route: f'offline_{route.name}'
                  if route.path.startswith('/offline/') else route.name)
    if server is not None:
        app.state.room_players = server.room_players
    app.add_middleware(CORSMiddleware, allow_origin_regex=LOCAL_ORIGIN, allow_methods=["*"], allow_headers=["*"],
                       expose_headers=["X-Revision", "X-Template-Id"])

    @app.get("/api/v1/health")
    async def health() -> Health:
        return Health(status="ok", revision=server.runtime.revision)

    def catalog_response(request, service):
        # The catalog only changes with the backend code: clients revalidate and usually get a bodiless 304.
        headers = {"ETag": service.catalog.etag, "Cache-Control": "no-cache"}
        if request.headers.get("if-none-match") == service.catalog.etag:
            return Response(status_code=304, headers=headers)
        return Response(service.catalog.body, media_type="application/json", headers=headers)

    @app.get("/api/v1/catalog", response_model=list[CatalogNode], response_model_exclude_none=True)
    async def catalog(request: Request):
        return catalog_response(request, server)

    @app.get("/offline/api/v1/catalog", response_model=list[CatalogNode], response_model_exclude_none=True)
    async def offline_catalog(request: Request):
        return catalog_response(request, offline_server)

    app.include_router(routes(server))
    app.include_router(routes(offline_server, offline=True), prefix='/offline')
    app.include_router(offline_routes(server, offline_server))
    app.include_router(sequencer_routes(server))
    app.include_router(playlist_routes(server))
    app.include_router(asset_routes(server))
    app.include_router(fixture_routes(server))
    app.include_router(rig_routes(server))

    @app.websocket("/ws")
    async def stream(socket: WebSocket):
        await server.connect(socket)

    @app.websocket("/offline/ws")
    async def offline_stream(socket: WebSocket):
        await offline_server.connect(socket)

    app.openapi = lambda: document(app)
    return app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    from .workspaces import Workspaces
    logging.basicConfig(level=logging.INFO)
    graph = {"nodes": [
        {"id": "buffer-1", "type": "Buffer", "position": [0, 0], "parameters": {"length": 2048}},
        {"id": "amplitudes-1", "type": "Amplitudes", "position": [0, 0], "parameters": {}},
    ], "connections": [{"id": "buffer-amplitudes", "source": {"nodeId": "buffer-1", "element": "data"},
                        "target": {"nodeId": "amplitudes-1", "element": "buffer"}}]}
    app = CORSMiddleware(Workspaces(create_app, Server, LOCAL_ORIGIN, graph),
                         allow_origin_regex=LOCAL_ORIGIN, allow_methods=["*"], allow_headers=["*"],
                         expose_headers=["X-Revision", "X-Template-Id"])
    uvicorn.run(app, host="127.0.0.1", port=args.port, **uvicorn_options)


if __name__ == "__main__":
    main()
