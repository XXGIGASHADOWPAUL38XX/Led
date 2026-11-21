import { createContext, type Dispatch, type SetStateAction } from "react";

export type BeamPreview = { id: string; pan: number; tilt: number };

export const BeamPreviewContext = createContext<{
  preview: BeamPreview | null;
  setPreview: Dispatch<SetStateAction<BeamPreview | null>>;
} | null>(null);
