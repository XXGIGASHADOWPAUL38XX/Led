import { Link } from "react-router";
import { LiveWorkspace } from "./live-workspace";

export default function WorkspacePage() {
  return (
    <main className="flex min-h-screen flex-col">
      <h1 className="sr-only">Node workspace</h1>
      <LiveWorkspace />
      <footer className="flex flex-wrap justify-between gap-3 border-t border-border px-6 py-4 text-xs text-muted-foreground">
        <span>Drag the node header to move it · Focus the header and use arrow keys</span>
        <Link
          to="/player"
          className="rounded text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Show editor
        </Link>
        <Link
          to="/room#default"
          className="rounded text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Room preview
        </Link>
      </footer>
    </main>
  );
}
