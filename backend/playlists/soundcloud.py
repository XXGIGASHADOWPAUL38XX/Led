"""Resolve SoundCloud track and playlist metadata for Led imports."""
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx
from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadError

from backend.api.auth import TLS
from .models import SoundCloudTrackPreview, TrackRecord


def soundcloud_url(value):
    parsed = urlsplit(value.strip())
    if (parsed.scheme != 'https' or parsed.netloc.lower() not in {
        'soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com', 'snd.sc',
    } or not parsed.path.strip('/')):
        raise ValueError('Paste an HTTPS SoundCloud link.')
    query = '&'.join(part for part in parsed.query.split('&') if part.startswith('secret_token='))
    return urlunsplit(('https', parsed.netloc.lower(), parsed.path.rstrip('/'), query, ''))


def resolve_link(url, kind):
    canonical = soundcloud_url(url)
    try:
        if urlsplit(canonical).netloc in ('on.soundcloud.com', 'snd.sc'):
            with httpx.Client(verify=TLS, timeout=8) as client:
                for _ in range(3):
                    if urlsplit(canonical).netloc not in ('on.soundcloud.com', 'snd.sc'):
                        break
                    response = client.get(canonical)
                    location = response.headers.get('location')
                    if not response.is_redirect or not location:
                        raise ValueError('Could not resolve this SoundCloud share link.')
                    canonical = soundcloud_url(urljoin(canonical, location))
        canonical = canonical.replace('://m.soundcloud.com/', '://soundcloud.com/', 1)
        is_playlist = 'sets' in urlsplit(canonical).path.split('/')
        if is_playlist != (kind == 'playlist'):
            raise ValueError(f'Paste a SoundCloud {kind} link.')
        opts = {'quiet': True, 'skip_download': True, 'ignore_no_formats_error': True, 'socket_timeout': 8,
                'retries': 0, 'playlistend': 100, 'ignoreerrors': is_playlist,
                'allowed_extractors': ['soundcloud', 'soundcloud:set']}
        with YoutubeDL(opts) as downloader:
            data = downloader.extract_info(canonical, download=False)
    except (DownloadError, httpx.RequestError):
        raise ValueError(f'Could not read this SoundCloud {kind}.') from None
    if not data:
        raise ValueError(f'This SoundCloud {kind} is unavailable.')
    rows = (data.get('entries') or []) if is_playlist else [data]
    tracks = {}
    for row in rows:
        if not row or not row.get('id') or not row.get('duration'):
            continue
        try:
            url = soundcloud_url(row.get('webpage_url') or row.get('original_url') or canonical)
            if 'sets' in urlsplit(url).path.split('/'):
                continue
            if not is_playlist and urlsplit(canonical).query and not urlsplit(url).query:
                url += '?' + urlsplit(canonical).query
            key = str(row['id'])
            artwork = next((item['url'] for item in row.get('thumbnails') or []
                            if item.get('id') == 'large' and item.get('url')),
                           row.get('thumbnail') or row.get('artwork_url'))
            parsed_artwork = urlsplit(artwork or '')
            host = parsed_artwork.hostname or ''
            if parsed_artwork.scheme != 'https' or not (host == 'sndcdn.com' or host.endswith('.sndcdn.com')):
                artwork = None
            genres = row.get('genres') or [row.get('genre')]
            tracks.setdefault(key, SoundCloudTrackPreview(
                soundcloud_id=key, url=url, title=row.get('title') or 'Untitled',
                artist=row.get('uploader') or '', duration_ms=round(row['duration'] * 1000),
                genres=list(dict.fromkeys(genre.strip() for genre in genres if genre and genre.strip())),
                artwork_url=artwork,
            ))
        except ValueError:
            continue
    if not tracks:
        raise ValueError(f'No available tracks were found in this SoundCloud {kind}.')
    return data.get('title') or 'SoundCloud import', list(tracks.values())
