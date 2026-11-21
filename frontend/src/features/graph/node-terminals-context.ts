import { createContext } from "react";

/** Hidden cards keep their live views mounted while their handles move to the compact rail. */
export const NodeTerminalsContext = createContext(true);
