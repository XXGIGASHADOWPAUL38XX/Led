import { useEffect } from "react";
import { useSequencer } from "../sequencer-context";

/** Drive only the playhead/timecode DOM; playback frames do not render the timeline tree. */
export function usePlaybackClock(draw: (position: number) => void) {
  const store = useSequencer();
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      draw(store.position());
      if (store.transport?.playing && !document.hidden) frame = requestAnimationFrame(update);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const off = store.subscribe("transport", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      off();
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [store, draw]);
}
