import type { ReactNode } from "react";
import { useRoom } from "../room-context";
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
  const { elements } = useRoom();
  if (elements.length > 12) {
    return (
      <li className="rounded-lg border border-border bg-card p-2.5" data-room-element={element.id}>
        <details>
          <summary className="cursor-pointer text-xs font-medium">
            <h3 className="inline">{title}</h3>
          </summary>
          <div className="mt-3 space-y-3">{children}</div>
        </details>
      </li>
    );
  }
  return (
    <li className="space-y-3 rounded-lg border border-border bg-card p-3" data-room-element={element.id}>
      <h3 className="text-xs font-medium break-words">{title}</h3>
      {children}
    </li>
  );
}
