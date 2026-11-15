import type { ReactNode } from "react";
import type { RoomElement } from "../elements/main/room-element";

export function RoomElementEditor({
  element,
  title,
  children,
}: {
  element: RoomElement;
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="space-y-3 rounded-lg border border-border bg-card p-3" data-room-element={element.id}>
      <h3 className="text-xs font-medium break-words">{title}</h3>
      {children}
    </li>
  );
}
