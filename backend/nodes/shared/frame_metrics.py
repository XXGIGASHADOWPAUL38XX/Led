"""Waveform and spectral measurements shared by live frames and offline batches."""
import numpy as np
from scipy.signal import lfilter


_ONSET_DECAY = 0.95
_ONSET_WEIGHT = 0.05


def spectral_flux(amplitudes, previous):
    increase = np.subtract(amplitudes, previous, dtype=float)
    np.maximum(increase, 0, out=increase)
    return increase.mean(axis=-1)


def onset_strength(flux, noise_floor=0.0):
    if np.isscalar(flux):
        floor = _ONSET_DECAY * noise_floor + _ONSET_WEIGHT * flux
        return max(flux - floor, 0.0), floor
    floor, _ = lfilter([_ONSET_WEIGHT], [1, -_ONSET_DECAY], flux, zi=[_ONSET_DECAY * noise_floor])
    return np.maximum(flux - floor, 0), floor[-1]


def rms(audio):
    if not audio.shape[-2] or not audio.shape[-1]:
        return np.zeros(audio.shape[:-2])
    return np.sqrt(np.mean(audio ** 2, axis=(-2, -1)))


def crest_factor(audio):
    if not audio.shape[-2] or not audio.shape[-1]:
        return np.zeros(audio.shape[:-2])
    return np.max(np.abs(audio), axis=(-2, -1)) / (rms(audio) + 1e-12)


def zero_crossing_rate(audio):
    if audio.shape[-1] < 2:
        return np.zeros(audio.shape[:-2])
    signs = np.signbit(audio)
    return (signs[..., 1:] != signs[..., :-1]).mean(axis=(-2, -1))


def spectral_centroid(amplitudes, frequencies):
    size = min(amplitudes.shape[-1], frequencies.size)
    amplitudes = np.maximum(amplitudes[..., :size], 0)
    return np.sum(amplitudes * frequencies[:size], axis=-1) / (amplitudes.sum(axis=-1) + 1e-12)


def entropy(amplitudes):
    bins = amplitudes.shape[-1]
    if bins < 2:
        return np.zeros(amplitudes.shape[:-1])
    amplitudes = np.maximum(amplitudes, 0).astype(np.result_type(amplitudes, np.float32), copy=False)
    total = amplitudes.sum(axis=-1, keepdims=True)
    probability = np.divide(amplitudes, total, out=np.zeros_like(amplitudes), where=total > 1e-12)
    return -(probability * np.log2(probability + 1e-12)).sum(axis=-1) / np.log2(bins)


def fft_magnitudes(frames, window):
    return np.abs(np.fft.rfft(frames * window, axis=-1)).mean(axis=-2)
