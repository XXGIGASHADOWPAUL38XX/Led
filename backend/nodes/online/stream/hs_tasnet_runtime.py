"""Server-owned checkpoint selection and shared background separation."""
from dataclasses import dataclass
import json
import logging
import os
from pathlib import Path
from weakref import WeakKeyDictionary

import numpy as np

from .pcm_inference import PCMInferenceSession, PCMReplay


STEMS = ('vocals', 'drums', 'bass', 'other')
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Checkpoint:
    rate: int
    path: Path
    stems: tuple
    model: dict

    @classmethod
    def for_rate(cls, rate):
        manifest = Path(os.environ.get('LED_HS_TASNET_CHECKPOINTS') or 'models/hs-tasnet.json')
        if not manifest.is_file():
            raise ValueError(f'No HS-TasNet checkpoint configured for {rate} Hz.')
        try:
            entry = json.loads(manifest.read_text()).get(str(rate))
            if entry is None:
                raise ValueError(f'No HS-TasNet checkpoint configured for {rate} Hz.')
            path = manifest.parent / entry['weights']
            stems = tuple(entry['stems'])
            model = entry.get('model', {})
            if len(stems) != len(STEMS) or set(stems) != set(STEMS) or type(model) is not dict:
                raise ValueError('HS-TasNet checkpoint needs a valid stem order and model settings.')
            if model.get('sample_rate', rate) != rate:
                raise ValueError(f'HS-TasNet checkpoint settings do not match {rate} Hz.')
            if not path.is_file():
                raise ValueError(f'HS-TasNet checkpoint file is missing for {rate} Hz.')
            return cls(rate, path, stems, model)
        except (AttributeError, KeyError, TypeError, json.JSONDecodeError, OSError) as error:
            logger.warning('Invalid HS-TasNet checkpoint manifest: %s', error)
            raise ValueError('Invalid HS-TasNet checkpoint manifest.') from error

    def load(self):
        import torch
        from hs_tasnet import HSTasNet

        options = {**self.model, 'sample_rate': self.rate, 'stereo': True, 'num_sources': len(STEMS),
                   'torch_compile': False}
        model = HSTasNet(**options)
        weights = torch.load(self.path, map_location='cpu', weights_only=True)
        model.load_state_dict(weights.get('model', weights), strict=True)
        return model.to(os.environ.get('LED_HS_TASNET_DEVICE') or 'cpu').eval()


class SeparationSession:
    def __init__(self, checkpoint, output_size, replay, shared):
        self.checkpoint = checkpoint
        self.users = 0
        arguments = ('HS-TasNet', checkpoint.rate, (len(STEMS), 2, output_size), self._load)
        self.inference = (PCMReplay(*arguments, cache_frames=1024 if shared else 0)
                          if replay else PCMInferenceSession(*arguments))

    @property
    def warning(self):
        return self.inference.warning

    def update(self, span):
        return self.inference.update(span)

    def close(self):
        self.inference.close()

    def _load(self):
        model = self.checkpoint.load()
        hop = model.overlap_len
        if hop <= 0 or model.segment_len != 2 * hop:
            raise ValueError('Expected 50% overlap for streaming.')
        order = [self.checkpoint.stems.index(stem) for stem in STEMS]

        def make_processor():
            transform = model.init_stateful_transform_fn()

            def process(block):
                data = np.ascontiguousarray(block.T, dtype=np.float32)
                output = np.asarray(transform(data), dtype=np.float32)
                if output.shape != (len(STEMS), 2, hop):
                    raise ValueError('Unexpected HS-TasNet output shape.')
                return output[order]

            return process

        return make_processor, hop


_sessions = WeakKeyDictionary()


def acquire(player, rate, output_size, *, replay=False, shared=False):
    sessions = _sessions.setdefault(player, {})
    key = (rate, output_size, replay, shared)
    if key not in sessions:
        sessions[key] = SeparationSession(Checkpoint.for_rate(rate), output_size, replay, shared)
    sessions[key].users += 1
    return sessions[key]


def release(player, rate, output_size, replay, shared):
    sessions = _sessions[player]
    key = (rate, output_size, replay, shared)
    session = sessions[key]
    session.users -= 1
    if not session.users:
        sessions.pop(key).close()
