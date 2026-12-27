import { useMemo, useState } from "react";
import { Box3, Vector3 } from "three";
import { useArray } from "@/api/hooks";
import type { ArrayValue, NodeDescriptor } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { CommittedNumberInput } from "@/components/ui/committed-number-input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SpatialEditor, type SpatialPoint } from "@/components/spatial/spatial-editor";
import { SelectElement } from "@/features/nodes/elements/select-element";
import { makeBezier, motionPreviewTargets, motionProfileOutlines, type MotionPaths } from "./motion-path";
import { MotionPathScene } from "./motion-path-scene";
import { sampleTargetProfile, type MotionProfiles } from "./target-profile";
import { TargetProfileControl } from "./target-profile-control";

const pointLabels = ["Start", "Start tangent", "End tangent", "End"];

function pointsFromMatrix(value: ArrayValue | null): SpatialPoint[] {
  if (!value || value.shape.length !== 2 || value.shape[0] !== 3) return [];
  const count = value.shape[1];
  return Array.from({ length: count }, (_, i) => [
    Number(value.data[i]),
    Number(value.data[count + i]),
    Number(value.data[2 * count + i]),
  ]);
}

function MotionEditor({
  node,
  paths,
  profiles,
  onApply,
  disabled,
}: {
  node: NodeDescriptor;
  paths: MotionPaths;
  profiles: MotionProfiles;
  onApply: (paths: MotionPaths, profiles: MotionProfiles) => void;
  disabled: boolean;
}) {
  const positions = useArray(node.id, "positions");
  const targets = useArray(node.id, "targets");
  const liveProgress = useArray(node.id, "progress");
  const progress = Math.min(
    1,
    Math.max(
      0,
      Number(liveProgress?.data[0] ?? node.elements.find((element) => element.name === "progress")?.value) || 0,
    ),
  );
  const positionInput = node.elements.find((element) => element.name === "positions");
  const origins = pointsFromMatrix(positions);
  const [draft, setDraft] = useState(paths);
  const [draftProfiles, setDraftProfiles] = useState(profiles);
  const curves = useMemo(() => draft.map(makeBezier), [draft]);
  const [selected, setSelected] = useState({ side: 0, point: 0 });
  const [framing, setFraming] = useState<{ center: SpatialPoint; radius: number } | null>(null);
  const bounds = new Box3().setFromPoints([...paths.flat(), ...origins].map((point) => new Vector3(...point)));
  const fit = () => ({
    center: bounds.getCenter(new Vector3()).toArray(),
    radius: Math.max(1, bounds.getSize(new Vector3()).length() / 2),
  });
  const frame = framing ?? fit();
  const linked = Boolean(positionInput?.disabled);
  const visibleOrigins = linked ? origins : [];
  const samples = useMemo(
    () => ({
      start: sampleTargetProfile(draftProfiles.start, origins.length),
      end: sampleTargetProfile(draftProfiles.end, origins.length),
    }),
    [draftProfiles, origins.length],
  );
  const outlines = useMemo(() => motionProfileOutlines(curves, samples), [curves, samples]);
  const currentTargets =
    draft === paths && draftProfiles === profiles && targets
      ? pointsFromMatrix(targets)
      : motionPreviewTargets(curves, progress, samples);
  const select = (side: number, point: number) => {
    setFraming((current) => current ?? fit());
    setSelected({ side, point });
  };
  const update = (side: number, point: number, value: SpatialPoint) => {
    if (disabled) return;
    setDraft((current) => {
      const next = structuredClone(current);
      next[side][point] = value;
      return next;
    });
  };
  const { side, point } = selected;
  const activeProfile = point < 2 ? "start" : "end";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-3">
          <SpatialEditor center={frame.center} radius={frame.radius}>
            <MotionPathScene
              paths={draft}
              origins={visibleOrigins}
              targets={currentTargets}
              profiles={outlines}
              activeProfile={activeProfile}
              selected={selected}
              radius={frame.radius}
              select={select}
              update={update}
            />
          </SpatialEditor>
          {!linked && (
            <p className="text-xs text-muted-foreground">Connect a fixture’s Position output to preview its aim.</p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectElement
              label="Path point"
              disabled={disabled}
              value={String(side * 4 + point)}
              options={pointLabels.concat(pointLabels).map((label, index) => ({
                value: String(index),
                label: `${index < 4 ? "Left" : "Right"} · ${label}`,
              }))}
              onValueChange={(value) => select(Math.floor(Number(value) / 4), Number(value) % 4)}
            />
            <div role="group" aria-label="Path coordinates" className="grid grid-cols-3 gap-2">
              {(["X", "Y", "Z"] as const).map((axis, index) => (
                <CommittedNumberInput
                  key={`${side}:${point}:${axis}`}
                  label={axis}
                  value={draft[side][point][index]}
                  disabled={disabled}
                  onCommit={(value) => {
                    const next: SpatialPoint = [...draft[side][point]];
                    next[index] = value;
                    update(side, point, next);
                  }}
                />
              ))}
            </div>
          </div>
        </div>
        <TargetProfileControl
          key={activeProfile}
          label={activeProfile === "start" ? "Start profile" : "End profile"}
          profile={draftProfiles[activeProfile]}
          onChange={(profile) => setDraftProfiles((current) => ({ ...current, [activeProfile]: profile }))}
          disabled={disabled}
        />
      </div>
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="outline" disabled={disabled}>
            Cancel
          </Button>
        </DialogClose>
        <Button onClick={() => onApply(draft, draftProfiles)} disabled={disabled}>
          {disabled ? "Applying…" : "Apply"}
        </Button>
      </div>
    </div>
  );
}

export function MotionPathControl({
  node,
  paths,
  profiles,
  label,
  disabled,
  onApply,
}: {
  node: NodeDescriptor;
  paths: MotionPaths;
  profiles: MotionProfiles;
  label: string;
  disabled: boolean;
  onApply: (paths: MotionPaths, profiles: MotionProfiles) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function apply(nextPaths: MotionPaths, nextProfiles: MotionProfiles) {
    setSaving(true);
    setError("");
    try {
      const failure = nextPaths === paths && nextProfiles === profiles ? null : await onApply(nextPaths, nextProfiles);
      if (failure === null) setOpen(false);
      else setError(failure);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not apply changes");
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        setOpen(next);
        setError("");
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[94vh] w-[min(62rem,94vw)] space-y-3 overflow-y-auto">
        <DialogTitle className="text-sm font-semibold">Tilt / pan motion</DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Select a red or blue point to edit its profile or move the point.
        </DialogDescription>
        {open && (
          <MotionEditor node={node} paths={paths} profiles={profiles} disabled={disabled || saving} onApply={apply} />
        )}
        {error && (
          <p role="alert" className="text-xs text-rose-300">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
