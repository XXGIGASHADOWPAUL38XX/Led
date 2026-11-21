import { createContext } from "react";
import type { Endpoint } from "@/api/protocol";

/** Port state shared with every Terminal inside the canvas; keys come from terminalKey(). */
export const WorkspaceContext = createContext<{
  compatible: ReadonlySet<string> | null;
  origin: string | null;
  linked: ReadonlySet<string>;
  selectPort: (key: string, extend: boolean) => void;
  disconnect: (key: string) => void;
  resolveEndpoint?: (endpoint: Endpoint, flowId: string) => Endpoint;
} | null>(null);
