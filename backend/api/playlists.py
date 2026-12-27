"""Authenticated playlist operations for the current player."""
from collections import OrderedDict
from tempfile import TemporaryFile
from time import monotonic
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from backend.playlists.repository import PlaylistRepository
from backend.playlists.audio_storage import MAX_AUDIO_BYTES
from backend.playlists.models import (PlaylistOrder, PlaylistRemoval, PlaylistSelection, PlaylistSummary,
                                      SoundCloudImport, SoundCloudLink, SoundCloudPreview)
from backend.playlists.service import add_track, playlist_project, playlist_source, select_playlist
from backend.playlists.soundcloud import resolve_link
from .protocol import event, to_json
from .sequencer.models import ShowSnapshot


def routes(server):
    api = APIRouter(prefix='/api/v1/playlists')
    previews = OrderedDict()

    def repository(request):
        identity = getattr(request.state, 'identity', None)
        stored = server.room_players.playlist_repository
        if identity is None or stored is None or stored.owner != str(identity.user_id):
            raise HTTPException(401, 'Sign in to Led.')
        return PlaylistRepository(stored.url, stored.headers['apikey'], identity)

    def player(room_id, revision, player_id=None):
        try:
            current = server.room_players.get(room_id, player_id)
            current.check_revision(revision)
        except ValueError as error:
            raise HTTPException(409, str(error)) from None
        return current

    async def cloud(operation, *args, **kwargs):
        try:
            return await run_in_threadpool(operation, *args, **kwargs)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    async def apply(current, source, playlist, revision, *, analyze=False, removed=None):
        before = server.runtime.revision
        project = playlist_project(current.project, source, playlist, removed=removed)
        switched = current.project.sources != project.sources
        try:
            result = current.replace(project, revision, record=False, reset=switched)
        except (ValueError, KeyError) as error:
            raise HTTPException(409, str(error)) from None
        current.history.clear()
        if analyze and any(track.audio_source for track in project.tracks):
            result = current.start_playlist_analysis(append=not switched)
        if before != server.runtime.revision:
            await server.broadcast(event('graph.snapshot', server.runtime.snapshot(), server.runtime.revision))
        await server.broadcast(event('show.snapshot', result, server.runtime.revision))
        return JSONResponse(to_json(result))

    @api.get('', response_model=list[PlaylistSummary])
    async def list_playlists(request: Request):
        return await cloud(repository(request).list)

    @api.post('/select', response_model=ShowSnapshot)
    async def select(body: PlaylistSelection, request: Request, roomId: str = 'default', playerId: str | None = None):
        repo = repository(request)
        current = player(roomId, body.baseRevision, playerId)
        source = playlist_source(current.project)
        playlist = await cloud(select_playlist, repo, body, current.project, source)
        return await apply(current, source, playlist, body.baseRevision, analyze=body.action == 'load')

    @api.post('/soundcloud/preview', response_model=SoundCloudPreview)
    async def preview_soundcloud(body: SoundCloudLink, request: Request):
        repo = repository(request)
        name, tracks = await cloud(resolve_link, body.url, body.kind)
        preview = SoundCloudPreview(id=uuid4(), name=name, tracks=tracks)
        previews[preview.id] = (repo.owner, monotonic() + 300, preview)
        if len(previews) > 16:
            previews.popitem(last=False)
        return preview

    @api.post('/soundcloud/import', response_model=ShowSnapshot)
    async def import_soundcloud(body: SoundCloudImport, request: Request, roomId: str = 'default', playerId: str | None = None):
        repo = repository(request)
        current = player(roomId, body.baseRevision, playerId)
        source = playlist_source(current.project)
        cached = previews.get(body.previewId)
        if cached is None or cached[0] != repo.owner or cached[1] < monotonic():
            raise HTTPException(422, 'Preview the SoundCloud link again before adding tracks.')
        if not source.playlistId:
            raise HTTPException(422, 'Select or create a playlist first.')
        wanted = set(body.trackIds)
        items = [dict(track.model_dump(exclude={'artwork_url'}), item_id=str(uuid4())) for track in cached[2].tracks
                 if track.soundcloud_id in wanted]
        if len(items) != len(wanted):
            raise HTTPException(422, 'Select tracks from the SoundCloud preview.')
        playlist = await cloud(repo.edit, source.playlistId, 'add',
                               revision=current.project.playlistRevision, items=items)
        previews.pop(body.previewId, None)
        return await apply(current, source, playlist, body.baseRevision, analyze=True)

    @api.post('/remove', response_model=ShowSnapshot)
    async def remove(body: PlaylistRemoval, request: Request, roomId: str = 'default', playerId: str | None = None):
        repo = repository(request)
        current = player(roomId, body.baseRevision, playerId)
        source = playlist_source(current.project)
        if not source.playlistId:
            raise HTTPException(422, 'Select a playlist first.')
        await cloud(repo.remove, UUID(source.playlistId), body.playlistRevision)
        return await apply(current, source, None, body.baseRevision, removed=source.playlistId)

    @api.put('/tracks', response_model=ShowSnapshot, openapi_extra={
        'requestBody': {'content': {'application/octet-stream': {'schema': {'type': 'string', 'format': 'binary'}}}},
    })
    async def add(request: Request, baseRevision: int, roomId: str = 'default', filename: str = '', playerId: str | None = None):
        repo = repository(request)
        current = player(roomId, baseRevision, playerId)
        source = playlist_source(current.project)
        if not source.playlistId:
            raise HTTPException(422, 'Select or create a playlist first.')
        with TemporaryFile() as audio:
            size = 0
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_AUDIO_BYTES:
                    raise HTTPException(413, 'Audio exceeds the 50 MB storage limit.')
                audio.write(chunk)
            audio.seek(0)
            if not size:
                raise HTTPException(422, 'Choose an audio file to upload.')
            playlist = await cloud(add_track, repo, source, current.project.playlistRevision, filename, audio)
        return await apply(current, source, playlist, baseRevision, analyze=True)

    @api.put('/order', response_model=ShowSnapshot)
    async def order(body: PlaylistOrder, request: Request, roomId: str = 'default', playerId: str | None = None):
        repo = repository(request)
        current = player(roomId, body.baseRevision, playerId)
        source = playlist_source(current.project)
        if not source.playlistId:
            raise HTTPException(422, 'Select or create a playlist first.')
        playlist = await cloud(repo.edit, UUID(source.playlistId), 'order',
                               revision=current.project.playlistRevision, order=body.itemIds)
        return await apply(current, source, playlist, body.baseRevision)

    return api
