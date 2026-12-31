import type { ComponentType } from "react";
import type { ShowFixture, ShowRoom } from "@/api/sequencer";
import type { CreationOption } from "../catalog/creation-dialog";
import { LedsBandElement } from "./elements/main/leds-band-element";
import {
  DeviceFixtureElement,
  OpticalFixtureElement,
  ProfileFixtureElement,
  ScenicRoomElement,
  VideoPanelElement,
  type Scenery,
} from "./elements/main/fixture-elements";
import { LedCountField } from "./editor/leds-band-editor";

export type RoomSceneElement =
  | LedsBandElement
  | OpticalFixtureElement
  | DeviceFixtureElement
  | VideoPanelElement
  | ScenicRoomElement
  | ProfileFixtureElement;

type ElementOption = CreationOption & {
  description: string;
  Fields?: ComponentType;
  add: (room: ShowRoom, name: string, fields: FormData) => ShowRoom;
};

type WithoutIdentity<T> = T extends ShowFixture ? Omit<T, "id" | "name"> : never;

const id = (prefix: string) => `${prefix}:${crypto.randomUUID()}`;

function fixtureOption(
  type: ShowFixture["kind"],
  title: string,
  description: string,
  create: (fields: FormData, index: number) => WithoutIdentity<ShowFixture>,
  Fields?: ComponentType,
): ElementOption {
  return {
    type,
    title,
    description,
    category: "lighting",
    Fields,
    add: (room, name, fields) => ({
      ...room,
      fixtures: [
        ...room.fixtures,
        {
          ...create(fields, room.fixtures.length),
          id: id("room-fixture"),
          name,
        },
      ],
    }),
  };
}

function scenicOption(
  kind: Scenery["kind"],
  title: string,
  size: Scenery["size"],
  position: Scenery["position"],
): ElementOption {
  return {
    type: kind,
    title,
    category: "scenery",
    description: "Set its placement and dimensions in the room.",
    add: (room, name) => ({
      ...room,
      scenery: [
        ...room.scenery,
        { kind, name, id: id("scenery"), size, position, rotation: [0, 0, 0], rotationSpeed: 0 },
      ],
    }),
  };
}

export const roomElementOptions = [
  fixtureOption(
    "leds_band",
    "LED band",
    "A row of individually controlled LEDs.",
    (fields, index) => ({
      kind: "leds_band",
      numberPoints: Number(fields.get("count")),
      position: [0, 1.6 + index * 0.6, -5],
      angle: 0,
      length: 10,
      roll: 0,
    }),
    LedCountField,
  ),
  fixtureOption("led_video_panel", "LED video panel", "Display a streamed RGB image.", () => ({
    kind: "led_video_panel",
    position: [0, 2.8, -8],
    rotation: [0, 0, 0],
    size: [2, 1, 0.08],
    rows: 16,
    columns: 16,
  })),
  scenicOption("tent", "Festival tent", [18, 7.4, 20], [0, 0, -1]),
  scenicOption("stage_deck", "Stage deck", [12, 0.7, 4], [0, 0.35, -7]),
  scenicOption("dj_booth", "DJ booth", [5, 1.1, 0.9], [0, 1.25, -5.8]),
  scenicOption("truss", "Truss", [12, 0.4, 0.4], [0, 5.4, -7]),
  scenicOption("pa_tower", "PA tower", [1.15, 6, 0.9], [6.8, 0, -4.8]),
  scenicOption("round_stage", "Round stage", [10, 0.8, 10], [0, 0.4, 0]),
  scenicOption("lighting_spire", "Lighting spire", [3, 10, 3], [0, 5, 0]),
  scenicOption("rotating_booth", "Rotating DJ booth", [4, 1.1, 4], [0, 1.35, 0]),
];

export function roomSceneElements(room: ShowRoom | undefined): RoomSceneElement[] {
  if (!room) return [];
  const fixtures = room.fixtures.map((fixture) => {
    switch (fixture.kind) {
      case "gdtf":
        return new ProfileFixtureElement(room.id, fixture);
      case "leds_band":
        return LedsBandElement.fromFixture(room.id, fixture);
      case "led_video_panel":
        return new VideoPanelElement(room.id, fixture);
      case "strobe":
      case "hazer":
      case "elation_sol_i_blinder":
        return new DeviceFixtureElement(room.id, fixture);
      default:
        return new OpticalFixtureElement(room.id, fixture);
    }
  });
  return [...fixtures, ...room.scenery.map((item) => new ScenicRoomElement(room.id, item))];
}
