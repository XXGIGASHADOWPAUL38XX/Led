"""Butterworth coefficients shared by live blocks and offline tracks."""
from scipy.signal import butter


def butter_lowpass(lowcut, fs, order=1, *, output='ba'):
    return butter(order, lowcut / (0.5 * fs), btype='lowpass', output=output)
