import { Navigate, useLocation } from "react-router";
import { playerContext } from "@/api/node-document";
import { SequencerProvider } from "./sequencer-provider";
import { SequencerLayout } from "./sequencer-layout";

export default function SequencerPage() {
  const { hash, search } = useLocation();
  if (!hash) return <Navigate to="/player#default" replace />;
  const roomId = decodeURIComponent(hash.slice(1));
  const playerId = playerContext(search).playerId ?? null;
  return (
    <SequencerProvider key={JSON.stringify([roomId, playerId])} roomId={roomId} playerId={playerId}>
      <SequencerLayout />
    </SequencerProvider>
  );
}
