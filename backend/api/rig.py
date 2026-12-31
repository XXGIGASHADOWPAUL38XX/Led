"""Room rig editing API."""
from fastapi import APIRouter, HTTPException
from pydantic import ValidationError

from backend.dmx.encoder import Encoder
from backend.rig.models import FixtureDmxChannels, RigEdit, RigPreview, RigRevision, RigSnapshot
from backend.rig.patch_sheet import PatchSheet, export_patch, import_patch
from backend.rig.service import RigConflict

def rig_error(error):
    if isinstance(error, RigConflict):
        return HTTPException(409, str(error))
    if isinstance(error, KeyError):
        return HTTPException(404, 'Unknown room or fixture')
    if isinstance(error, ValidationError):
        return HTTPException(422, error.errors()[0]['msg'])
    return HTTPException(422, str(error))


def routes(server):
    api = APIRouter(prefix='/api/v1/rooms/{roomId}/rig')

    @api.get('', response_model=RigSnapshot)
    async def get_rig(roomId: str):
        try:
            return server.rigs.snapshot(roomId)
        except (KeyError, ValueError, OSError) as error:
            raise rig_error(error) from None

    @api.post('/preview', response_model=RigPreview)
    async def preview_rig(roomId: str, body: RigEdit):
        async with server.router.edit_lock:
            try:
                return RigPreview(**body.model_dump(), room=server.rigs.preview(roomId, body))
            except (KeyError, ValueError, TypeError, OSError) as error:
                raise rig_error(error) from None

    @api.post('/edits', response_model=RigSnapshot)
    async def edit_rig(roomId: str, body: RigEdit):
        async with server.router.edit_lock:
            try:
                return await server.rigs.apply(roomId, body)
            except (KeyError, ValueError, TypeError, OSError) as error:
                raise rig_error(error) from None

    @api.post('/undo', response_model=RigSnapshot)
    async def undo_rig(roomId: str, body: RigRevision):
        async with server.router.edit_lock:
            try:
                return await server.rigs.undo(roomId, body.revision)
            except (KeyError, ValueError, TypeError, OSError) as error:
                raise rig_error(error) from None

    @api.get('/patch-sheet', response_model=PatchSheet)
    async def get_patch_sheet(roomId: str):
        try:
            return export_patch(server.rigs.room(roomId))
        except (KeyError, ValueError, OSError) as error:
            raise rig_error(error) from None

    @api.get('/fixtures/{fixtureId}/channels', response_model=FixtureDmxChannels)
    async def get_fixture_channels(roomId: str, fixtureId: str):
        try:
            room = server.rigs.room(roomId)
            entry = next((entry for entry in room.hardwarePatch.entries if entry.fixtureId == fixtureId), None)
            fixture = next((fixture for fixture in room.fixtures if fixture.id == fixtureId), None)
            if entry is None or fixture is None or fixture.kind != 'gdtf':
                raise KeyError(fixtureId)
            encoder = Encoder(fixture.mode)
            return FixtureDmxChannels(universe=entry.universe, address=entry.address,
                                      defaults=list(encoder.default), idle=list(encoder.idle))
        except (KeyError, ValueError, OSError) as error:
            raise rig_error(error) from None

    @api.post('/patch-sheet', response_model=RigPreview)
    async def preview_patch_sheet(roomId: str, body: PatchSheet):
        async with server.router.edit_lock:
            try:
                room = server.rigs.snapshot(roomId)
                edit = RigEdit(revision=room.revision, operations=[import_patch(room.room, body)])
                return RigPreview(**edit.model_dump(), room=server.rigs.preview(roomId, edit))
            except (KeyError, ValueError, TypeError, OSError) as error:
                raise rig_error(error) from None

    return api
