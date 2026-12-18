export function earlierOutputs<Stage, Output>(
  stages: readonly Stage[],
  index: number,
  outputs: (stage: Stage) => Output | readonly Output[],
) {
  return stages.slice(0, index).flatMap(outputs);
}
