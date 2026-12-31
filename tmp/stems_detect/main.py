"""Inspect time-aligned FFT bands from the local Mad Miguel track cache."""
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
from numpy.lib.stride_tricks import sliding_window_view
from scipy import ndimage
from scipy.signal import get_window, resample_poly
from scipy.stats import linregress

from backend.nodes.shared.fft_bins import FftBins
from tmp.stems_detect.settings import RidgeSettings, SpectrumSettings


def extract_bands(audio, settings=SpectrumSettings()):
    size, rate = settings.fft_size, settings.sample_rate
    if len(audio) < size:
        raise ValueError('The excerpt must contain at least one full FFT window.')
    native = np.fft.rfftfreq(size, 1 / rate)
    maximum = min(settings.max_frequency, native[-1])
    if settings.min_frequency >= maximum:
        raise ValueError('Minimum frequency must be below the maximum and the highest usable FFT frequency.')
    window = get_window('hann', size).astype(np.float32)
    frames = sliding_window_view(audio, size, axis=0)[::settings.hop]
    magnitudes = np.abs(np.fft.rfft(frames * window, n=size, axis=-1)) / window.sum()
    bins = FftBins(native, settings.min_frequency, maximum, settings.band_count)
    bands = bins.sample(magnitudes.mean(axis=1)).astype(np.float32)
    np.square(magnitudes, out=magnitudes)
    power = 2 * magnitudes.mean(axis=1)
    power[:, 0] *= .5
    if size % 2 == 0:
        power[:, -1] *= .5
    times = settings.start + (np.arange(len(frames)) * settings.hop + size / 2) / rate
    return times, bins.frequencies, bands, bins.sample(power)


def group_fft(bands, frame_number=SpectrumSettings().frames_per_group):
    starts = np.arange(0, len(bands), frame_number)
    counts = np.minimum(frame_number, len(bands) - starts)
    return np.add.reduceat(bands, starts, axis=0) / counts[:, None]


def weighted_spectrogram(bands, frequencies, bin_power, settings=SpectrumSettings()):
    levels = group_fft(20 * np.log10(1 + bands * frequencies ** settings.weighting), settings.frames_per_group)
    rms = np.sqrt(group_fft(bin_power, settings.frames_per_group))
    low, high = rms.min(), rms.max()
    rms_exponent = np.interp(rms, (low, high), (1., 2.)) if high > low else 1.
    levels = levels ** (settings.power * rms_exponent)
    return levels - levels.mean(axis=0, keepdims=True)


def spectrogram_curves(bands, settings=RidgeSettings()):
    """Fit (frame, bin) line segments through strong spectrogram regions."""
    contrast = bands - ndimage.gaussian_filter1d(bands, sigma=settings.transient_sigma, axis=0)
    floor = np.maximum(0, np.quantile(contrast, settings.transient_quantile, axis=0))
    background = ndimage.gaussian_filter1d(bands, sigma=settings.ridge_sigma, axis=1)
    ridges = (bands > settings.ridge_ratio * background) & (bands >= np.quantile(bands, settings.ridge_quantile, axis=0))
    sustained = ndimage.binary_opening(ridges, structure=np.ones((settings.sustained_frames, 1)))
    active = ((contrast > floor) | sustained) & (bands > settings.minimum_level * bands.max())
    connectivity = ndimage.generate_binary_structure(2, 1 if settings.connectivity == 4 else 2)
    labels, _ = ndimage.label(active, structure=connectivity)
    curves = []
    for label, (time_slice, bin_slice) in enumerate(ndimage.find_objects(labels), start=1):
        bins = np.arange(bin_slice.start, bin_slice.stop)
        frames = np.arange(time_slice.start, time_slice.stop)
        weights = np.where(labels[time_slice, bin_slice] == label, bands[time_slice, bin_slice], 0.)
        horizontal = len(frames) > len(bins)
        axis, cross_axis, weights = (frames, bins, weights.T) if horizontal else (bins, frames, weights)
        if len(axis) < 2:
            continue
        centers = cross_axis @ weights / weights.sum(axis=0)
        fit = linregress(axis, centers)
        ends = axis[[0, -1]]
        fitted = fit.intercept + fit.slope * ends
        line = np.column_stack((ends, fitted) if horizontal else (fitted, ends))
        if np.linalg.norm(line[1] - line[0]) >= settings.min_curve_length:
            curves.append(line)
    return curves


def load_excerpt(settings=SpectrumSettings()):
    if not settings.track or Path(settings.track).name != settings.track:
        raise ValueError('Enter the cached track filename without a directory.')
    cache = Path(settings.cache).expanduser()
    source = next((directory / settings.track for directory in (cache, *cache.iterdir())
                   if (directory / settings.track).is_file()), None)
    if source is None:
        raise FileNotFoundError('The selected track is missing from the local Led audio cache.')
    with sf.SoundFile(source) as track:
        rate = track.samplerate
        start, end = round(settings.start * rate), round(settings.end * rate)
        if not 0 <= start < end <= track.frames:
            raise ValueError(f'Choose an excerpt within the track duration of {track.frames / rate:.2f} s.')
        track.seek(start)
        audio = track.read(end - start, dtype='float32', always_2d=True)
    if rate == settings.sample_rate:
        return audio
    divisor = gcd(rate, settings.sample_rate)
    return resample_poly(audio, settings.sample_rate // divisor, rate // divisor, axis=0)


if __name__ == '__main__':
    audio = load_excerpt()
    times, frequencies, bands, bin_power = extract_bands(audio)
    spectrogram = weighted_spectrogram(bands, frequencies, bin_power)
    curves = spectrogram_curves(spectrogram)
