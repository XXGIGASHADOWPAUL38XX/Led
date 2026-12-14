import { isArrayValue } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IconButton } from "@/components/ui/icon-button";
import { X } from "lucide-react";
import { SelectElement } from "../elements";
import { nextInputName, type ExpressionInput } from "./operator-expression";

const operators = [
  { value: "+", label: "+ Add" },
  { value: "-", label: "− Subtract" },
  { value: "*", label: "× Multiply" },
  { value: "/", label: "÷ Divide" },
] as const;
type Operator = (typeof operators)[number]["value"];
type Term = { operator: Operator; operand: string };
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const operandPattern = /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*)/;
const literal = "number";

function readArithmetic(expression: string, inputs: ExpressionInput[]) {
  let remaining = expression.trim() || "0";
  const terms: Term[] = [];
  const takeOperand = () => {
    const operand = remaining.match(operandPattern)?.[0];
    if (!operand || (!number.test(operand) && !inputs.some(({ name }) => name === operand))) return null;
    remaining = remaining.slice(operand.length).trimStart();
    return operand;
  };
  const first = takeOperand();
  if (first === null) return null;
  while (remaining) {
    const operator = operators.find(({ value }) => value === remaining[0])?.value;
    if (!operator) return null;
    remaining = remaining.slice(1).trimStart();
    const operand = takeOperand();
    if (operand === null) return null;
    terms.push({ operator, operand });
  }
  return { first, terms };
}

type SourceOption = { value: string; label: string };
const inputChoice = (name: string) => `input:${name}`;
const sourceChoice = (value: string) => `source:${value}`;

function Operand({
  label,
  value,
  inputs,
  sources,
  disabled,
  divisor = false,
  change,
}: {
  label: string;
  value: string;
  inputs: ExpressionInput[];
  sources: SourceOption[];
  disabled: boolean;
  divisor?: boolean;
  change: (choice: string, source?: unknown) => void;
}) {
  const numeric = number.test(value);
  return (
    <div className="space-y-1">
      <SelectElement
        label={label}
        value={numeric ? literal : inputChoice(value)}
        options={[
          { value: literal, label: "Number" },
          ...inputs.map(({ name }) => ({ value: inputChoice(name), label: name })),
          ...sources
            .filter(
              ({ value }) =>
                !inputs.some((input) => !isArrayValue(input.value) && JSON.stringify(input.value) === value),
            )
            .map(({ value, label }) => ({ value: sourceChoice(value), label })),
        ]}
        disabled={disabled}
        onValueChange={(choice) => {
          if (choice === literal) change(divisor ? "1" : "0");
          else if (choice.startsWith("input:")) change(choice.slice(6));
          else change("", JSON.parse(choice.slice(7)));
        }}
      />
      {numeric && (
        <Input
          key={value}
          aria-label={`${label} number`}
          type="number"
          step="any"
          defaultValue={value}
          disabled={disabled}
          onBlur={(event) => {
            const input = event.currentTarget;
            const next = input.value.trim();
            if (number.test(next) && Number.isFinite(Number(next)) && (!divisor || Number(next) !== 0)) {
              if (value !== next) change(next);
            } else input.value = value;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      )}
    </div>
  );
}

export function ArithmeticControl({
  expression,
  inputs,
  sources,
  disabled,
  change,
}: {
  expression: string;
  inputs: ExpressionInput[];
  sources: SourceOption[];
  disabled: boolean;
  change: (expression: string, inputs: ExpressionInput[]) => void;
}) {
  const arithmetic = readArithmetic(expression, inputs);
  if (!arithmetic)
    return (
      <p aria-label="Saved expression" className="rounded border border-border p-2 font-mono text-2xs break-all">
        {expression}
      </p>
    );
  const { first, terms } = arithmetic;

  function commit(value: string, steps: Term[], resolved = inputs) {
    change([value, ...steps.flatMap(({ operator, operand }) => [operator, operand])].join(" "), resolved);
  }
  function operandChange(index: number, operand: string, source?: unknown) {
    let resolved = inputs;
    if (source !== undefined) {
      operand = nextInputName(inputs);
      resolved = [...inputs, { name: operand, value: source }];
    }
    commit(
      index === -1 ? operand : first,
      terms.map((term, at) => (at === index ? { ...term, operand } : term)),
      resolved,
    );
  }
  return (
    <div className="space-y-2">
      <Operand
        label="Start with"
        value={first}
        inputs={inputs}
        sources={sources}
        disabled={disabled}
        change={(value, source) => operandChange(-1, value, source)}
      />
      {terms.map(({ operator, operand }, index) => (
        <div key={index} className="space-y-1 border-t border-border pt-2">
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <SelectElement
                label={`Operation ${index + 1}`}
                value={operator}
                options={operators}
                disabled={disabled}
                onValueChange={(value) =>
                  commit(
                    first,
                    terms.map((term, at) =>
                      at === index
                        ? {
                            operator: value as Operator,
                            operand:
                              value === "/" && number.test(term.operand) && Number(term.operand) === 0
                                ? "1"
                                : term.operand,
                          }
                        : term,
                    ),
                  )
                }
              />
            </div>
            <IconButton
              label={`Remove operation ${index + 1}`}
              disabled={disabled}
              onClick={() =>
                commit(
                  first,
                  terms.filter((_, at) => at !== index),
                )
              }
            >
              <X />
            </IconButton>
          </div>
          <Operand
            label={`Operand ${index + 1}`}
            value={operand}
            inputs={inputs}
            sources={sources}
            disabled={disabled}
            divisor={operator === "/"}
            change={(value, source) => operandChange(index, value, source)}
          />
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => commit(first, [...terms, { operator: "+", operand: "0" }])}
      >
        + Add operation
      </Button>
    </div>
  );
}
