"""Publish results of exported graphs alongside the existing Stream Player outputs."""
from dataclasses import dataclass
from hashlib import sha256
import logging

import numpy as np

from backend.components.elements.parameters import DataElement
from backend.nodes.offline.pipeline import OfflinePipeline
from backend.nodes.offline.runtime import workers


logger = logging.getLogger(__name__)


def port_name(asset_id, name):
    return 'offline:' + sha256(f'{asset_id}\0{name}'.encode()).hexdigest()[:16]


@dataclass
class Attachment:
    outputs: dict
    values: dict | None = None


@dataclass(frozen=True)
class OfflinePort:
    id: str
    result: str
    label: str
    shape: tuple
    dtype: str
    hop_ms: float = 0
    template_id: str = ''
    template_name: str = ''
    stage_id: str = ''

    @property
    def source_id(self):
        return port_name(self.template_id, self.result) if self.template_id else self.id


class OfflineAttachments:
    def __init__(self):
        self.attachments = {}
        self.source = None
        self.bounds = None
        self.warning = None
        self.pipeline = None
        self.future = None
        self.group_outputs = {}
        self.group_results = {}

    @staticmethod
    def ids(values):
        if (type(values) not in (list, tuple) or len(values) > 8
                or any(type(value) is not str or not value for value in values)
                or len(set(values)) != len(values)):
            raise ValueError('Choose up to eight distinct offline templates')
        return list(values)

    def bind(self, node, ids):
        from backend.api.templates import TemplateLibrary

        if not ids:
            return
        library = node.parent.catalog.offline_library
        if library is None:
            library = TemplateLibrary(offline=True)
        self.pipeline = OfflinePipeline(library, ids)
        completed, _, _ = self.pipeline.execute()
        for id_ in ids:
            asset = self.pipeline.assets[id_]
            outputs = {}
            for name, value in completed[id_].items():
                if not value.stream:
                    continue
                port = port_name(id_, name)
                element = DataElement(node, port, np.zeros_like(value.frame(0)))
                vars(node)[port] = element
                node.pending_terminals[port] = self.terminal(id_, asset.metadata.name, name)
                outputs[name] = element
            self.attachments[id_] = Attachment(outputs)

    @staticmethod
    def terminal(template_id, template_name, result):
        return {'io': 'out', 'label': result, 'offlineGroup': {'id': template_id, 'name': template_name}}

    def bind_group(self, node, ports):
        for port in ports:
            element = DataElement(node, port.id, np.zeros(port.shape, dtype=port.dtype))
            vars(node)[port.id] = element
            node.pending_terminals[port.id] = self.terminal(port.template_id, port.template_name, port.result)
            self.group_outputs.setdefault(port.source_id, []).append(element)

    @staticmethod
    def publish_value(element, value):
        if element.value.ctypes.data != value.ctypes.data:
            element.value = value

    def publish_group(self, results, elapsed_ms):
        self.group_results = results
        for name, elements in self.group_outputs.items():
            if name in results:
                value = results[name].frame(elapsed_ms)
                for element in elements:
                    self.publish_value(element, value)
            else:
                for element in elements:
                    if element.value.any():
                        element.value = np.zeros_like(element.value)

    def ports_removed(self, ids):
        return {element.name for id_, attachment in self.attachments.items() if id_ not in ids
                for element in attachment.outputs.values()}

    def reset(self):
        if self.future is not None:
            self.future.cancel()
            self.future = None
        for attachment in self.attachments.values():
            attachment.values = None
            for element in attachment.outputs.values():
                element.value = np.zeros_like(element.value)
        self.publish_group({}, 0)
        self.source = self.bounds = self.warning = None

    def update(self, span, rate, original=None):
        if not self.attachments:
            return
        if span is None:
            if self.source is not None:
                self.reset()
            return
        audio, input_rate = original if original is not None else (span.audio, rate)
        first, last = (0, len(audio)) if original is not None else (span.track_start, span.track_end)
        bounds = first, last, input_rate, span.genre
        if self.source is not audio or self.bounds != bounds:
            self.reset()
            self.source, self.bounds = audio, bounds
            self.future = workers.submit(self.pipeline.execute, audio[first:last], input_rate,
                                         genre=span.genre, tolerate_failures=True)
            self.warning = 'Preparing offline results…'
        if self.future is not None and self.future.done():
            future, self.future = self.future, None
            try:
                completed, _, failed = future.result()
                for id_, attachment in self.attachments.items():
                    if id_ not in completed:
                        continue
                    values = completed[id_]
                    incompatible = [name for name, element in attachment.outputs.items()
                                    if values[name].frame(0).shape != element.shape]
                    if incompatible:
                        logger.error('Offline stream output shape changed for %s: %s', id_, incompatible)
                        failed = True
                    else:
                        attachment.values = values
                self.warning = 'Offline processing failed. Check the backend log.' if failed else None
            except Exception:
                logger.exception('Could not compute the offline Stream Player pipeline')
                self.warning = 'Offline processing failed. Check the backend log.'
        self.publish(span, rate)

    def publish(self, span, rate):
        if self.bounds is None:
            return
        elapsed_ms = 1000 * (span.start - span.track_start) / rate
        for attachment in self.attachments.values():
            if attachment.values is None:
                continue
            for name, element in attachment.outputs.items():
                self.publish_value(element, attachment.values[name].frame(elapsed_ms))

    def mirror(self, source, span, rate):
        elapsed_ms = 1000 * (span.start - span.track_start) / rate
        self.publish_group(source.offline.group_results, elapsed_ms)
        if source.offline.bounds is None:
            return
        for id_, attachment in self.attachments.items():
            ready = source.offline.attachments.get(id_)
            if ready is not None and ready.values is not None:
                for name, element in attachment.outputs.items():
                    self.publish_value(element, ready.values[name].frame(elapsed_ms))
