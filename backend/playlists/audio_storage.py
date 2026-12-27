"""Decode uploaded audio and keep an owner-scoped cache for offline analysis."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
import soundfile as sf
from backend.nodes.online.playlist_player.soundcloud.player import SCPlaylistPlayer
from .soundcloud import soundcloud_url


MAX_AUDIO_BYTES = 50_000_000


class PlaylistAudio:
    root = Path.home() / '.cache' / 'led' / 'playlist-audio'

    @classmethod
    def path(cls, owner, key):
        if not key.startswith(f'{owner}/'):
            raise ValueError('Audio file belongs to a different playlist owner.')
        return cls.root / str(owner) / f'{sha256(key.encode()).hexdigest()}.flac'

    @classmethod
    def ensure(cls, repository, key, url, *, on_progress=None):
        path = cls.path(repository.owner, key or f'{repository.owner}/soundcloud/{url}')
        if path.is_file():
            return path
        path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=path.parent, delete=False) as file:
            temporary = Path(file.name)
        try:
            if key:
                repository.download_audio(key, temporary, on_progress)
            else:
                entry = {'url': soundcloud_url(url)}
                opts = {'quiet': True, 'format': 'bestaudio', 'socket_timeout': 15, 'retries': 1,
                        'noplaylist': True, 'allowed_extractors': ['soundcloud']}
                audio, rate = SCPlaylistPlayer._download_track(entry, opts, use_cache=False, on_progress=on_progress)
                sf.write(temporary, audio, rate, format='FLAC', subtype='PCM_24')
            sf.info(temporary)
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
        return path

    @staticmethod
    def encode(source, target):
        try:
            with sf.SoundFile(source) as audio:
                if not audio.frames or audio.channels not in (1, 2):
                    raise ValueError('Choose a nonempty mono or stereo audio file.')
                duration = max(1, round(1000 * audio.frames / audio.samplerate))
                with sf.SoundFile(target, mode='w', samplerate=audio.samplerate, channels=audio.channels,
                                  format='FLAC', subtype='PCM_24') as output:
                    for block in audio.blocks(blocksize=65536, dtype='float32'):
                        output.write(block)
                        if target.stat().st_size > MAX_AUDIO_BYTES:
                            raise ValueError('Encoded audio exceeds the 50 MB storage limit.')
        except sf.LibsndfileError as error:
            raise ValueError('Choose an audio file Led can decode, such as WAV, FLAC, MP3 or Ogg.') from error
        if target.stat().st_size > MAX_AUDIO_BYTES:
            raise ValueError('Encoded audio exceeds the 50 MB storage limit.')
        return duration

    @staticmethod
    def read(path):
        audio, rate = sf.read(path, dtype='float32', always_2d=True)
        return (np.repeat(audio, 2, axis=1) if audio.shape[1] == 1 else audio), rate
