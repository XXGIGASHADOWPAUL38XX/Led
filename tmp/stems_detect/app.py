import base64
from io import BytesIO
import json
from pathlib import Path

import numpy as np
import soundfile as sf
import streamlit as st

from tmp.stems_detect.curve_groups import cluster_curves, merge_cooccurring_groups
from tmp.stems_detect.main import extract_bands, group_fft, load_excerpt, spectrogram_curves, weighted_spectrogram
from tmp.stems_detect.settings import SpectrumSettings
from tmp.stems_detect.settings_panel import settings_panel


# Led's offline tempo and bar output for the cached track's 35–57 s excerpt.
BEAT_TIMES_MS = (
    35215, 35565, 35901, 36250, 36600, 36936, 37286, 37636,
    37971, 38321, 38657, 39007, 39356, 39692, 40042, 40392,
    40728, 41077, 41427, 41763, 42113, 42462, 42798, 43148,
    43498, 43834, 44183, 44519, 44869, 45219, 45554, 45904,
    46254, 46590, 46940, 47289, 47625, 47975, 48325, 48660,
    49010, 49360, 49696, 50046, 50381, 50731, 51081, 51417,
    51766, 52116, 52452, 52802, 53152, 53487, 53837, 54187,
    54523, 54872, 55222, 55558, 55908, 56244, 56593, 56943,
)
BAR_TIMES_MS = {
    35901, 37286, 38657, 40042, 41427, 42798, 44183, 45554,
    46940, 48325, 49696, 51081, 52452, 53837, 55222, 56593,
}


@st.cache_data
def excerpt(settings):
    audio = load_excerpt(settings)
    times, frequencies, bands, bin_power = extract_bands(audio, settings)
    seconds = (group_fft(times[:, None], settings.frames_per_group).ravel() - settings.start).round(5)
    output = BytesIO()
    sf.write(output, audio, settings.sample_rate, format='WAV')
    wave = base64.b64encode(output.getvalue()).decode()
    return wave, seconds, frequencies, bands, bin_power, {
        'bins': len(frequencies),
        'frequencies': frequencies.round(1).tolist(),
        'start': settings.start,
        'duration': len(audio) / settings.sample_rate,
        'frameStep': settings.frame_step,
        'spectrogramStart': float(seconds[0] - settings.frame_step / 2),
    }


st.set_page_config(page_title='Spectrogram curve groups', layout='wide')
try:
    spectrum, ridges, groups = settings_panel()
    wave, seconds, frequencies, bands, bin_power, graph = excerpt(spectrum)
except (OSError, ValueError, sf.LibsndfileError) as error:
    st.error(str(error))
    st.stop()

st.title('Mad Miguel · Don’t Need U (Z3rky Remix)' if spectrum.track == SpectrumSettings().track else spectrum.track)
st.caption(f'{spectrum.start:g}–{spectrum.end:g} s · {spectrum.frames_per_group} FFT frames per group')
graph['beatGrid'] = [
    (beat_ms / 1000 - spectrum.start, beat_ms in BAR_TIMES_MS)
    for beat_ms in BEAT_TIMES_MS
    if spectrum.track == SpectrumSettings().track and spectrum.start <= beat_ms / 1000 < spectrum.end
]
spectrogram = weighted_spectrogram(bands, frequencies, bin_power, spectrum)
levels = (255 * (spectrogram.clip(min=0) / max(spectrogram.max(), 1e-12))).astype(np.uint8)
graph['spectrogram'] = base64.b64encode(levels.T[::-1].tobytes()).decode()
frames = np.arange(len(seconds))
curves = spectrogram_curves(spectrogram, ridges)
graph['curves'] = [
    np.column_stack((np.interp(curve[:, 0], frames, seconds), curve[:, 1])).round(5).tolist()
    for curve in curves
]
labels = cluster_curves(curves, frequencies, spectrum.frame_step, groups)
graph['curveGroups'] = merge_cooccurring_groups(curves, labels, groups.min_overlap_percent / 100).tolist()
html = Path(__file__).with_name('spectrogram.html').read_text()
st.html(html.replace('__WAVE__', wave).replace('__GRAPH__', json.dumps(graph)), unsafe_allow_javascript=True)
