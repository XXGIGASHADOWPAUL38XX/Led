import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { Node, Viewport } from "@xyflow/react";
import type { GraphNode, NodeDescriptor } from "@/api/protocol";
import { DOCK_PADDING, dockCardWidth, dockLayout, dockScale, dockWidth, type DockSide } from "./room-dock-layout";
import type { RoomDockData } from "./room-dock-node";

export type WorkspaceNodeData = { dock?: RoomDockData; mapSize?: { width: number; height: number } };

/** Dock positions are a viewport projection, never authored graph coordinates. */
export function useRoomDocks(
  wrapper: RefObject<HTMLDivElement | null>,
  descriptors: readonly NodeDescriptor[],
  specifications: readonly GraphNode[],
  nodes: Node[],
  viewport: Viewport,
) {
  const [size, setSize] = useState({ width: 1000, height: 600 });
  const [collapsed, setCollapsed] = useState({ left: false, right: false });
  const [scroll, setScroll] = useState({ left: 0, right: 0 });
  const [heights, setHeights] = useState<Record<string, number>>({});
  const { sides, hiddenIds } = useMemo(() => {
    const grouped = new Set<string>();
    for (const { type, parameters } of specifications) {
      if (type !== "FixtureGroup" || !Array.isArray(parameters.members)) continue;
      for (const id of parameters.members) grouped.add(id);
    }
    const right = descriptors.filter((node) => node.workspaceSide === "right");
    return {
      sides: {
        left: descriptors.filter((node) => node.workspaceSide === "left"),
        right: right.filter((node) => !grouped.has(node.id)),
      },
      hiddenIds: new Set(right.filter((node) => grouped.has(node.id)).map((node) => node.id)),
    };
  }, [descriptors, specifications]);
  const leftWidth = sides.left.length ? dockWidth("left", collapsed.left) : 0;
  const rightWidth = sides.right.length ? dockWidth("right", collapsed.right) : 0;
  const left = useMemo(
    () => dockLayout("left", sides.left, collapsed.left, heights, scroll.left, size.height),
    [sides.left, collapsed.left, heights, scroll.left, size.height],
  );
  const right = useMemo(
    () => dockLayout("right", sides.right, collapsed.right, heights, scroll.right, size.height),
    [sides.right, collapsed.right, heights, scroll.right, size.height],
  );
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
      setScroll((value) => {
        const next = Math.max(0, Math.min(side === "left" ? left.maxScroll : right.maxScroll, value[side] + delta));
        return next === value[side] ? value : { ...value, [side]: next };
      }),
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
  const placed = useMemo(
    () =>
      new Map<string, { side: DockSide; top: number; height: number }>([
        ...left.entries.map((entry) => [entry.node.id, { ...entry, side: "left" as const }] as const),
        ...right.entries.map((entry) => [entry.node.id, { ...entry, side: "right" as const }] as const),
      ]),
    [left, right],
  );
  const ids = useMemo(() => new Set([...data.keys(), ...hiddenIds]), [data, hiddenIds]);
  const visibleNodes = useMemo(() => nodes.filter((node) => !hiddenIds.has(node.id)), [nodes, hiddenIds]);
  const projected: Node<WorkspaceNodeData>[] = data.size
    ? visibleNodes.map((node) => {
        const dock = placed.get(node.id);
        if (!dock) return node;
        const compact = collapsed[dock.side],
          width = dockCardWidth(compact) * dockScale(dock.side, compact);
        const screenX = (dock.side === "left" ? 0 : size.width - rightWidth) + (compact ? 5 : DOCK_PADDING);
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
      })
    : visibleNodes;
  return {
    nodes: projected,
    leftWidth,
    rightWidth,
    collapsed,
    scrollSide,
    ids,
    hiddenIds,
    size,
    toggle: (side: DockSide) => setCollapsed((value) => ({ ...value, [side]: !value[side] })),
  };
}
