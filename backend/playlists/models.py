from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field

Name = Annotated[str, Field(min_length=1, max_length=120, pattern=r'\S')]


class PlaylistSummary(BaseModel):
    id: UUID
    name: str
    revision: int


class TrackRecord(BaseModel):
    soundcloud_id: str | None = None
    url: str
    title: str
    artist: str = ''
    duration_ms: int = Field(gt=0)
    genres: list[str] = Field(default_factory=list)
    audio_object_key: str | None = None


class PlaylistItem(BaseModel):
    id: str
    position: int
    track: TrackRecord


class Playlist(PlaylistSummary):
    items: list[PlaylistItem]


class PlaylistSelection(BaseModel):
    action: Literal['create', 'load', 'rename']
    baseRevision: int
    playlistId: UUID | None = None
    name: Name | None = None


class PlaylistOrder(BaseModel):
    baseRevision: int
    itemIds: list[str]


class SoundCloudLink(BaseModel):
    url: Annotated[str, Field(min_length=1, max_length=2048)]
    kind: Literal['track', 'playlist']


class SoundCloudTrackPreview(TrackRecord):
    soundcloud_id: str = Field(min_length=1)
    artwork_url: str | None = None


class SoundCloudPreview(BaseModel):
    id: UUID
    name: str
    tracks: list[SoundCloudTrackPreview]


class SoundCloudImport(BaseModel):
    baseRevision: int
    previewId: UUID
    trackIds: list[str] = Field(min_length=1, max_length=100)


class PlaylistRemoval(BaseModel):
    baseRevision: int
    playlistRevision: int
