from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from backend.api.sequencer.models import PlaylistArrangement, ShowSource, ShowTrack
from .audio_storage import PlaylistAudio
from .models import TrackRecord
from .repository import PlaylistUnavailable


def select_playlist(repo, body, project, source):
    if body.action == 'load' and body.playlistId:
        return repo.read(body.playlistId)
    if body.action in ('create', 'rename') and not body.name:
        raise ValueError('Enter a playlist name.')
    if body.action == 'create':
        return repo.edit(uuid4(), 'create', name=body.name.strip())
    if body.action == 'rename' and source.playlistId:
        return repo.edit(source.playlistId, 'rename', revision=project.playlistRevision, name=body.name.strip())
    raise ValueError('Choose a playlist.')


def add_track(repo, source, revision, filename, audio):
    item_id = uuid4()
    with TemporaryDirectory() as directory:
        path = Path(directory) / 'track.flac'
        duration = PlaylistAudio.encode(audio, path)
        key = f'{repo.owner}/{item_id}.flac'
        track = TrackRecord(url=f'led-audio:{item_id}', title=Path(filename).stem or 'Untitled',
                            duration_ms=duration, audio_object_key=key)
        repo.upload_audio(key, path)
        try:
            return repo.edit(source.playlistId, 'add', revision=revision,
                             items=[dict(track.model_dump(), item_id=str(item_id))])
        except PlaylistUnavailable:
            raise
        except ValueError:
            with suppress(ValueError):
                repo.delete_audio(key)
            raise



def playlist_source(project):
    return next((source for source in project.sources if source.id == project.playerInstanceId),
                ShowSource(id=str(uuid4()), browser='', profile=''))


def playlist_project(project, source, playlist, *, removed=None):
    previous_id = source.playlistId
    next_id = str(playlist.id) if playlist is not None else None
    arrangements = project.playlistArrangements.copy()
    if previous_id and previous_id != next_id:
        arrangements[previous_id] = PlaylistArrangement(
            clips=project.clips, sectionStarts={
                track.id: track.sectionStartsMs for track in project.tracks if track.sectionStartsMs
            })
    if removed:
        arrangements.pop(removed, None)
    if playlist is None:
        return project.model_copy(update={'sources': [], 'playerInstanceId': None, 'tracks': [], 'clips': [],
                                          'playlistRevision': None, 'playlistName': None,
                                          'playlistArrangements': arrangements})
    if previous_id == next_id:
        arrangement = PlaylistArrangement(clips=project.clips, sectionStarts={
            track.id: track.sectionStartsMs for track in project.tracks if track.sectionStartsMs
        })
    else:
        arrangement = arrangements.pop(next_id, PlaylistArrangement())
    tracks = []
    for item in playlist.items:
        track = item.track
        starts = arrangement.sectionStarts.get(item.id)
        starts = [start for start in starts if 0 < start < track.duration_ms] if starts else None
        tracks.append(ShowTrack(id=item.id, playerNodeId=source.id, trackId=item.id,
                                title=track.title, artist=track.artist, durationMs=track.duration_ms,
                                sectionStartsMs=starts, genres=track.genres, audioObjectKey=track.audio_object_key,
                                soundcloudUrl=track.url if track.soundcloud_id else None))
    durations = {track.id: track.durationMs for track in tracks}
    source = source.model_copy(update={'playlistUrl': '', 'playlistId': next_id})
    return project.model_copy(update={
        'sources': [source], 'playerInstanceId': source.id, 'playlistArrangements': arrangements,
        'playlistRevision': playlist.revision, 'playlistName': playlist.name, 'tracks': tracks,
        'clips': [clip for clip in arrangement.clips if clip.endMs <= durations.get(clip.occurrenceId, 0)],
    })
