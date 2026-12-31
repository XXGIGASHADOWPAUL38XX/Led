import type { RoomSceneElement } from "./element-registry";
import { LedsBandEditor } from "./editor/leds-band-editor";
import { MovingHeadBeamEditor } from "./editor/moving-head-beam-editor";
import { PlacedElementEditor } from "./editor/placed-element-editor";
import { DeviceFixtureScene } from "./scene/device-fixture-scene";
import { LedsBandScene } from "./scene/leds-band-scene";
import { MovingHeadBeamScene } from "./scene/moving-head-beam-scene";
import { ProfileFixtureScene } from "./scene/profile-fixture-scene";
import { ScenicRoomScene } from "./scene/scenic-room-scene";
import { VideoPanelScene } from "./scene/video-panel-scene";

export function RoomElementView({ element, view }: { element: RoomSceneElement; view: "Editor" | "Scene" }) {
  switch (element.family) {
    case "band":
      return view === "Editor" ? <LedsBandEditor element={element} /> : <LedsBandScene element={element} />;
    case "optical":
      return view === "Editor" ? <MovingHeadBeamEditor element={element} /> : <MovingHeadBeamScene element={element} />;
    case "device":
      return view === "Editor" ? <PlacedElementEditor element={element} /> : <DeviceFixtureScene element={element} />;
    case "video":
      return view === "Editor" ? <PlacedElementEditor element={element} /> : <VideoPanelScene element={element} />;
    case "profile":
      return view === "Editor" ? <PlacedElementEditor element={element} /> : <ProfileFixtureScene element={element} />;
    case "scenery":
      return view === "Editor" ? <PlacedElementEditor element={element} /> : <ScenicRoomScene element={element} />;
  }
}
