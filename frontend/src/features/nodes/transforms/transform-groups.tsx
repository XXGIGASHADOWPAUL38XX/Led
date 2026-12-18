import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { GraphNode, NodeDescriptor } from "@/api/protocol";
import { Terminal } from "../../graph/terminal";
import { PortView } from "../../streams/port-view";
import { TextElement } from "../elements";
import { earlierOutputs } from "../stage-editor/earlier-outputs";
import { StageSource } from "../stage-editor/stage-source";
import { TransformStepsEditor } from "./output-transforms";

export type TransformGroups = NonNullable<GraphNode["transformGroups"]>;
export type TransformSettings = Pick<GraphNode, "transforms" | "transformGroups">;
type Group = TransformGroups[number];
type Port = NodeDescriptor["ports"][number];

function GroupEditor({
  node,
  authoring,
  group,
  ports,
  output,
  pending,
  hasDependents,
  submit,
}: {
  node: NodeDescriptor;
  authoring: boolean;
  group: Group;
  ports: readonly Port[];
  output?: Port;
  pending: boolean;
  hasDependents: boolean;
  submit: (group: Group | null) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(authoring);
  const [draft, setDraft] = useState<Group | null>(null);
  const current = draft ?? group;
  const source = ports.find(({ name }) => name === current.source);
  const shape = (current.source === group.source ? output?.shape : undefined) ?? source?.shape ?? [];

  async function save(next: Group | null) {
    if (await submit(next)) setDraft(null);
  }

  const editor = (toggle?: ReactNode) => (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer px-2 py-2">
        {toggle && <span className="float-right -my-1 ml-1">{toggle}</span>}
        {group.name}
        {output && <span className="float-right font-mono text-muted-foreground">{output.shape.join(" × ")}</span>}
      </summary>
      <div className="space-y-2 border-t border-border p-2" aria-label="Transform group settings">
        <TextElement
          label="Name"
          value={current.name}
          disabled={pending}
          onValueChange={(name) => setDraft({ ...current, name })}
        />
        <StageSource
          label="Source"
          value={source?.name ?? ""}
          disabled={pending}
          options={ports.map(({ name, displayName }) => ({ label: displayName ?? name, value: name }))}
          onValueChange={(source) => setDraft({ ...current, source })}
        />
        <TransformStepsEditor
          chain={current.steps}
          shape={shape}
          pending={pending}
          microphoneInput={node.microphoneInput ?? false}
          change={(steps) => setDraft({ ...current, steps })}
          preview={output && !draft ? { node, port: output.name } : undefined}
        />
        <div className="flex items-center justify-between gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={pending || hasDependents}
            title={hasDependents ? "Change the source of groups that use this output before removing it" : undefined}
            onClick={() => void save(null)}
          >
            {authoring ? "Cancel" : "Remove group"}
          </Button>
          {(authoring || draft) && (
            <Button
              size="sm"
              loading={pending}
              disabled={!current.name.trim() || !source}
              onClick={(event) => {
                if (!event.currentTarget.closest("details")?.querySelector('[aria-invalid="true"]'))
                  void save({ ...current, name: current.name.trim() });
              }}
            >
              {authoring ? "Create group" : "Apply"}
            </Button>
          )}
        </div>
      </div>
    </details>
  );
  return (
    <section className="nodrag nopan relative rounded-md border border-border text-2xs">
      {output && (
        <Terminal
          endpoint={{ nodeId: node.id, element: output.name }}
          direction="output"
          displayName={group.name}
          className="absolute top-3.5 -right-4"
        />
      )}
      {output ? <PortView node={node} port={output} header={editor} /> : editor()}
    </section>
  );
}

export function TransformGroupEditor({
  node,
  save,
}: {
  node: NodeDescriptor;
  save: (groups: TransformGroups) => Promise<unknown>;
}) {
  const ports = node.ports.filter(({ transformable }) => transformable);
  const outputs = new Map(node.ports.map((port) => [port.name, port]));
  const groups = node.transformGroups ?? [];
  const [draft, setDraft] = useState<Group | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!ports.length && !groups.length) return null;

  async function update(id: string, next: Group | null) {
    if (draft?.id === id && !next) {
      setDraft(null);
      setError("");
      return true;
    }
    const updated =
      next && draft?.id === id
        ? [...groups, next]
        : groups.flatMap((group) => (group.id === id ? (next ? [next] : []) : [group]));
    setPending(true);
    setError("");
    try {
      if ((await save(updated)) === undefined) {
        setError("Could not save group. Check its source, steps, and output connections.");
        return false;
      }
      if (draft?.id === id) setDraft(null);
      return true;
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      {[...groups, ...(draft && !groups.some((group) => group.id === draft.id) ? [draft] : [])].map((group, index) => (
        <GroupEditor
          key={group.id}
          node={node}
          group={group}
          authoring={group === draft}
          ports={[...ports, ...earlierOutputs(groups, index, ({ id }) => outputs.get(id) ?? [])]}
          output={outputs.get(group.id)}
          pending={pending}
          hasDependents={groups.some(({ source }) => source === group.id)}
          submit={(next) => update(group.id, next)}
        />
      ))}
      {!draft && ports.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="nodrag nopan text-2xs"
          disabled={pending || groups.length >= 32}
          onClick={() => {
            setError("");
            setDraft({
              id: `transform:${crypto.randomUUID()}`,
              name: "Transform group",
              source: ports[0].name,
              steps: [],
            });
          }}
        >
          + Transform group
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive text-2xs">
          {error}
        </p>
      )}
    </div>
  );
}
