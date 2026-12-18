"""The shared Demucs model and context-aware PCM chunk inference."""
from functools import cache
from threading import Lock

import numpy as np


RATE = 44100
STEMS = ('drums', 'bass', 'other', 'vocals')
CHUNK = 4 * RATE
CONTEXT = RATE
_model_lock = Lock()


@cache
def model():
    from torchaudio.pipelines import HDEMUCS_HIGH_MUSDB_PLUS

    separator = HDEMUCS_HIGH_MUSDB_PLUS.get_model()
    if tuple(separator.sources) != STEMS or HDEMUCS_HIGH_MUSDB_PLUS.sample_rate != RATE:
        raise ValueError('Unexpected TorchAudio separator output layout')
    return separator


def separate_chunk(audio, index):
    import torch

    first = index * CHUNK
    last = min(len(audio), first + CHUNK)
    start, end = max(0, first - CONTEXT), min(len(audio), last + CONTEXT)
    wave = torch.from_numpy(np.ascontiguousarray(audio[start:end].T)).unsqueeze(0)
    with _model_lock, torch.inference_mode():
        estimates = model()(wave)[0]
    return estimates[..., first - start:last - start].contiguous().numpy().copy()
