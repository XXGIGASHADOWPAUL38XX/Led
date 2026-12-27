"""Authored height offsets across a moving fixture group's target line."""
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from backend.nodes.shared.curves import sample_curve, validated_points, validated_slopes


class TargetProfile(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)

    kind: Literal['line', 'curved', 'saw', 'square', 'random', 'custom'] = 'line'
    height: float = Field(default=2, ge=0, le=100)
    count: int = Field(default=3, ge=1, le=12)
    bend: float = Field(default=0.6, ge=-1, le=1)
    seed: int = Field(default=0, ge=0, le=2**32 - 1)
    points: list[tuple[float, float]] = Field(default_factory=lambda: [(0, 0.5), (1, 0.5)], max_length=128)
    slopes: list[float] = Field(default_factory=lambda: [0], max_length=127)

    def offsets(self, fractions):
        points = validated_points(self.points)
        slopes = validated_slopes(self.slopes, len(points))
        if self.points[0] != (0, 0.5) or self.points[-1] != (1, 0.5):
            raise ValueError('Target profile endpoints must stay on the target line')
        if self.kind == 'line':
            return np.zeros_like(fractions)
        return (sample_curve(points, slopes, fractions) * 2 - 1) * self.height


class MotionProfiles(BaseModel):
    model_config = ConfigDict(extra='forbid')

    start: TargetProfile = Field(default_factory=TargetProfile)
    end: TargetProfile = Field(default_factory=TargetProfile)

    def offsets(self, fractions):
        return self.start.offsets(fractions), self.end.offsets(fractions)
