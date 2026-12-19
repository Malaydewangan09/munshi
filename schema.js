/**
 * Checks a value against the subset of JSON Schema that Gemini responseSchema uses:
 * type, properties, required, enum, items. Returns a list of problems, empty when valid.
 */
export function findSchemaErrors(schema, value, path = '$') {
  const typeOf = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  const expected = schema.type === 'integer' ? 'number' : schema.type;
  if (expected && typeOf !== expected) return [`${path} should be ${schema.type}, got ${typeOf}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${path} should be one of ${schema.enum.join(', ')}`];
  if (typeOf === 'array' && schema.items) return value.flatMap((item, i) => findSchemaErrors(schema.items, item, `${path}[${i}]`));
  if (typeOf !== 'object') return [];
  const missing = (schema.required || []).filter((key) => value[key] === undefined).map((key) => `${path}.${key} is missing`);
  const nested = Object.entries(schema.properties || {})
    .filter(([key]) => value[key] !== undefined)
    .flatMap(([key, sub]) => findSchemaErrors(sub, value[key], `${path}.${key}`));
  return [...missing, ...nested];
}
