import { isArrayValue, type ArrayValue, type ElementDescriptor, type NodeDescriptor } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { CurveEditor } from "@/components/curves/curve-editor";
import type { CurvePoint } from "@/lib/curves/curve";
import type { FieldDefinition } from "../definition";
import { OperatorExpressionControl } from "./operator-expression-control";
import { MotionPathControl } from "@/features/motion/motion-path-control";
import type { MotionPaths } from "@/features/motion/motion-path";
import { lineProfiles, type MotionProfiles } from "@/features/motion/target-profile";
import { FunctionCurveControl } from "./function-curve-control";
import { ReferenceControl, type Reference } from "./reference-control";
import { StackControl, type StackInput } from "./stack-control";
import { ColorControl } from "./color-control";
import { BlendControl, type BlendInput } from "./blend-control";
import { ClusteringControl } from "./clustering-control";
import { TableMapping } from "../elements/table-mapping";
import { OfflineResultControl } from "./offline-result-control";
import type { ClusteringInput } from "../clustering";
import { Terminal } from "../../graph/terminal";
import type { Endpoint } from "@/api/protocol";
import {
  ArrayElement,
  AxisElement,
  ColorElement,
  DataElement,
  IntervalElement,
  OptionalSliderElement,
  OperatorElement,
  SelectElement,
  SequenceElement,
  SliderElement,
  SwitchElement,
  TextElement,
  type Color,
  type NumericArray,
} from "../elements";

function plainArray(array: ArrayValue): NumericArray {
  const values = Array.from(array.data, Number);
  function nest(shape: number[], start: number): NumericArray {
    if (shape.length <= 1) return values.slice(start, start + (shape[0] ?? 1));
    const stride = shape.slice(1).reduce((product, size) => product * size, 1);
    return Array.from({ length: shape[0] }, (_, index) => nest(shape.slice(1), start + index * stride));
  }
  return nest(array.shape, 0);
}

function TokenControl({
  nodeId,
  field,
  value,
  onChange,
  onCommit,
  endpoint,
}: {
  nodeId: string;
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  onCommit?: () => void;
  endpoint?: Endpoint;
}) {
  const commit = (value: unknown) => {
    onChange(value);
    onCommit?.();
  };
  const array = isArrayValue(value) ? value : null;
  const operator =
    typeof value === "string" &&
    ["+", "-", "*", "/", "**", "<", "<=", "==", ">=", ">", "&", "|", "(", ")"].includes(value);
  const kind = array
    ? "array"
    : typeof value === "object" && value !== null
      ? "source"
      : typeof value === "number"
        ? "number"
        : operator
          ? "operator"
          : "text";
  return (
    <div className="relative space-y-2">
      {endpoint && <Terminal endpoint={endpoint} direction="input" className="absolute top-14 -left-6" />}
      <SelectElement
        label="Value type"
        value={kind}
        options={[...(array ? ["array"] : []), "source", "number", "operator", "text"].map((value) => ({
          value,
          label: value,
        }))}
        onValueChange={(next) => {
          if (next !== "array") commit(next === "source" ? {} : next === "number" ? 1 : next === "operator" ? "*" : "");
        }}
      />
      {array ? (
        <p className="px-1 text-2xs text-muted-foreground">Constant array · {array.shape.join(" × ")}</p>
      ) : kind === "source" ? (
        <ReferenceControl nodeId={nodeId} field={field} value={value as Reference} onChange={commit} />
      ) : kind === "operator" ? (
        <OperatorElement label="Operator" value={String(value)} onValueChange={commit} />
      ) : kind === "number" ? (
        <SliderElement
          label="Number"
          value={Number(value)}
          onValueChange={onChange}
          onValueCommit={onCommit}
          min={-10000}
          max={10000}
          step={0.01}
        />
      ) : (
        <TextElement label="Token" value={String(value)} onValueChange={onChange} onValueCommit={onCommit} />
      )}
    </div>
  );
}

export function FieldControl({
  node,
  field,
  element,
  value,
  onChange,
  onCommit,
  parameters = {},
  onParametersChange,
  disabled = false,
}: {
  node: NodeDescriptor;
  field: FieldDefinition;
  element: ElementDescriptor;
  value: unknown;
  onChange: (value: unknown) => void;
  onCommit?: (restoreOnFailure?: string[]) => Promise<string | null>;
  parameters?: Record<string, unknown>;
  onParametersChange?: (values: Record<string, unknown>) => void;
  disabled?: boolean;
}) {
  const commit = (value: unknown) => {
    onChange(value);
    return onCommit?.();
  };
  const label = field.label ?? element.label;
  const common = { label, disabled: element.disabled || disabled };
  if (onCommit && element.shapeMode && !element.disabled && element.shapeMode !== "default") {
    if (element.shapeMode === "auto")
      return (
        <div className="flex items-center justify-between gap-2 text-2xs">
          <span className="text-muted-foreground">
            {label} · {Array.isArray(value) ? value.join(" × ") : String(value)} · Auto
          </span>
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => commit(element.value)}>
            Pin value
          </Button>
        </div>
      );
    return (
      <div className="space-y-1">
        <FieldControl
          node={node}
          field={field}
          element={{ ...element, shapeMode: undefined }}
          value={value ?? element.value}
          onChange={onChange}
          onCommit={onCommit}
          parameters={parameters}
          disabled={disabled}
        />
        <Button variant="link" size="inline" disabled={disabled} onClick={() => commit(null)}>
          Use auto size
        </Button>
      </div>
    );
  }
  if (element.optional && (field.control === "interval" || field.control === "shape")) {
    const inputShape = node.elements.find((item) => item.name === "input_data")?.shape ?? [1];
    const axis = Number(parameters.slice_axis ?? node.elements.find((item) => item.name === "slice_axis")?.value ?? 0);
    const defaultValue =
      field.control === "shape"
        ? (node.ports.find((item) => item.name === "data")?.shape ?? inputShape)
        : [0, inputShape[(axis + inputShape.length) % inputShape.length]];
    return (
      <div className="space-y-2">
        <SwitchElement
          {...common}
          checked={value !== null}
          onCheckedChange={(enabled) => commit(enabled ? defaultValue : null)}
        />
        {value !== null && (
          <FieldControl
            node={node}
            field={{ ...field, label: "Values" }}
            element={{ ...element, optional: false }}
            value={value}
            onChange={onChange}
            onCommit={onCommit}
            parameters={parameters}
            disabled={disabled}
          />
        )}
      </div>
    );
  }

  if (field.control === "port" || (field.control !== "color" && element.disabled && isArrayValue(value)))
    return (
      <DataElement
        label={label}
        direction="input"
        endpoint={{ nodeId: node.id, element: field.name }}
        shape={element.shape ?? (isArrayValue(value) ? value.shape : [])}
        unit={field.unit}
      />
    );
  const text = (
    <TextElement
      {...common}
      value={String(value ?? "")}
      onValueChange={onChange}
      onValueCommit={onCommit}
      kind={field.name.includes("url") ? "url" : field.name.includes("path") ? "path" : "name"}
    />
  );
  switch (field.control) {
    case "slider": {
      const props = {
        ...common,
        min: element.min ?? undefined,
        max: element.max ?? undefined,
        step: field.step ?? (element.integer ? 1 : 0.01),
        integer: element.integer,
        onValueCommit: onCommit,
        scale: (element.min ?? 0) > 0 ? field.scale : ("linear" as const),
        unit: field.unit,
      };
      return element.optional ? (
        <OptionalSliderElement {...props} value={value === null ? null : Number(value)} onValueChange={onChange} />
      ) : (
        <SliderElement {...props} value={Number(value)} onValueChange={onChange} />
      );
    }
    case "switch":
      return <SwitchElement {...common} checked={Boolean(value)} onCheckedChange={commit} />;
    case "segmented":
      return (
        <div role="group" aria-label={label} className="flex gap-1 rounded-lg border border-border p-1">
          {element.options?.map((option) => (
            <Button
              key={String(option.value)}
              className="flex-1"
              variant={value === option.value ? "default" : "ghost"}
              aria-pressed={value === option.value}
              disabled={common.disabled}
              onClick={() => commit(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      );
    case "select":
      return (
        <SelectElement
          {...common}
          value={String(value)}
          onValueChange={commit}
          options={(element.options ?? []).map((option) => ({ ...option, value: String(option.value) }))}
        />
      );
    case "axis":
      return (
        <AxisElement
          {...common}
          value={value as number | number[] | null}
          onValueChange={commit}
          permutation={field.permutation}
          axes={
            field.permutation
              ? Array.from(
                  { length: node.ports.find((item) => item.name === "data")?.shape.length ?? 1 },
                  (_, index) => index,
                )
              : undefined
          }
        />
      );
    case "color": {
      const color = (isArrayValue(value) ? plainArray(value) : value) as Color;
      const props = { ...common, value: color, onValueChange: onChange, onValueCommit: onCommit };
      return field.channels ? (
        <ColorControl {...props} nodeId={node.id} colorPort={field.name} channels={field.channels} />
      ) : (
        <ColorElement {...props} />
      );
    }
    case "interval":
      return (
        <IntervalElement
          {...common}
          ordered={field.ordered}
          value={value as [number, number]}
          onValueChange={onChange}
          onValueCommit={onCommit}
          min={field.min ?? element.min ?? -10000}
          max={field.max ?? element.max ?? 10000}
          step={field.step}
        />
      );
    case "array":
      return (
        <ArrayElement
          {...common}
          value={isArrayValue(value) ? plainArray(value) : (value as NumericArray)}
          onValueChange={commit}
          min={element.min ?? undefined}
          max={element.max ?? undefined}
          integer={element.dtype ? /[iu]/.test(element.dtype) : false}
        />
      );
    case "number-list":
      return (
        <ArrayElement {...common} integerList value={value as number[]} onValueChange={commit} min={element.min ?? 0} />
      );
    case "shape":
      return <ArrayElement {...common} shape value={value as number[]} onValueChange={commit} />;
    case "motion-path":
      return (
        <MotionPathControl
          node={node}
          paths={(onCommit ? element.value : value) as MotionPaths}
          profiles={
            ((onCommit ? node.elements.find(({ name }) => name === "profiles")?.value : parameters.profiles) ??
              lineProfiles) as MotionProfiles
          }
          label={label}
          disabled={common.disabled}
          onApply={async (paths, profiles) => {
            onParametersChange?.({ [field.name]: paths, profiles });
            return (await onCommit?.([field.name, "profiles"])) ?? null;
          }}
        />
      );
    case "curve": {
      const points = (isArrayValue(value) ? plainArray(value) : value) as CurvePoint[];
      if (!field.portsPrefix)
        return <CurveEditor {...common} value={points} onValueChange={onChange} onValueCommit={onCommit} />;
      const slopes = parameters.slopes ?? node.elements.find((item) => item.name === "slopes")!.value;
      const ids = parameters.point_ids ?? node.elements.find((item) => item.name === "point_ids")!.value;
      return (
        <FunctionCurveControl
          {...common}
          nodeId={node.id}
          curve={{
            points,
            slopes: (isArrayValue(slopes) ? plainArray(slopes) : slopes) as number[],
            ids: ids as string[],
          }}
          onChange={(curve) =>
            onParametersChange!({ points: curve.points, slopes: curve.slopes, point_ids: curve.ids })
          }
          onCommit={onCommit}
        />
      );
    }
    case "reference":
      return (
        <ReferenceControl
          nodeId={node.id}
          field={field}
          value={value as Reference}
          onChange={commit}
          disabled={common.disabled}
        />
      );
    case "node-reference":
      return (
        <ReferenceControl
          nodeId={node.id}
          field={field}
          value={value as Reference}
          onChange={commit}
          disabled={common.disabled}
          nodeOnly
        />
      );
    case "expression":
      return (
        <OperatorExpressionControl
          node={node}
          element={element}
          value={value as unknown[]}
          disabled={common.disabled ?? false}
          onChange={(values) => {
            onParametersChange!(values);
            onCommit?.();
          }}
        />
      );
    case "clustering":
      return (
        <ClusteringControl
          node={node}
          value={value as ClusteringInput[]}
          onChange={onChange}
          onCommit={onCommit}
          disabled={common.disabled ?? false}
        />
      );
    case "blend":
      return (
        <BlendControl
          nodeId={node.id}
          value={value as BlendInput[]}
          onChange={onChange}
          onCommit={onCommit}
          disabled={common.disabled ?? false}
        />
      );
    case "stack":
      return (
        <StackControl
          node={node}
          saved={(onCommit ? element.value : value) as StackInput[]}
          disabled={common.disabled}
          onApply={commit}
        />
      );
    case "sequence":
      return (
        <SequenceElement
          {...common}
          value={value as unknown[]}
          onValueChange={onChange}
          onValueCommit={onCommit}
          addEndpoint={
            field.addPort && node.ports.some((port) => port.name === field.addPort)
              ? { nodeId: node.id, element: field.addPort }
              : undefined
          }
          createItem={() => (field.item === "token" ? "*" : null)}
          renderItem={(item, index, set) =>
            field.item === "token" ? (
              <TokenControl
                nodeId={node.id}
                field={field}
                value={item}
                onChange={set}
                onCommit={onCommit}
                endpoint={
                  element.itemPorts?.[index] ? { nodeId: node.id, element: element.itemPorts[index]! } : undefined
                }
              />
            ) : (
              <ReferenceControl
                nodeId={node.id}
                field={field}
                value={item as Reference}
                onChange={(value) => {
                  set(value);
                  onCommit?.();
                }}
                nodeOnly={field.item === "node"}
              />
            )
          }
        />
      );
    case "managed":
      return <p className="px-1 text-2xs text-muted-foreground">{label} · managed by Python</p>;
    case "table_mapping":
      return <TableMapping label={label} saved={String(element.value)} disabled={common.disabled} onApply={commit} />;
    case "offline-result":
      return (
        <OfflineResultControl
          assetId={String(value ?? "")}
          resultName={String(
            parameters.result_name ?? node.elements.find(({ name }) => name === "result_name")?.value ?? "",
          )}
          disabled={common.disabled}
          onChange={(source) => {
            onParametersChange?.(source);
            onCommit?.();
          }}
        />
      );
    case "text":
      return text;
    default:
      // A control kind the backend gained and this switch lacks fails to compile; at runtime it falls back to text.
      field.control satisfies never;
      return text;
  }
}
