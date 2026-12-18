# HS-TasNet Stem

Install the optional backend runtime with `pip install -r requirements-hs-tasnet.txt`.
Set `LED_HS_TASNET_CHECKPOINTS` to a JSON manifest, or place the manifest at
`models/hs-tasnet.json` relative to the backend working directory.

```json
{
  "40960": {
    "weights": "hs-tasnet-40960.pt",
    "stems": ["drums", "bass", "vocals", "other"],
    "model": {}
  },
  "48000": {
    "weights": "hs-tasnet-48000.pt",
    "stems": ["drums", "bass", "vocals", "other"],
    "model": {"dim": 256}
  }
}
```

Weight paths are relative to the manifest. Each entry describes a trained stereo
four-source checkpoint with 50% overlap. Use the actual training sample rate,
stem order, and architecture arguments. The loader accepts an HS-TasNet model
checkpoint with a `model` state dict or a standalone state dict. Start the
backend with `LED_HS_TASNET_DEVICE` set to the desired PyTorch device to override
the CPU default.

Wire **Buffer → Data** to **Audio in**, with the Buffer receiving stereo audio
from **Stream Player → Chunk**. You can also wire Chunk directly. The extractor
uses the source player's configured rate to select the exact checkpoint match.
The default Stream Player rate is 40,960 Hz. **Vocals** is selected by default.
A missing checkpoint leaves the output silent and shows the reason on the node.
