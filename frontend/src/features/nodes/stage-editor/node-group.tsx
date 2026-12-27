import type { ReactNode } from "react";

export function NodeGroupPanel({ children }: { children: ReactNode }) {
  return <section className="nodrag nopan relative rounded-md border border-border text-2xs">{children}</section>;
}

export function NodeGroupDetails({
  name,
  open,
  onToggle,
  trailing,
  children,
}: {
  name: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details open={open} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary className="cursor-pointer px-2 py-2">
        {trailing}
        {name}
      </summary>
      <div className="space-y-2 border-t border-border p-2">{children}</div>
    </details>
  );
}
