"""Streamlit controls for the spectrogram analysis."""
from dataclasses import fields
from math import isfinite

import streamlit as st

from tmp.stems_detect.settings import GroupSettings, RidgeSettings, SpectrumSettings


def controls(defaults):
    values = {}
    for spec in fields(defaults):
        if not spec.metadata:
            continue
        default = getattr(defaults, spec.name)
        label = spec.metadata['label']
        choices = spec.metadata['choices']
        if choices:
            value = st.selectbox(label, choices, index=choices.index(default))
        elif type(default) is int:
            value = st.number_input(label, value=default, min_value=spec.metadata['minimum'],
                                    max_value=spec.metadata['maximum'])
        else:
            value = st.text_input(label, value=str(default))
        values[spec.name] = value
    return values


def parse_settings(defaults, values):
    for spec in fields(defaults):
        if spec.name not in values or type(getattr(defaults, spec.name)) is not float:
            continue
        label = spec.metadata['label']
        try:
            number = float(values[spec.name])
        except ValueError:
            raise ValueError(f'Enter a number for {label.lower()}.') from None
        minimum, maximum = spec.metadata['minimum'], spec.metadata['maximum']
        if not isfinite(number):
            raise ValueError(f'{label} must be finite.')
        if minimum is not None and number < minimum:
            raise ValueError(f'{label} must be at least {minimum}.')
        if maximum is not None and number > maximum:
            raise ValueError(f'{label} must be at most {maximum}.')
        values[spec.name] = number
    return type(defaults)(**values)


def settings_panel():
    sections = (
        ('Audio and FFT', SpectrumSettings()),
        ('Ridges and line fitting', RidgeSettings()),
        ('Clustering', GroupSettings()),
    )
    inputs = []
    with st.sidebar.form('analysis-settings'):
        for title, defaults in sections:
            with st.expander(title):
                inputs.append(controls(defaults))
        st.form_submit_button('Apply settings')
    return tuple(parse_settings(defaults, values) for (_, defaults), values in zip(sections, inputs))
