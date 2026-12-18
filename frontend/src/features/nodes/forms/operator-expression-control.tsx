import { Fragment, useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { useGraph } from "@/api/hooks";
import { isArrayValue, toJson, type ElementDescriptor, type Endpoint, type NodeDescriptor } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Terminal } from "../../graph/terminal";
import { PortView } from "../../streams/port-view";
import { ArithmeticControl } from "./arithmetic-control";
import {
  arithmeticNumber as number,
  arithmeticOperand,
  nextInputName,
  readBinaryOperation,
  readExpressions,
  writeExpressions,
  type BinaryOperation as Binary,
  type ExpressionInput,
  type SavedOperation,
} from "./operator-expression";

type Draft = ReturnType<typeof readExpressions>;
type Result = { result: string };
type Option = { value: string; label: string };
type Source = { input: Endpoint; label: string };

const operators = [
  { value: "+", label: "+" },
  { value: "-", label: "−" },
  { value: "*", label: "×" },
  { value: "/", label: "÷" },
];
const asBinary = (expression: string): Binary | null => {
  const value = expression.trim() || "0";
  return readBinaryOperation(value) ?? (arithmeticOperand.test(value) ? { a: value, operator: "+", b: "0" } : null);
};
const resultOf = (value: unknown) =>
  value !== null && typeof value === "object" && "result" in value ? (value as Result).result : undefined;
const sourceOf = (value: unknown) =>
  value !== null && typeof value === "object" && "nodeId" in value && "element" in value
    ? (value as Endpoint)
    : undefined;
const sourceKey = ({ nodeId, element }: Endpoint) => JSON.stringify([nodeId, element]);
const resultLabel = (name: string) => name.replaceAll("_", " ");

function RowSelect({
  label,
  value,
  options,
  onChange,
  compact = false,
  numberPicker = false,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  compact?: boolean;
  numberPicker?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Select value={value} onValueChange={onChange} open={open} onOpenChange={setOpen}>
      <SelectTrigger
        aria-label={label}
        className={`h-7 min-w-0 px-1.5 text-2xs ${compact ? "w-8 shrink-0" : "w-full"}`}
      >
        <SelectValue>
          {numberPicker ? (
            <span className="sr-only">Number</span>
          ) : (
            options.find((option) => option.value === value)?.label
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {open &&
          options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

function Operand({
  label,
  value,
  options,
  onChange,
  divisor = false,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  divisor?: boolean;
}) {
  const literal = number.test(value);
  return (
    <div className="flex min-w-0 gap-0.5">
      {literal && (
        <Input
          key={value}
          aria-label={`${label} number`}
          type="number"
          step="any"
          defaultValue={value}
          className="h-7 min-w-0 flex-1 px-1.5 text-2xs"
          onBlur={(event) => {
            const input = event.currentTarget;
            if (!input.value.trim() || !Number.isFinite(Number(input.value)) || (divisor && Number(input.value) === 0))
              input.value = value;
            else if (input.value !== value) onChange(input.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      )}
      <RowSelect
        label={label}
        value={literal ? "number" : `input:${value}`}
        options={options}
        compact={literal}
        numberPicker={literal}
        onChange={(choice) => {
          if (choice !== "number" || !literal) onChange(choice);
        }}
      />
    </div>
  );
}

const columns = "grid grid-cols-[minmax(0,1fr)_2.75rem_minmax(0,1fr)_minmax(0,.9fr)_3.25rem] items-center gap-1";

export function OperatorExpressionControl({
  node,
  element,
  value,
  onChange,
  disabled,
}: {
  node: NodeDescriptor;
  element: ElementDescriptor;
  value: unknown[];
  onChange: (values: Record<string, unknown>) => void;
  disabled: boolean;
}) {
  const snapshot = useGraph();
  const names = (node.elements.find(({ name }) => name === "input_names")?.value as string[]) ?? [];
  const operations = (node.elements.find(({ name }) => name === "operations")?.value as SavedOperation[]) ?? [];
  const read = () => readExpressions(value, operations, names, element.itemPorts);
  const [draft, setDraft] = useState(read);
  const [error, setError] = useState("");
  const [showPassthrough, setShowPassthrough] = useState(false);
  const [showIntermediate, setShowIntermediate] = useState(false);
  const [sourceNode, setSourceNode] = useState(node);
  if (sourceNode !== node) {
    setSourceNode(node);
    setDraft(read());
    setError("");
  }
  const sources: Source[] = (snapshot?.nodes ?? [])
    .filter((source) => source.id !== node.id)
    .flatMap((source) =>
      source.ports
        .filter(({ direction }) => direction === "out")
        .map((port) => ({
          input: { nodeId: source.id, element: port.name },
          label: `${source.displayName ?? source.id} · ${port.displayName ?? port.name}`,
        })),
    );
  const sourceLabels = new Map(sources.map(({ input, label }) => [sourceKey(input), label]));
  const knownSources = new Set(
    draft.inputs.flatMap(({ value }) => {
      const endpoint = sourceOf(value);
      return endpoint ? [sourceKey(endpoint)] : [];
    }),
  );
  const sourceOptions = sources
    .filter(({ input }) => !knownSources.has(sourceKey(input)))
    .map(({ input, label }) => ({ value: `source:${sourceKey(input)}`, label }));
  const legacySources = sources.map(({ input, label }) => ({ value: JSON.stringify(input), label }));
  const connected = new Set(
    snapshot?.graph.connections.filter(({ source }) => source.nodeId === node.id).map(({ source }) => source.element),
  );
  const portNames = new Set(node.ports.filter(({ direction }) => direction === "out").map(({ name }) => name));
  const shapes = draft.outputs.map(({ expression }) => asBinary(expression));
  const consumed = new Set(
    draft.inputs.flatMap(({ value }) => {
      const result = resultOf(value);
      return result === undefined ? [] : [result];
    }),
  );
  const groupSources = new Set(node.transformGroups?.map(({ source }) => source));
  const intermediate = new Set(
    draft.outputs
      .filter(
        ({ name }, index) =>
          shapes[index] && name !== "data" && consumed.has(name) && !connected.has(name) && !groupSources.has(name),
      )
      .map(({ name }) => name),
  );
  const visible = (name: string) => showIntermediate || !intermediate.has(name);
  const rowPorts = new Set<string>();
  const portsByRow = shapes.map((row, index) => {
    const { name, expression } = draft.outputs[index];
    if (!row || !expression || !visible(name)) return [];
    return [row.a, row.b].flatMap((token) => {
      const port = draft.inputs.find((input) => input.name === token)?.port;
      if (!port || rowPorts.has(port)) return [];
      rowPorts.add(port);
      return [port];
    });
  });

  function commit(next: Draft) {
    if (JSON.stringify(toJson(next)) === JSON.stringify(toJson(read()))) return;
    try {
      const parameters = writeExpressions(next.outputs, next.inputs);
      setError("");
      setDraft(next);
      onChange(parameters);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  function updateRow(index: number, row: Binary, inputs = draft.inputs) {
    commit({
      inputs,
      outputs: draft.outputs.map((output, at) =>
        at === index ? { ...output, expression: `${row.a} ${row.operator} ${row.b}` } : output,
      ),
    });
  }

  function editOperand(index: number, row: Binary, side: "a" | "b", choice: string) {
    let inputs = draft.inputs;
    let token = choice;
    if (choice === "number") token = side === "b" && row.operator === "/" ? "1" : "0";
    else if (choice.startsWith("input:")) token = choice.slice(6);
    else if (choice.startsWith("source:") || choice.startsWith("result:")) {
      const type = choice.slice(0, 6);
      const key = choice.slice(7);
      const existing = inputs.find((input) => {
        if (type === "result") return resultOf(input.value) === key;
        const endpoint = sourceOf(input.value);
        return endpoint && sourceKey(endpoint) === key;
      });
      if (existing) token = existing.name;
      else {
        token = nextInputName(inputs);
        const value =
          type === "result"
            ? { result: key }
            : (() => {
                const [nodeId, element] = JSON.parse(key) as [string, string];
                return { nodeId, element };
              })();
        inputs = [...inputs, { name: token, value }];
      }
    }
    updateRow(index, { ...row, [side]: token }, inputs);
  }

  function rename(index: number, name: string) {
    const previous = draft.outputs[index].name;
    if (name === previous) return;
    commit({
      inputs: draft.inputs.map((input) =>
        resultOf(input.value) === previous ? { ...input, value: { result: name } } : input,
      ),
      outputs: draft.outputs.map((output, at) => (at === index ? { ...output, name } : output)),
    });
  }

  function addRow() {
    const first = draft.outputs.length === 1 && !draft.outputs[0].expression;
    if (first) {
      updateRow(0, { a: "0", operator: "+", b: "0" });
      return;
    }
    let index = draft.outputs.length;
    while (draft.outputs.some(({ name }) => name === `output_${index}`)) index++;
    commit({ ...draft, outputs: [...draft.outputs, { name: `output_${index}`, expression: "0 + 0" }] });
  }

  const inputLabel = (input: ExpressionInput) => {
    const result = resultOf(input.value);
    const endpoint = sourceOf(input.value);
    if (result !== undefined) return resultLabel(result);
    if (endpoint) return sourceLabels.get(sourceKey(endpoint)) ?? `${endpoint.nodeId} · ${endpoint.element}`;
    return isArrayValue(input.value) ? `Constant · ${input.value.shape.join(" × ")}` : input.name;
  };
  const inputTerminal = (name: string, style: string) => (
    <Terminal key={name} endpoint={{ nodeId: node.id, element: name }} direction="input" className={style} />
  );
  const outputRow = (name: string, header: (toggle?: ReactNode) => ReactNode) => {
    const port = node.ports.find((port) => port.name === name && port.direction === "out");
    return port ? (
      <PortView key={name} node={node} port={port} header={header} />
    ) : (
      <Fragment key={name}>{header()}</Fragment>
    );
  };

  const legacyRows = draft.outputs.map((output, index) => ({ output, index })).filter(({ index }) => !shapes[index]);
  const hasRows = draft.outputs.some(({ name, expression }, index) => expression && shapes[index] && visible(name));
  const listedInputs = draft.inputs.filter(
    ({ port }) => port && (!rowPorts.has(port) || showPassthrough || connected.has(`${port}_out`)),
  );
  return (
    <fieldset disabled={disabled} className="space-y-1">
      <legend className="mb-1 text-2xs font-medium text-muted-foreground">Operations</legend>
      {intermediate.size > 0 && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={showIntermediate}
          onClick={() => setShowIntermediate(!showIntermediate)}
        >
          {showIntermediate ? "Hide intermediate rows" : `Show intermediate rows (${intermediate.size})`}
        </Button>
      )}
      {hasRows && (
        <div className={`${columns} px-1 text-2xs text-muted-foreground`}>
          <span>First operand</span>
          <span>Op</span>
          <span>Second operand</span>
          <span>Output</span>
        </div>
      )}
      {draft.outputs.map((output, index) => {
        const row = shapes[index];
        if (!row || !output.expression || !visible(output.name)) return null;
        const previous = draft.outputs.slice(0, index).filter(({ expression }) => Boolean(expression));
        const allowed = new Set(previous.map(({ name }) => name));
        const options: Option[] = [
          { value: "number", label: "Number" },
          ...draft.inputs
            .filter((input) => resultOf(input.value) === undefined || allowed.has(resultOf(input.value)!))
            .map((input) => ({ value: `input:${input.name}`, label: inputLabel(input) })),
          ...previous
            .filter(({ name }) => !draft.inputs.some((input) => resultOf(input.value) === name))
            .map(({ name }) => ({ value: `result:${name}`, label: resultLabel(name) })),
          ...sourceOptions,
        ];
        const removable =
          index > 0 &&
          !connected.has(output.name) &&
          !draft.inputs.some((input) => resultOf(input.value) === output.name);
        return outputRow(output.name, (toggle) => (
          <div className={`${columns} relative border-t border-border py-1`}>
            {portsByRow[index].map((name, at) =>
              inputTerminal(name, `absolute -left-5 ${at === 0 ? "top-1.5" : "top-5"}`),
            )}
            <Operand
              label={`First operand for ${output.name}`}
              value={row.a}
              options={options}
              onChange={(choice) => editOperand(index, row, "a", choice)}
            />
            <RowSelect
              label={`Operator for ${output.name}`}
              value={row.operator}
              options={operators}
              onChange={(operator) =>
                updateRow(index, {
                  ...row,
                  operator,
                  b: operator === "/" && number.test(row.b) && Number(row.b) === 0 ? "1" : row.b,
                })
              }
            />
            <Operand
              label={`Second operand for ${output.name}`}
              value={row.b}
              options={options}
              divisor={row.operator === "/"}
              onChange={(choice) => editOperand(index, row, "b", choice)}
            />
            <Input
              aria-label={`Output ${output.name}`}
              defaultValue={output.name}
              readOnly={index === 0 || connected.has(output.name)}
              className="h-7 min-w-0 px-1.5 text-2xs"
              onBlur={(event) => rename(index, event.currentTarget.value.trim())}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
            <div className="flex items-center justify-end">
              {toggle}
              {removable && (
                <IconButton
                  label={`Remove ${output.name}`}
                  variant="ghost"
                  size="inline"
                  onClick={() => commit({ ...draft, outputs: draft.outputs.filter((_, at) => at !== index) })}
                >
                  <X />
                </IconButton>
              )}
            </div>
            {portNames.has(output.name) && (
              <Terminal
                endpoint={{ nodeId: node.id, element: output.name }}
                direction="output"
                className="absolute top-3 -right-5"
              />
            )}
          </div>
        ));
      })}
      <Button variant="dashed" size="sm" onClick={addRow}>
        <Plus /> Add operation
      </Button>
      <div className="relative text-2xs text-muted-foreground">
        <Terminal
          endpoint={{ nodeId: node.id, element: "add_element" }}
          direction="input"
          className="absolute top-0.5 -left-5"
        />
        Drop a signal
      </div>
      {draft.inputs.some(({ port }) => port) && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={showPassthrough}
          onClick={() => setShowPassthrough(!showPassthrough)}
        >
          {showPassthrough ? "Hide passthroughs" : "Show passthroughs"}
        </Button>
      )}
      {(legacyRows.length > 0 || listedInputs.length > 0) && (
        <div className="space-y-1">
          {listedInputs.map((input) => {
            const port = input.port!;
            const showOutput = showPassthrough || connected.has(`${port}_out`);
            return (
              <div
                key={port}
                className="relative border-b border-border py-1 text-2xs text-muted-foreground"
                title={inputLabel(input)}
              >
                {!rowPorts.has(port) && inputTerminal(port, "absolute -left-5 top-1")}
                <span className="block truncate">{inputLabel(input)}</span>
                {showOutput && (
                  <Terminal
                    endpoint={{ nodeId: node.id, element: `${port}_out` }}
                    direction="output"
                    className="absolute top-1 -right-5"
                  />
                )}
              </div>
            );
          })}
          {legacyRows.map(({ output, index }) =>
            outputRow(output.name, (toggle) => (
              <div className="relative">
                <details className="rounded border border-border p-1.5 text-2xs">
                  <summary className="cursor-pointer">
                    {toggle && <span className="float-right -my-1">{toggle}</span>}
                    Saved expression · {resultLabel(output.name)}
                  </summary>
                  <ArithmeticControl
                    expression={output.expression}
                    inputs={draft.inputs}
                    sources={legacySources}
                    disabled={disabled}
                    change={(expression, inputs) =>
                      commit({
                        inputs,
                        outputs: draft.outputs.map((item, at) => (at === index ? { ...item, expression } : item)),
                      })
                    }
                  />
                </details>
                {portNames.has(output.name) && (
                  <Terminal
                    endpoint={{ nodeId: node.id, element: output.name }}
                    direction="output"
                    className="absolute top-2 -right-5"
                  />
                )}
              </div>
            )),
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive text-2xs">
          {error}
        </p>
      )}
    </fieldset>
  );
}
