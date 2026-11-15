import { useRef } from "react";
import { cn } from "@/lib/utils";

export function ResizeHandle({
  orientation,
  label,
  onResize,
  className,
}: {
  orientation: "horizontal" | "vertical";
  label: string;
  onResize: (delta: number) => void;
  className?: string;
}) {
  const previous = useRef<number | null>(null);
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={orientation}
      tabIndex={0}
      className={cn(
        "z-20 touch-none bg-border transition-colors hover:bg-primary/50 focus-visible:bg-primary focus-visible:outline-none",
        orientation === "vertical" ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize",
        className,
      )}
      onPointerDown={(event) => {
        event.preventDefault();
        previous.current = orientation === "vertical" ? event.clientX : event.clientY;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (previous.current === null) return;
        const value = orientation === "vertical" ? event.clientX : event.clientY;
        onResize(value - previous.current);
        previous.current = value;
      }}
      onPointerUp={(event) => {
        previous.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onLostPointerCapture={() => {
        previous.current = null;
      }}
      onPointerCancel={() => {
        previous.current = null;
      }}
      onKeyDown={(event) => {
        const keys = orientation === "vertical" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (keys.includes(event.key)) {
          event.preventDefault();
          onResize(event.key === keys[0] ? -20 : 20);
        }
      }}
    />
  );
}
