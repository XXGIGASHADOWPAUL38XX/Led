import { createContext } from "react";
import type { components } from "@/api/schema";

export type TrackWaveform = components["schemas"]["TrackWaveform"];
export const OfflineTrackWaveformContext = createContext<{
  waveform?: TrackWaveform;
  loading: boolean;
  error?: string;
}>({ loading: false });

export type OfflinePortData = Record<string, Record<string, unknown>>;
export const OfflinePortDataContext = createContext<OfflinePortData>({});
export type OfflineFramePreview = { value: unknown; count: number; stride: number };
export type OfflineFrameData = Record<string, Record<string, OfflineFramePreview>>;
export const OfflineFrameDataContext = createContext<OfflineFrameData>({});
export type OfflineSegmentData = Record<string, OfflineFramePreview & { boundaries: unknown }>;
export const OfflineSegmentDataContext = createContext<OfflineSegmentData>({});
export type PlaybackTiming = components["schemas"]["UniformPortTiming"] | components["schemas"]["IndexedPortTiming"];
export type OfflineViewTiming = Record<string, Record<string, PlaybackTiming>>;

export type TrackClock = {
  subscribe: (listener: () => void) => () => void;
  position: () => number | null;
};

export const OfflineTimelineContext = createContext<{
  clock?: TrackClock;
  timing: OfflineViewTiming;
} | null>(null);
