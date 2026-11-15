import { Navigate, useLocation } from "react-router";
import { SequencerProvider } from "./sequencer-provider";
import { SequencerLayout } from "./sequencer-layout";

export default function SequencerPage() {
  const { hash } = useLocation();
  if (!hash) return <Navigate to="/player#default" replace />;
  const roomId = decodeURIComponent(hash.slice(1));
  return (
    <SequencerProvider key={roomId} roomId={roomId}>
      <SequencerLayout />
    </SequencerProvider>
  );
}
