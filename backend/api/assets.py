"""Typed room/player documents and a shared, bounded file repository."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Generic, Literal, TypeVar
from uuid import uuid4
import os
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import Field
from .schemas import Model, TemplateEntry, TemplateMetadata
from .protocol import MAX_BYTES, encode, decode, from_json, to_json, event
from .patch import diff
from .room_binding import RoomBinding
from .sequencer.models import ShowRoom, ShowProject, ShowSnapshot


class PlayerMetadata(Model):
    name: str = Field(min_length=1)
    author: str | None = None


class PlayerFileMetadata(PlayerMetadata):
    roomId: str


class RoomMetadata(PlayerMetadata):
    genre: str | None = None


class SavedRoom(Model):
    version: Literal[1] = 1
    metadata: RoomMetadata
    room: ShowRoom


class SavedPlayer(Model):
    version: Literal[1] = 1
    metadata: PlayerFileMetadata
    project: ShowProject


T = TypeVar('T', bound=Model)


class AssetRepository(Generic[T]):
    def __init__(self, directory: Path, model: type[T], kind: str, suffix: str):
        self.directory, self.model, self.kind, self.suffix = directory, model, kind, suffix

    def paths(self):
        return {path.name: path for path in self.directory.glob(f'*{self.suffix}') if path.is_file()}

    def signature(self):
        result = []
        for name, path in sorted(self.paths().items()):
            stat = path.stat()
            result.append((name, stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size))
        return tuple(result)

    def read(self, asset_id: str) -> T:
        path = self.paths()[asset_id]
        if path.stat().st_size > MAX_BYTES:
            raise ValueError('Asset exceeds 64 MB')
        saved = decode(path.read_bytes())
        if saved['type'] != self.kind:
            raise ValueError('Wrong asset type')
        return self.model.model_validate(saved['payload'])

    def save(self, asset: T):
        asset_id = f'{uuid4().hex}{self.suffix}'
        self.write(asset_id, asset)
        return TemplateEntry(id=asset_id, metadata=TemplateMetadata.model_validate(asset.metadata.model_dump()))

    def write(self, asset_id: str, asset: T):
        data = encode({'type': self.kind, 'payload': asset.model_dump()})
        if len(data) > MAX_BYTES:
            raise ValueError('Asset exceeds 64 MB')
        self.directory.mkdir(parents=True, exist_ok=True)
        temporary = NamedTemporaryFile(dir=self.directory, delete=False)
        temporary_path = Path(temporary.name)
        try:
            with temporary:
                temporary.write(data)
            os.replace(temporary_path, self.directory / asset_id)
        finally:
            temporary_path.unlink(missing_ok=True)

    def entries(self):
        return [TemplateEntry(id=key, metadata=TemplateMetadata.model_validate(self.read(key).metadata.model_dump()))
                for key in sorted(self.paths())]


def routes(server):
    api = APIRouter(prefix='/api/v1/assets')

    @api.get('/room-definitions', response_model=list[ShowRoom])
    async def room_definitions():
        for asset_id in server.room_assets.paths():
            room = server.room_assets.read(asset_id).room
            if room.id not in server.room_players.rooms:
                server.room_players.register(room)
        return list(server.room_players.rooms.values())

    @api.put('/room-definitions/{roomId}', response_model=ShowRoom)
    async def put_room(roomId: str, body: ShowRoom):
        if body.id != roomId:
            raise HTTPException(422, 'Room identity does not match')
        async with server.router.edit_lock:
            runtime = server.runtime
            before, base, previous = runtime.snapshot(), runtime.revision, runtime.room_binding
            binding = RoomBinding.for_room(body)
            current = server.room_players.active(roomId)
            try:
                if previous is None and roomId == 'default' and body.fixtures:
                    runtime.load(runtime.graph, room_id=roomId, binding=binding)
                elif previous is not None and previous.id == roomId and previous != binding:
                    runtime.rebind_room(binding)
                if current is not None:
                    current.replace(current.project.model_copy(update={'rooms': [body]}), current.revision, record=False)
                elif server.room_players.projects is not None:
                    server.room_players.projects.save(ShowProject(roomId=roomId, rooms=[body]))
            except (ValueError, TypeError, KeyError) as error:
                if runtime.revision != base:
                    runtime.room_binding = previous
                    runtime.load(before['graph'])
                    runtime.revision = base
                raise HTTPException(422, str(error)) from None
            server.room_players.register(body)
            if runtime.revision != base:
                after = runtime.snapshot()
                message = ('graph.snapshot', after) if previous is None else ('graph.patch', diff(before, after, base))
                await server.broadcast(event(*message, runtime.revision))
                if previous is not None and previous.groups != binding.groups:
                    history = server.router.history
                    if history.discard_incompatible_groups(binding):
                        await server.broadcast(event('history.update', {'canUndo': bool(history.entries)}, runtime.revision))
            if current is not None:
                await server.broadcast(event('show.snapshot', current.snapshot(), runtime.revision))
            await server.broadcast(event('templates.changed', {}, runtime.revision))
        return body

    def read(repository, asset_id):
        try:
            return JSONResponse(to_json(repository.read(asset_id).model_dump()))
        except (KeyError, FileNotFoundError):
            raise HTTPException(404, 'Unknown asset') from None
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    async def save(repository, asset):
        try:
            entry = repository.save(asset)
        except (ValueError, TypeError) as error:
            raise HTTPException(422, str(error)) from None
        await server.broadcast(event('templates.changed', {}, server.runtime.revision))
        return entry

    @api.get('/rooms', response_model=list[TemplateEntry])
    async def rooms():
        return server.room_assets.entries()

    @api.get('/rooms/{assetId}', response_model=SavedRoom)
    async def room(assetId: str):
        return read(server.room_assets, assetId)

    @api.post('/rooms', response_model=TemplateEntry)
    async def save_room(body: SavedRoom):
        return await save(server.room_assets, body)

    @api.get('/players', response_model=list[TemplateEntry])
    async def players():
        return server.player_assets.entries()

    @api.get('/players/{assetId}', response_model=SavedPlayer)
    async def player(assetId: str):
        return read(server.player_assets, assetId)

    @api.post('/players/load', response_model=ShowSnapshot)
    async def load_player(body: SavedPlayer):
        try:
            snapshot = server.room_players.restore(body)
        except (ValueError, TypeError, KeyError) as error:
            raise HTTPException(422, str(error)) from None
        await server.broadcast(event('show.snapshot', snapshot, server.runtime.revision))
        await server.broadcast(event('templates.changed', {}, server.runtime.revision))
        return JSONResponse(to_json(snapshot))

    @api.post('/players', response_model=TemplateEntry)
    async def save_player(body: SavedPlayer):
        try:
            project = ShowProject.model_validate(from_json(body.project.model_dump()))
            if body.metadata.roomId != project.roomId:
                raise ValueError('Player metadata must reference the same room as its project')
            for room in project.rooms:
                if room.id not in server.room_players.rooms:
                    server.room_players.register(room)
            from .sequencer.offline_analysis import PreparedOfflinePipeline
            plan = PreparedOfflinePipeline.build(server.runtime.catalog.offline_library, project.offlineStages)
            project = server.room_players.get(project.roomId)._bound_project(project, offline_outputs=plan.ports)
            body = body.model_copy(update={'project': project})
        except (ValueError, TypeError, KeyError) as error:
            raise HTTPException(422, str(error)) from None
        return await save(server.player_assets, body)

    return api
