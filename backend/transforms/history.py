"""Bounded chronological history with a contiguous view across the ring wrap."""
from math import prod

import numpy as np


class HistoryWindow:
    def __init__(self, shape, length, initial=0, offset=0):
        self.validate_memory(shape, length, offset)
        self.buffer = np.full((2 * length, *shape), initial, dtype=float)
        self.length = length
        self.initial = initial
        self.cursor = 0
        self.set_offset(offset)

    def set_offset(self, offset):
        self.validate_memory(self.buffer.shape[1:], self.length, offset)
        self.delay = np.zeros((offset, *self.buffer.shape[1:]), dtype=float)
        self.delay_cursor = 0
        self.delayed = np.empty(self.buffer.shape[1:], dtype=float)

    def reset(self):
        self.cursor = self.delay_cursor = 0
        self.buffer.fill(self.initial)
        self.delay.fill(0)

    @staticmethod
    def validate_memory(shape, length, offset):
        size = prod(shape)
        if length * size > 4_194_304 or (2 * length + offset) * size > 2 * 4_194_304:
            raise ValueError('Window exceeds the history size limit')

    @property
    def value(self):
        return self.buffer[self.cursor:self.cursor + self.length]

    def append(self, value):
        if len(self.delay):
            slot = self.delay[self.delay_cursor]
            self.delayed[...] = slot
            slot[...] = value
            self.delay_cursor = (self.delay_cursor + 1) % len(self.delay)
            value = self.delayed
        self.buffer[self.cursor] = value
        self.buffer[self.cursor + self.length] = value
        self.cursor = (self.cursor + 1) % self.length
        return self.value
