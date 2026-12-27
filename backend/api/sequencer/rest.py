from fastapi import APIRouter, HTTPException, Depends
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from backend.playlists.service import playlist_project
from ..schemas import NodeAsset, TemplateMetadata
from ..protocol import from_json, to_json, event
from .models import (PlayerContextChoice, ShowSnapshot, ShowProjectEdit, ShowTemplateImport, ShowPlaylistImport,
                     ShowControl, ShowUndo, ShowFrame, ShowProject, ShowPlayerEdit, ShowTemplate, PreparedTemplate)
from .track_timing import TrackTiming


def routes(server):
    api = APIRouter(prefix='/api/v1/sequencer')

    async def player(roomId: str = "default", playerId: str | None = None):
        try:
            return server.room_players.get(roomId, playerId)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    async def execute(operation):
        before = server.runtime.revision
        try:
            result = operation()
        except (ValueError, KeyError, TypeError, RuntimeError) as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
        if server.runtime.revision != before:
            server.router.history.entries.clear()
            await server.broadcast(event('graph.snapshot', server.runtime.snapshot(), server.runtime.revision))
            await server.broadcast(event('history.update', {'canUndo': False}, server.runtime.revision))
        await server.broadcast(event('show.snapshot', result, server.runtime.revision))
        return JSONResponse(to_json(result))

    @api.get('/player-instances', response_model=list[PlayerContextChoice])
    async def player_instances():
        return server.room_players.choices()

    @api.get('', response_model=ShowSnapshot)
    async def get_show(current=Depends(player)):
        project = current.project
        source = next((source for source in project.sources if source.id == project.playerInstanceId), None)
        repository = current.music.playlist_repository() if current.music.playlist_repository else None
        if source and source.playlistId and project.tracks and repository is not None:
            refreshed = project
            if any(not track.audio_source for track in project.tracks):
                revision = current.revision
                try:
                    playlist = await run_in_threadpool(repository.read, source.playlistId)
                except ValueError as error:
                    current.error = str(error)
                else:
                    if revision != current.revision:
                        return JSONResponse(to_json(current.snapshot()))
                    refreshed = playlist_project(project, source, playlist)
            job = current.offline_pipeline.job
            queue = any(track.audio_source and (job is None or track.id not in job.tracks)
                        for track in refreshed.tracks)
            if refreshed != project or queue:
                def restore_analysis():
                    if refreshed != project:
                        current.replace(refreshed, current.revision, record=False)
                    return current.start_playlist_analysis(append=True) if queue else current.snapshot()
                return await execute(restore_analysis)
        return JSONResponse(to_json(current.snapshot()))

    @api.get('/tracks/{trackId}/timing', response_model=TrackTiming | None)
    async def get_track_timing(trackId: str, current=Depends(player)):
        track = next((track for track in current.project.tracks if track.id == trackId), None)
        if track is None:
            raise HTTPException(404, 'Unknown track')
        return current.offline_pipeline.timing(track)

    @api.put('', response_model=ShowSnapshot)
    async def replace_show(body: ShowProjectEdit, current=Depends(player)):
        return await execute(lambda: current.replace(
            ShowProject.model_validate(from_json(body.project.model_dump())), body.baseRevision, reset=body.resetTransport))

    @api.get('/templates/versions/{templateId}', response_model=NodeAsset)
    async def template_version(templateId: str, current=Depends(player)):
        asset = next((asset for asset in current.project.templates if asset.id == templateId), None)
        if asset is None:
            raise HTTPException(404, 'This template version is no longer part of the player')
        return JSONResponse(to_json(NodeAsset(graph=asset.graph, metadata=asset.metadata or TemplateMetadata(name=asset.name, roomId=asset.roomId)).model_dump()))

    @api.get('/templates/{templateId}', response_model=PreparedTemplate)
    async def prepare_template(templateId: str, roomId: str, current=Depends(player)):
        try:
            asset = current.prepare_template(ShowTemplateImport(
                baseRevision=current.revision, templateId=templateId, roomId=roomId))
        except (ValueError, KeyError, TypeError) as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
        metadata = server.templates.entries()
        source_room = next(entry.metadata.roomId for entry in metadata if entry.id == templateId)
        return JSONResponse(to_json({"template": asset.model_dump(), "sourceRoomId": source_room}))

    @api.post('/templates', response_model=ShowSnapshot)
    async def add_show_template(body: ShowTemplateImport, current=Depends(player)):
        return await execute(lambda: current.import_template(
            ShowTemplateImport.model_validate(from_json(body.model_dump()))))

    @api.put('/player', response_model=ShowSnapshot)
    async def configure_player(body: ShowPlayerEdit, current=Depends(player)):
        return await execute(lambda: current.configure_player(body.source, body.baseRevision))

    @api.post('/playlist', response_model=ShowSnapshot)
    async def import_playlist(body: ShowPlaylistImport, current=Depends(player)):
        return await execute(lambda: current.import_playlist(body.playerNodeId, body.baseRevision))

    @api.post('/playlist/analysis', response_model=ShowSnapshot)
    async def prepare_playlist(current=Depends(player)):
        return await execute(current.start_playlist_analysis)

    @api.post('/transport', response_model=ShowSnapshot)
    async def control_show(body: ShowControl, current=Depends(player)):
        return await execute(lambda: current.control(body))

    @api.post('/undo', response_model=ShowSnapshot)
    async def undo_show(body: ShowUndo, current=Depends(player)):
        return await execute(lambda: current.undo(body.baseRevision))

    @api.get('/frames', response_model=ShowFrame)
    async def get_frames(current=Depends(player)):
        return JSONResponse(to_json(current.frame({room.id for room in current.project.rooms})))

    return api
