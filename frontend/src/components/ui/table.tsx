import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Table({
  className,
  containerClassName,
  ...props
}: ComponentProps<"table"> & { containerClassName?: string }) {
  return (
    <div className={cn("overflow-auto rounded-xl border border-border bg-background/50", containerClassName)}>
      <table
        className={cn(
          "w-full border-collapse text-left text-xs [&_tbody_tr+tr]:border-t [&_tbody_tr+tr]:border-border [&_td]:px-4 [&_td]:py-3 [&_th]:border-b [&_th]:border-border [&_th]:bg-card [&_th]:px-4 [&_th]:py-3 [&_th]:font-medium [&_th]:text-muted-foreground",
          className,
        )}
        {...props}
      />
    </div>
  );
}
