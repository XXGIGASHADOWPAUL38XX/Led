"""Room-facing fixture import, patch persistence and local DMX controls."""
from base64 import b64decode
from binascii import Error as BinaryError
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
import httpx
from pydantic import Field
from starlette.concurrency import run_in_threadpool

from backend.dmx.patch import CompiledPatch, HardwarePatch
from backend.dmx.service import DmxOutput, devices
from backend.fixtures.catalog import CatalogEntry
from backend.fixtures.gdtf import MAX_ARCHIVE_BYTES, import_gdtf
from backend.fixtures.profile import FixtureProfile

from .rig import rig_error
from .schemas import Model


class ImportFixture(Model):
    archive: str = Field(max_length=(MAX_ARCHIVE_BYTES + 2) // 3 * 4)


class ArmFixtureOutput(Model):
    device: str
    playerId: str | None = None


class FixtureOutputStatus(Model):
    armed: bool = False
    error: str = ''


def routes(server):
    api = APIRouter(prefix='/api/v1/fixtures')

    def load(room_id):
        room(room_id)
        return server.rigs.room(room_id).hardwarePatch

    def room(room_id):
        if room_id not in server.room_players.rooms:
            raise HTTPException(404, 'Unknown room')
        return server.room_players.rooms[room_id]

    def status(room_id):
        output = server.dmx_output
        if output is None or output.room.id != room_id:
            return FixtureOutputStatus()
        return FixtureOutputStatus(armed=not output.done.is_set(), error=output.error)

    def local(request):
        if request.client is None or request.client.host not in ('127.0.0.1', '::1'):
            raise HTTPException(403, 'USB DMX is only available from the local Led backend')

    @api.get('/catalog', response_model=list[CatalogEntry])
    async def fixture_catalog():
        try:
            return await server.fixture_catalog.snapshot()
        except (httpx.HTTPError, ValueError, KeyError) as error:
            raise HTTPException(422, str(error)) from None

    @api.get('/gdtf-share', response_model=list[CatalogEntry])
    async def search_fixtures(
        query: Annotated[str, Query(max_length=128)] = '',
        offset: Annotated[int, Query(ge=0)] = 0,
        limit: Annotated[int, Query(ge=1, le=50)] = 50,
    ):
        try:
            return await server.fixture_catalog.search(query, offset=offset, limit=limit)
        except (httpx.HTTPError, ValueError, KeyError) as error:
            raise HTTPException(422, str(error)) from None

    @api.get('/gdtf-share/{revision}', response_model=FixtureProfile)
    async def import_shared_fixture(revision: int):
        try:
            data = await server.fixture_catalog.download(revision)
            return await run_in_threadpool(import_gdtf, data, revision)
        except (httpx.HTTPError, ValueError) as error:
            raise HTTPException(422, str(error)) from None

    @api.post('/import', response_model=FixtureProfile)
    async def import_fixture(body: ImportFixture):
        try:
            return await run_in_threadpool(import_gdtf, b64decode(body.archive, validate=True))
        except (BinaryError, ValueError) as error:
            raise HTTPException(422, str(error)) from None

    @api.get('/rooms/{roomId}/patch', response_model=HardwarePatch)
    async def read_hardware_patch(roomId: str):
        room(roomId)
        return load(roomId)

    @api.put('/rooms/{roomId}/patch', response_model=HardwarePatch)
    async def save_hardware_patch(roomId: str, body: HardwarePatch):
        async with server.router.edit_lock:
            try:
                previous = server.rigs.room(roomId)
                await server.rigs.commit(previous.model_copy(update={'hardwarePatch': body}), previous)
            except (ValueError, KeyError, TypeError, OSError) as error:
                raise rig_error(error) from None
        return body

    @api.get('/devices', response_model=list[str])
    async def output_devices(request: Request):
        local(request)
        return await run_in_threadpool(devices)

    @api.get('/rooms/{roomId}/output', response_model=FixtureOutputStatus)
    async def get_fixture_output(roomId: str):
        return status(roomId)

    @api.post('/rooms/{roomId}/output', response_model=FixtureOutputStatus)
    async def arm_fixture_output(request: Request, roomId: str, body: ArmFixtureOutput):
        local(request)
        async with server.router.edit_lock:
            if server.dmx_output is not None and not server.dmx_output.done.is_set():
                raise HTTPException(409, 'Disarm the active Player before arming another.')
            try:
                player = server.room_players.get(roomId, body.playerId)
                definition = room(roomId)
                patch = CompiledPatch(definition, load(roomId))
                output = await run_in_threadpool(DmxOutput, player, definition, patch, body.device)
                output.start()
                server.dmx_output = output
            except (ValueError, OSError) as error:
                raise HTTPException(422, str(error)) from None
        return status(roomId)

    @api.delete('/rooms/{roomId}/output', response_model=FixtureOutputStatus)
    async def disarm_fixture_output(request: Request, roomId: str):
        local(request)
        async with server.router.edit_lock:
            if server.dmx_output is not None and server.dmx_output.room.id == roomId:
                await run_in_threadpool(server.dmx_output.close)
                server.dmx_output = None
        return status(roomId)

    return api
