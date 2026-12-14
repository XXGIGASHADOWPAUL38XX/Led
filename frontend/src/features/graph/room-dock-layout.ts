import type { NodeDescriptor } from "@/api/protocol";

export type DockSide = "left" | "right";
const CARD_WIDTH = 288;
export const DOCK_PADDING = 10;
export const DOCK_CLOSED_WIDTH = 30;
export const DOCK_HEADER = 30;
export const DOCK_GAP = 12;
export const dockScale = (side: DockSide, collapsed: boolean) => (collapsed ? 0.6 : side === "left" ? 0.528 : 0.6);
export const dockCardWidth = (collapsed: boolean) => (collapsed ? 32 : CARD_WIDTH);
export const dockWidth = (side: DockSide, collapsed: boolean) =>
  collapsed ? DOCK_CLOSED_WIDTH : dockCardWidth(false) * dockScale(side, false) + 2 * DOCK_PADDING;
export const compactNodeHeight = (node: NodeDescriptor) =>
  Math.max(1, ...["in", "out"].map((direction) => node.ports.filter((port) => port.direction === direction).length)) *
  24;

export function dockLayout(
  side: DockSide,
  nodes: readonly NodeDescriptor[],
  collapsed: boolean,
  heights: Readonly<Record<string, number>>,
  scroll: number,
  viewportHeight: number,
) {
  const entries = nodes.map((node) => ({
    node,
    height: (collapsed ? compactNodeHeight(node) : (heights[node.id] ?? 280)) * dockScale(side, collapsed),
  }));
  const total = entries.reduce((sum, entry) => sum + entry.height + DOCK_GAP, DOCK_HEADER);
  const maxScroll = Math.max(0, total - viewportHeight);
  let top = DOCK_HEADER - Math.min(scroll, maxScroll);
  return {
    maxScroll,
    entries: entries.map((entry) => {
      const placed = { ...entry, top };
      top += entry.height + DOCK_GAP;
      return placed;
    }),
  };
}
