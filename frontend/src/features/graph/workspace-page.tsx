import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useNodeDocument } from "@/api/hooks";
import { nodeDocumentKey, nodeTemplateUrl, type NodeTemplateOrigin } from "@/api/node-document";
import { LiveWorkspace } from "./live-workspace";

export default function WorkspacePage() {
  const backend = useBackend(),
    status = useBackendStatus(),
    document = useNodeDocument();
  const location = useLocation(),
    navigate = useNavigate();
  const [result, setResult] = useState<{ key: string; error: string } | null>(null);
  const name = location.hash ? decodeURIComponent(location.hash.slice(1)) : "";
  const origin = (location.state as { nodeTemplate?: NodeTemplateOrigin } | null)?.nodeTemplate;
  const key = nodeDocumentKey(name, origin);
  useEffect(() => {
    if (!name || status.connection !== "connected") return;
    let active = true;
    void backend.nodeDocuments
      .open(name, origin)
      .then((document) => {
        if (active) setResult({ key, error: "" });
        if (active && document.metadata.name !== name)
          navigate(nodeTemplateUrl(document.metadata.name), { replace: true, state: location.state });
      })
      .catch((error: Error) => {
        if (active && error.name !== "AbortError") setResult({ key, error: error.message });
      });
    return () => {
      active = false;
      backend.nodeDocuments.cancel(key);
    };
  }, [backend, key, name, origin, status.connection, navigate, location.state]);

  const error = result?.key === key ? result.error : "";
  const loading = !!name && document?.key !== key && result?.key !== key;
  if (!name && document)
    return <Navigate to={nodeTemplateUrl(document.metadata.name)} replace state={{ nodeTemplate: document.origin }} />;
  return (
    <main className="flex min-h-screen flex-col">
      <h1 className="px-6 pt-6 text-sm font-semibold">{name || document?.metadata.name || "Node workspace"}</h1>
      {loading && (
        <p role="status" className="px-6 py-2 text-xs text-muted-foreground">
          Loading node template…
        </p>
      )}
      {error ? (
        <p role="alert" className="text-destructive px-6 py-2 text-xs">
          {error}
        </p>
      ) : (
        !loading && <LiveWorkspace />
      )}
      <footer className="flex flex-wrap justify-between gap-3 border-t border-border px-6 py-4 text-xs text-muted-foreground">
        <span>Drag the node header to move it · Focus the header and use arrow keys</span>
        <Link
          to={`/player#${encodeURIComponent(document?.metadata.roomId ?? "default")}`}
          className="rounded text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Show editor
        </Link>
        <Link
          to={`/room#${encodeURIComponent(document?.metadata.roomId ?? "default")}`}
          className="rounded text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Room preview
        </Link>
      </footer>
    </main>
  );
}
