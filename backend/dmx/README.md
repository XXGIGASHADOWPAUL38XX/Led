# SŌL I Blinder DMX output

Set the physical **Elation SŌL I Blinder** to **Ext. 21CH**. Led's `dmx` input takes 21 integer slots in the range 0–255. Each pair is coarse byte first.

| Slots | Function |
|---|---|
| 1–2 | Master dimmer and fine |
| 3 | Shutter and strobe. 0 closes the shutter. 50 is open. |
| 4–5, 6–7, 8–9 | Red, green, blue and their fine bytes |
| 10–11, 12–13, 14–15 | Lime, amber, white and their fine bytes |
| 16–17 | Variable color temperature and fine |
| 18 | Green shift |
| 19 | Color swatch and scroll |
| 20 | Dimmer mode, delay, and dim-to-warm |
| 21 | Fixture control |

The viewport approximates the emitters, master dimmer, and shutter. The bridge sends all 21 bytes unchanged, including the fixture's onboard effects.

Named inputs such as `dimmer`, `color`, and `strobe` drive the room preview. The USB bridge reads the raw `dmx` input. The named-input hardware mapping is tracked in [toDo.md](../../toDo.md).

Connect an **ENTTEC DMX USB Pro (70304)** and use a dedicated DMX universe. In a Led Player clip, wire the fixture's `dmx` input. For grouped blinders, the shape is `[21, fixture count]`, in the room's group order. A low-level white check uses dimmer coarse 16, shutter 50, white coarse 255, and zero in the other slots.

```sh
.venv/bin/python -m backend.dmx.sol_i_live --device /dev/cu.usbserial-YOUR_DEVICE --address 1
```

The command defaults to `untold-2025-main-stage` and `room-fixture:untold-sol-i-001`. Use `--room` and `--fixture` for another target. Enter your current Led bearer access token at the local prompt. You can copy it from the Authorization header of one of Led's authenticated API requests in browser devtools. The bridge outputs only while a matching Player clip is playing. It sends a blackout on pause, missing clip data, a stream timeout, or normal exit.

[Elation manual and fixture documentation](https://www.elationlighting.com/products/sol-i-blinder) · [ENTTEC USB Pro API](https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_API.pdf)

## GDTF fixture workflow

1. Install the backend requirements. In **Room → Add GDTF fixture**, import a manufacturer `.gdtf` file or search GDTF Share. For catalog search, configure `GDTF_SHARE_USER` and `GDTF_SHARE_PASSWORD` in the backend process environment or root `.env.local`. Local import works without an account. Powered by GDTF.
2. Select the matching fixture mode. For an existing fixture, select the room fixture in the import dialog. A grouped replacement keeps member order and IDs. Verify that every selected group member uses the same physical model and mode before applying a single profile to the group.
3. Save a **Hardware patch** for the room. Open the corresponding Player and arm **DMX output** with the connected ENTTEC USB Pro. The current adapter sends one universe. Multiple fixtures in that universe share a single frame.
4. Disarm before changing the patch. Output returns to the compiled idle frame on pause, missing fixture data, or stale playback.

The importer handles independent channel functions and the ranges described by the selected mode. Advanced shared channels, mode dependencies, nonlinear curves, device-control channels, and multi-break output need further support. Imported fixtures use a generic 3D preview. Existing presets without verified fixture profiles still load through the legacy preview path. The section above documents the separate legacy raw-channel pilot.
