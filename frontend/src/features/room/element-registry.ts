import type { ComponentType } from "react";
import type { LedsBandElement } from "./elements/main/leds-band-element";
import { LedsBandEditor } from "./editor/leds-band-editor";
import { LedsBandScene } from "./scene/leds-band-scene";

/** Presentation pairs for room elements; backend node metadata remains in the node catalog. */
export const roomElementRegistry: Record<
  LedsBandElement["kind"],
  {
    Editor: ComponentType<{ element: LedsBandElement }>;
    Scene: ComponentType<{ element: LedsBandElement }>;
  }
> = { leds_band: { Editor: LedsBandEditor, Scene: LedsBandScene } };
