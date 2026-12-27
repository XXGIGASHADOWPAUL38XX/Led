export function transformStepPort(output: string, index: number) {
  return `@step/${index}/${output}`;
}

export function parseTransformStepPort(name: string) {
  const match = /^@step\/(\d{1,2})\/(.+)$/.exec(name);
  return match ? { index: Number(match[1]), output: match[2] } : null;
}
