import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { Node, Viewport } from "@xyflow/react";
import type { NodeDescriptor } from "@/api/protocol";
import { DOCK_PADDING, dockCardWidth, dockLayout, dockScale, dockWidth, type DockSide } from "./room-dock-layout";
import type { RoomDockData } from "./room-dock-node";

export type WorkspaceNodeData = { dock?: RoomDockData };

/** Dock positions are a viewport projection, never authored graph coordinates. */
export function useRoomDocks(
  wrapper: RefObject<HTMLDivElement | null>,
  descriptors: readonly NodeDescriptor[],
  nodes: Node[],
  viewport: Viewport,
) {
  const [size, setSize] = useState({ width: 1000, height: 600 });
  const [collapsed, setCollapsed] = useState({ left: false, right: false });
  const [scroll, setScroll] = useState({ left: 0, right: 0 });
  const [heights, setHeights] = useState<Record<string, number>>({});
  const { sides, hiddenIds } = useMemo(() => {
    const right = descriptors.filter((node) => node.workspaceSide === "right");
    const groups = right.filter((node) => node.type === "FixtureGroup");
    return {
      sides: {
        left: descriptors.filter((node) => node.workspaceSide === "left"),
        right: groups.length ? groups : right,
      },
      hiddenIds: new Set(
        groups.length ? right.filter((node) => node.type !== "FixtureGroup").map((node) => node.id) : [],
      ),
    };
  }, [descriptors]);
  const leftWidth = sides.left.length ? dockWidth("left", collapsed.left) : 0;
  const rightWidth = sides.right.length ? dockWidth("right", collapsed.right) : 0;
  const left = dockLayout("left", sides.left, collapsed.left, heights, scroll.left, size.height);
  const right = dockLayout("right", sides.right, collapsed.right, heights, scroll.right, size.height);
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [wrapper]);
  const onHeight = useCallback(
    (id: string, height: number) =>
      setHeights((current) => (current[id] === height ? current : { ...current, [id]: height })),
    [],
  );
  const scrollSide = useCallback(
    (side: DockSide, delta: number) =>
      setScroll((value) => ({
        ...value,
        [side]: Math.max(0, Math.min(side === "left" ? left.maxScroll : right.maxScroll, value[side] + delta)),
      })),
    [left.maxScroll, right.maxScroll],
  );
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      const x = event.clientX - element.getBoundingClientRect().left;
      const side = leftWidth && x < leftWidth ? "left" : rightWidth && x > size.width - rightWidth ? "right" : null;
      if (!side) return;
      event.preventDefault();
      event.stopPropagation();
      scrollSide(side, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1));
    };
    element.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => element.removeEventListener("wheel", wheel, true);
  }, [wrapper, leftWidth, rightWidth, size.width, size.height, scrollSide]);
  const data = useMemo(
    () =>
      new Map<string, WorkspaceNodeData>([
        ...sides.left.map(
          (node) => [node.id, { dock: { side: "left", collapsed: collapsed.left, onHeight } }] as const,
        ),
        ...sides.right.map(
          (node) => [node.id, { dock: { side: "right", collapsed: collapsed.right, onHeight } }] as const,
        ),
      ]),
    [sides, collapsed, onHeight],
  );
  const placed = new Map<string, { side: DockSide; top: number; height: number }>([
    ...left.entries.map((entry) => [entry.node.id, { ...entry, side: "left" as const }] as const),
    ...right.entries.map((entry) => [entry.node.id, { ...entry, side: "right" as const }] as const),
  ]);
  const positions = new Map(nodes.map(({ id, position }) => [id, position]));
  const projected: Node<WorkspaceNodeData>[] = nodes
    .filter((node) => !hiddenIds.has(node.id))
    .map((node) => {
      const dock = placed.get(node.id);
      if (!dock) {
        const parentX = node.parentId ? (positions.get(node.parentId)?.x ?? 0) : 0;
        const screenLeft = (node.position.x + parentX) * viewport.zoom + viewport.x;
        const width = (Number(node.style?.width) || node.measured?.width || 288) * viewport.zoom;
        const clippedLeft = Math.max(-16, (leftWidth - screenLeft) / viewport.zoom);
        const clippedRight = Math.max(-16, (screenLeft + width - (size.width - rightWidth)) / viewport.zoom);
        return {
          ...node,
          data: {},
          style:
            leftWidth || rightWidth
              ? { ...node.style, clipPath: `inset(-16px ${clippedRight}px -16px ${clippedLeft}px)` }
              : node.style,
        };
      }
      const compact = collapsed[dock.side],
        width = dockCardWidth(compact) * dockScale(dock.side, compact);
      const screenX = (dock.side === "left" ? 0 : size.width - rightWidth) + (compact ? 8 : DOCK_PADDING);
      return {
        ...node,
        data: data.get(node.id)!,
        draggable: false,
        selectable: false,
        focusable: false,
        selected: false,
        zIndex: 1000,
        position: { x: (screenX - viewport.x) / viewport.zoom, y: (dock.top - viewport.y) / viewport.zoom },
        style: { width: width / viewport.zoom, height: dock.height / viewport.zoom },
      };
    });
  return {
    nodes: projected,
    leftWidth,
    rightWidth,
    collapsed,
    scrollSide,
    ids: new Set([...placed.keys(), ...hiddenIds]),
    hiddenIds,
    toggle: (side: DockSide) => setCollapsed((value) => ({ ...value, [side]: !value[side] })),
  };
}
