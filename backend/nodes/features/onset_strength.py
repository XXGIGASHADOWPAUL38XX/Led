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
        self.noise_floor = (self.noise_floor * 0.95) + (flux * 0.05)
        return max(flux - self.noise_floor, 0.0)
