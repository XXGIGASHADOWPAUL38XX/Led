import type { ViewSettings } from "../../api/template";
import type { ViewDefinition } from "../nodes/definition";

export const SERIES_PER_PAGE = 10;

export function portViewMode(
  shape: readonly number[],
  metadata?: ViewDefinition,
  preference?: ViewSettings["mode"],
): { kind: ViewDefinition["kind"]; switchable: boolean; series: number } {
  const [channels, width] = shape;
  const kind =
    metadata?.kind === "color" && (shape.length !== 2 || (width !== 3 && width !== 4)) ? "bars" : metadata?.kind;
  if (kind === "waveform") {
    return { kind, switchable: false, series: shape.length === 2 ? Math.min(channels, 8) : 1 };
  }
  if (kind && kind !== "bars" && kind !== "meter" && kind !== "history") {
    return { kind, switchable: false, series: 1 };
  }
  if (shape.length === 2 && channels === 1 && width > 0) {
    const lines = (preference ?? (width <= SERIES_PER_PAGE ? "lines" : "bars")) === "lines";
    return { kind: lines ? "meter" : "bars", switchable: true, series: lines ? width : 1 };
  }
  if (shape.length === 0 || (shape.length === 1 && channels === 1)) {
    return { kind: "meter", switchable: false, series: 1 };
  }
  if (shape.length === 1 && kind === "meter" && metadata?.series?.length === channels) {
    return { kind, switchable: false, series: channels };
  }
  return { kind: shape.length === 1 && kind === "history" ? kind : "bars", switchable: false, series: 1 };
}
