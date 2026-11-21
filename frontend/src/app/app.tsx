import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router";

const WorkspacePage = lazy(() => import("@/features/graph/workspace-page"));
const SequencerPage = lazy(() => import("@/features/sequencer/sequencer-page"));
const RoomPage = lazy(() => import("@/features/room/room-page"));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <p role="status" className="p-6 text-sm text-muted-foreground">
            Loading view…
          </p>
        }
      >
        <Routes>
          <Route path="/" element={<Navigate to="/player" replace />} />
          <Route path="/node" element={<WorkspacePage />} />
          <Route path="/player" element={<SequencerPage />} />
          <Route path="/sequencer" element={<SequencerPage />} />
          <Route path="/room" element={<RoomPage />} />
          <Route
            path="*"
            element={
              <main className="space-y-4 p-6">
                <h1>Page not found</h1>
                <Link to="/player" className="text-primary">
                  Back to workspace
                </Link>
              </main>
            }
          />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
