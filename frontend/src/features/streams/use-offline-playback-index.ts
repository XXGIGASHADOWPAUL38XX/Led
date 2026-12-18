import { useSyncExternalStore } from "react";
import type { PlaybackTiming, TrackClock } from "./offline-port-data";

const noSubscription = () => () => {};
const noPosition = () => null;

export function playbackIndex(timing: PlaybackTiming, position: number): number | null {
  if (timing.kind !== "indexed") return (position - timing.originMs) / timing.hopMs;
  const { edgesMs } = timing;
  let first = 0;
  let last = edgesMs.length - 1;
  if (last < 1 || position < edgesMs[first] || position >= edgesMs[last]) return null;
  while (last - first > 1) {
    const middle = Math.floor((first + last) / 2);
    if (position < edgesMs[middle]) last = middle;
    else first = middle;
  }
  return first + (position - edgesMs[first]) / (edgesMs[last] - edgesMs[first]);
}

export function useOfflinePlaybackIndex(clock?: TrackClock, timing?: PlaybackTiming) {
  const playback = timing ? clock : undefined;
  const position = useSyncExternalStore(playback?.subscribe ?? noSubscription, playback?.position ?? noPosition);
  return timing && position !== null ? playbackIndex(timing, position) : null;
}
