"""Portable, validated control contracts for imported fixture modes."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, model_validator


class FixtureModel(BaseModel):
    model_config = ConfigDict(extra='forbid')


Slot = Annotated[int, Field(ge=1, le=512)]
SignalId = Annotated[str, Field(pattern=r'^[A-Za-z][A-Za-z0-9_]{0,95}$')]
RESERVED_CONTROLS = frozenset({'position', 'positions', 'controls', 'parameters', 'signals', 'ui', 'node_name', 'alias', 'elements', 'parent'})


class Control(FixtureModel):
    id: SignalId
    label: str
    unit: str = "normalized"
    minimum: FiniteFloat = 0
    maximum: FiniteFloat = 1
    default: list[FiniteFloat] = Field(min_length=1, max_length=512)

    @model_validator(mode='after')
    def validate_range(self):
        if self.id in RESERVED_CONTROLS:
            raise ValueError(f'Fixture control name is reserved: {self.id}')
        if self.minimum >= self.maximum or any(not self.minimum <= value <= self.maximum for value in self.default):
            raise ValueError('Control defaults must be inside an increasing range')
        return self


class Channel(FixtureModel):
    offsets: list[Slot] = Field(min_length=1, max_length=4)
    default: int = Field(ge=0)
    control: SignalId | None = None
    component: int = Field(default=0, ge=0)
    start: int = Field(default=0, ge=0)
    end: int = Field(default=255, ge=0)
    idle: int | None = Field(default=None, ge=0)
    steps: list[Annotated[int, Field(ge=0)]] | None = Field(default=None, min_length=2, max_length=512)

    @model_validator(mode='after')
    def validate_values(self):
        limit = (1 << (8 * len(self.offsets))) - 1
        values = [self.default] if self.control is None else [self.default, self.start, self.end]
        if self.idle is not None:
            values.append(self.idle)
        if self.steps is not None:
            if self.control is None:
                raise ValueError('Discrete channel values require a fixture control')
            values.extend(self.steps)
        if max(values) > limit:
            raise ValueError('Channel values exceed their byte width')
        return self


class FixtureMode(FixtureModel):
    name: str
    channels: list[Channel] = Field(min_length=1, max_length=512)
    controls: list[Control] = Field(max_length=512)
    warnings: list[str] = Field(default_factory=list)
    dmx_supported: bool = True
    beam_angle: Annotated[FiniteFloat, Field(gt=0)] | None = None

    @property
    def footprint(self):
        return max(offset for channel in self.channels for offset in channel.offsets)

    @model_validator(mode='after')
    def validate_layout(self):
        controls = {control.id: control for control in self.controls}
        offsets = [offset for channel in self.channels for offset in channel.offsets]
        if len(controls) != len(self.controls) or len(offsets) != len(set(offsets)):
            raise ValueError('Fixture mode contains duplicate controls or channel offsets')
        for channel in self.channels:
            if channel.control is not None:
                if channel.control not in controls or channel.component >= len(controls[channel.control].default):
                    raise ValueError('Fixture channel references an unknown control component')
        return self


class FixtureProfile(FixtureModel):
    manufacturer: str
    model: str
    fixture_type: str
    revision: str
    source: Literal['gdtf', 'gdtf-share'] = 'gdtf'
    share_revision: int | None = None
    modes: list[FixtureMode] = Field(min_length=1)
