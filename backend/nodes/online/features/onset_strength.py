from backend.nodes.shared.frame_metrics import onset_strength

from .spectral_flux import SpectralFluxNode


class OnsetStrengthNode(SpectralFluxNode):
    """Measure positive spectral change above an exponential noise floor."""

    nodeName = "OnsetStrength"
    ui = {
        **SpectralFluxNode.ui,
        "title": "Onset Strength",
        "description": "Detect spectral attacks above a moving noise floor.",
    }
    noise_floor = 0.0

    def _reset_flux(self):
        super()._reset_flux()
        self.noise_floor = 0.0

    def _level(self, flux):
        level, self.noise_floor = onset_strength(flux, self.noise_floor)
        return level
