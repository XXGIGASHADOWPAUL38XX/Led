import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import type { DockSide } from "./room-dock-layout";

export function RoomDockPanel({
  side,
  width,
  collapsed,
  toggle,
  scroll,
}: {
  side: DockSide;
  width: number;
  collapsed: boolean;
  toggle: () => void;
  scroll: (delta: number) => void;
}) {
  const title = side === "left" ? "Room sources" : "Room materials";
  const leftChevron = side === "left" ? !collapsed : collapsed;
  return (
    <aside
      aria-label={title}
      data-room-dock={side}
      data-collapsed={collapsed}
      style={{ width }}
      className={cn(
        "pointer-events-none absolute inset-y-0 z-20 border-border",
        side === "left" ? "left-0 border-r border-dashed" : "right-0 border-l border-dashed",
      )}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          scroll(event.key === "ArrowDown" ? 60 : -60);
        }
      }}
    >
      {!collapsed && (
        <div className="absolute inset-x-0 top-0 h-6 bg-card px-2.5 py-1 text-2xs font-medium text-muted-foreground">
          {title}
        </div>
      )}
      <IconButton
        label={`${collapsed ? "Expand" : "Collapse"} ${title.toLowerCase()}`}
        aria-expanded={!collapsed}
        onClick={toggle}
        className={cn(
          "pointer-events-auto absolute top-1/2 h-8 w-5 -translate-y-1/2 rounded border border-border bg-card shadow",
          side === "left" ? "-right-2.5" : "-left-2.5",
        )}
      >
        {leftChevron ? <ChevronLeft /> : <ChevronRight />}
      </IconButton>
    </aside>
  );
}
