import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useNodeDocument } from "@/api/hooks";
import { nodeDocumentKey, nodeTemplateUrl, playerContext, type NodeTemplateOrigin } from "@/api/node-document";
import { LiveWorkspace } from "@/features/graph/live-workspace";

export function WorkspacePage({
  templateControls,
  modeLink,
  extraControls,
}: {
  templateControls: ReactNode;
  modeLink: ReactNode;
  extraControls?: ReactNode;
}) {
  const backend = useBackend(),
    status = useBackendStatus(),
    document = useNodeDocument();
  const location = useLocation(),
    navigate = useNavigate();
  const [result, setResult] = useState<{ key: string; error: string } | null>(null);
  const name = location.hash ? decodeURIComponent(location.hash.slice(1)) : "";
  const origin = (location.state as { nodeTemplate?: NodeTemplateOrigin } | null)?.nodeTemplate;
  const context = useMemo(() => playerContext(location.search), [location.search]);
  const key = nodeDocumentKey(name, origin, context);
  useEffect(() => {
    if (!name || status.connection !== "connected") return;
    let active = true;
    void backend.nodeDocuments
      .open(name, origin, undefined, context)
      .then((document) => {
        if (active) setResult({ key, error: "" });
        if (active && document.metadata.name !== name)
          navigate(nodeTemplateUrl(document.metadata.name, backend.workspace, context), {
            replace: true,
            state: location.state,
          });
      })
      .catch((error: Error) => {
        if (active && error.name !== "AbortError") setResult({ key, error: error.message });
      });
    return () => {
      active = false;
      backend.nodeDocuments.cancel(key);
    };
  }, [backend, context, key, name, origin, status.connection, navigate, location.state]);

  const error = result?.key === key ? result.error : "";
  const loading = !!name && document?.key !== key && result?.key !== key;
  if (!name && document)
    return (
      <Navigate
        to={nodeTemplateUrl(document.metadata.name, backend.workspace, document.context)}
        replace
        state={{ nodeTemplate: document.origin }}
      />
    );
  const title =
    name || document?.metadata.name || (backend.workspace === "offline" ? "Offline workspace" : "Node workspace");
  return (
    <main className="flex h-dvh min-h-0 flex-col overflow-hidden">
      {(loading || error) && <h1 className="px-4 py-3 text-sm font-semibold">{title}</h1>}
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
        !loading && (
          <LiveWorkspace
            title={title}
            templateControls={templateControls}
            modeLink={modeLink}
            extraControls={extraControls}
          />
        )
      )}
    </main>
  );
}
