import type { ShowFixture, ShowRoom } from "@/api/sequencer";
import { RoomElement } from "./room-element";

export type ProfileFixture = Extract<ShowFixture, { kind: "gdtf" }>;
export type OpticalFixture = Extract<ShowFixture, { beamWidth: number }>;
export type DeviceFixture = Extract<ShowFixture, { kind: "strobe" | "hazer" | "elation_sol_i_blinder" }>;
export type VideoPanelFixture = Extract<ShowFixture, { kind: "led_video_panel" }>;
export type Scenery = ShowRoom["scenery"][number];

class PlacedElement<T extends ShowFixture | Scenery> extends RoomElement {
  readonly kind: T["kind"];

  constructor(
    roomId: string,
    readonly fixture: T,
  ) {
    super(fixture.id, roomId, fixture.position);
    this.kind = fixture.kind;
  }
}

export class OpticalFixtureElement extends PlacedElement<OpticalFixture> {
  readonly family = "optical";
}

export class DeviceFixtureElement extends PlacedElement<DeviceFixture> {
  readonly family = "device";
}

export class VideoPanelElement extends PlacedElement<VideoPanelFixture> {
  readonly family = "video";
}

export class ScenicRoomElement extends PlacedElement<Scenery> {
  readonly family = "scenery";
}

export class ProfileFixtureElement extends PlacedElement<ProfileFixture> {
  readonly family = "profile";
}
