import { useState } from "react";
import { Link } from "react-router";
import type { ShowProject } from "@/api/sequencer";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { SelectElement } from "@/features/nodes/elements";
import { earlierOutputs } from "@/features/nodes/stage-editor/earlier-outputs";
import { StageSource } from "@/features/nodes/stage-editor/stage-source";
import { useOfflineExports } from "@/features/offline/use-offline-exports";
import { useSequencer, useShowProject, useShowStatus, useShowTransport } from "@/features/sequencer/sequencer-context";

type Stage = NonNullable<ShowProject["offlineStages"]>[number];
const sourceKey = (stageId: string, resultName: string) => JSON.stringify([stageId, resultName]);

function AnalysisStatus({ count }: { count: number }) {
  const transport = useShowTransport();
  const states = Object.values(transport?.offlineTracks ?? {});
  const ready = states.filter(({ state }) => state === "ready").length;
  const failed = states.filter(({ state }) => state === "error");
  if (transport?.offlineError) {
    return (
      <p role="status" className="text-muted-foreground">
        {transport.offlineError}
      </p>
    );
  }
  if (!count) return null;
  return (
    <div className="text-foreground/55">
      <p className="tabular-nums">
        {ready} / {count} analyzed
      </p>
      {failed.length > 0 && (
        <p role="alert" className="text-destructive">
          {failed.length} failed · {failed[0].error}
        </p>
      )}
    </div>
  );
}

export function OfflinePipelinePanel() {
  const store = useSequencer();
  const project = useShowProject();
  const { disabled } = useShowStatus();
  const library = useOfflineExports();
  const [search, setSearch] = useState("");
  const stages = project?.offlineStages ?? [];
  const exports = library.data ?? [];
  const byTemplate = new Map(exports.map((entry) => [entry.id, entry]));
  const available = exports
    .filter(
      ({ id, metadata }) =>
        !stages.some((stage) => stage.templateId === id) &&
        metadata.name.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .map(({ id, metadata }) => ({ value: id, label: metadata.name }));
  const save = (next: Stage[]) => {
    if (project) void store.save({ ...project, offlineStages: next });
  };

  return (
    <aside
      aria-label="Offline pipeline"
      className="min-h-0 min-w-0 overflow-y-auto border-r border-white/[0.08] bg-card/55 p-3 text-xs"
    >
      <div className="mb-3 space-y-1 px-1">
        <h2 className="font-semibold">Offline pipeline</h2>
        {stages.length > 0 && <AnalysisStatus count={project?.tracks.length ?? 0} />}
        {library.error && (
          <p role="alert" className="text-destructive">
            {library.error.message}
          </p>
        )}
      </div>
      <div className="space-y-2">
        {stages.map((stage, index) => {
          const entry = byTemplate.get(stage.templateId);
          const sources = earlierOutputs(stages, index, (previous) => {
            const source = byTemplate.get(previous.templateId);
            return (source?.results ?? []).map((resultName) => ({
              value: sourceKey(previous.id, resultName),
              label: `${source?.metadata.name ?? previous.templateId} · ${resultName}`,
              binding: { stageId: previous.id, resultName },
            }));
          });
          const hasDependents = stages.some((other) =>
            Object.values(other.inputs).some(({ stageId }) => stageId === stage.id),
          );
          return (
            <details key={stage.id} className="rounded-lg border border-border bg-card/65">
              <summary className="cursor-pointer rounded-lg px-2.5 py-2 text-foreground/80 hover:bg-white/5 hover:text-foreground">
                {entry?.metadata.name ?? stage.templateId}
              </summary>
              <div className="space-y-2 border-t border-border p-2">
                {(entry?.inputs ?? []).map((input) => {
                  const binding = stage.inputs[input];
                  const value = binding ? sourceKey(binding.stageId, binding.resultName) : "";
                  return (
                    <StageSource
                      key={input}
                      label={input}
                      value={sources.some((source) => source.value === value) ? value : ""}
                      options={binding ? [...sources, { value: "disconnect", label: "Disconnect" }] : sources}
                      placeholder={value ? "Output unavailable" : "Choose an earlier output"}
                      disabled={disabled}
                      onValueChange={(selected) => {
                        const source = sources.find((option) => option.value === selected);
                        if (!source && selected !== "disconnect") return;
                        const inputs = { ...stage.inputs };
                        if (source) inputs[input] = source.binding;
                        else delete inputs[input];
                        save(stages.map((item) => (item.id === stage.id ? { ...item, inputs } : item)));
                      }}
                    />
                  );
                })}
                {entry && entry.results.length > 0 && (
                  <p className="break-words text-muted-foreground">{entry.results.join(" · ")}</p>
                )}
                {entry && index === stages.length - 1 && (
                  <p className="break-words text-muted-foreground">
                    {entry.results.includes("Frame RGB")
                      ? "Player track colors"
                      : entry.streamResults.length
                        ? `Stream Player outputs · ${entry.streamResults.join(" · ")}`
                        : "No Stream Player outputs enabled"}
                  </p>
                )}
                {entry && (
                  <Link
                    className="mr-2 text-primary hover:underline"
                    to={`/node/offline#${encodeURIComponent(entry.metadata.name)}`}
                  >
                    Open template
                  </Link>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={disabled || hasDependents}
                  title={hasDependents ? "Change the source of dependent stages first" : undefined}
                  onClick={() => save(stages.filter(({ id }) => id !== stage.id))}
                >
                  Remove stage
                </Button>
              </div>
            </details>
          );
        })}
        <SearchInput
          aria-label="Search offline templates"
          placeholder="Search offline templates…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <SelectElement
          label="Add stage"
          value=""
          options={available}
          disabled={disabled || !available.length}
          onValueChange={(templateId) => {
            save([...stages, { id: crypto.randomUUID(), templateId, inputs: {} }]);
            setSearch("");
          }}
        />
      </div>
    </aside>
  );
}
