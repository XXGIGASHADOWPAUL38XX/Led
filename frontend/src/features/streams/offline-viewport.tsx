import type { useOfflineViewport } from "./use-offline-viewport";

export function OfflineViewportScroll({
  title,
  viewport,
}: {
  title: string;
  viewport: ReturnType<typeof useOfflineViewport>;
}) {
  if (!viewport.interactive || viewport.lastStart === 0) return null;
  return (
    <div className="px-3 pb-2">
      <input
        type="range"
        min={0}
        max={viewport.lastStart}
        step={1}
        value={viewport.first}
        className="w-full accent-primary"
        aria-label={`Scroll ${title}`}
        onChange={(event) => viewport.scrollTo(event.currentTarget.valueAsNumber)}
        onBlur={viewport.resume}
      />
    </div>
  );
}
