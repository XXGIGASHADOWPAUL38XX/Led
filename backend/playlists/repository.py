import httpx

from backend.api.auth import Identity, TLS
from .models import Playlist, PlaylistSummary


class PlaylistUnavailable(ValueError):
    pass


class PlaylistRepository:
    def __init__(self, url, key, identity: Identity):
        self.url = url
        self.owner = str(identity.user_id)
        self.headers = {'apikey': key, 'Authorization': f'Bearer {identity.token}'}

    def request(self, method, path, *, timeout=10, headers=None, **kwargs):
        try:
            response = httpx.request(method, f'{self.url}/{path}', headers={**self.headers, **(headers or {})},
                                     timeout=timeout, verify=TLS, **kwargs)
        except httpx.RequestError:
            raise PlaylistUnavailable('Supabase is unavailable. Try again when connected.') from None
        if response.status_code == 400 and response.headers.get('content-type', '').startswith('application/json'):
            error = response.json()
            if error.get('code') == 'P0001':
                raise ValueError(error['message'])
        if response.is_error:
            raise PlaylistUnavailable(f'Supabase returned HTTP {response.status_code}. Check configuration and migrations.')
        return response

    def list(self):
        rows = self.request('GET', 'rest/v1/playlists', params={
            'select': 'id,name,revision', 'owner_id': f'eq.{self.owner}', 'order': 'name,id',
        }).json()
        return [PlaylistSummary.model_validate(row) for row in rows]

    def read(self, playlist_id):
        rows = self.request('GET', 'rest/v1/playlists', params={
            'select': 'id,name,revision,items:playlist_items(id,position,track:tracks(*))',
            'owner_id': f'eq.{self.owner}', 'id': f'eq.{playlist_id}', 'items.order': 'position.asc',
        }).json()
        if not rows:
            raise ValueError('Playlist unavailable')
        return Playlist.model_validate(rows[0])

    def edit(self, playlist_id, action, *, revision=None, name=None, items=(), order=()):
        self.request('POST', 'rest/v1/rpc/edit_led_playlist', json={
            'p_playlist': str(playlist_id), 'p_action': action,
            'p_revision': revision, 'p_name': name, 'p_items': list(items), 'p_order': list(order),
        })
        return self.read(playlist_id)

    def remove(self, playlist_id, revision):
        removed = self.request('DELETE', 'rest/v1/playlists', headers={'Prefer': 'return=representation'}, params={
            'id': f'eq.{playlist_id}', 'owner_id': f'eq.{self.owner}', 'revision': f'eq.{revision}', 'select': 'id',
        }).json()
        if not removed:
            raise ValueError('This playlist changed or was already removed. Reload the playlist list and retry.')

    def upload_audio(self, key, file):
        with file.open('rb') as stream:
            self.request('POST', f'storage/v1/object/playlist-audio/{key}', content=stream,
                         timeout=90, headers={'content-type': 'audio/flac'})

    def delete_audio(self, key):
        self.request('DELETE', f'storage/v1/object/playlist-audio/{key}')

    def download_audio(self, key, file, on_progress=None):
        if not key.startswith(f'{self.owner}/'):
            raise ValueError('Audio file belongs to a different playlist owner.')
        with httpx.stream('GET', f'{self.url}/storage/v1/object/authenticated/playlist-audio/{key}',
                          headers=self.headers, timeout=60, verify=TLS) as response:
            if response.is_error:
                raise ValueError(f'Could not download playlist audio (HTTP {response.status_code}).')
            size = int(response.headers.get('content-length', 0))
            with file.open('wb') as stream:
                for chunk in response.iter_bytes():
                    stream.write(chunk)
                    if on_progress and size:
                        on_progress(min(99, 100 * stream.tell() // size))
