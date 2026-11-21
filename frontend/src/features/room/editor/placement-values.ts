export const fixtureVector = (fields: FormData, key: string): [number, number, number] => [
  Number(fields.get(`${key}-x`)),
  Number(fields.get(`${key}-y`)),
  Number(fields.get(`${key}-z`)),
];
