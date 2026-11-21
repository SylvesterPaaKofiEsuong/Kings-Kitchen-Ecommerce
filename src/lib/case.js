function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

function toSnakeKey(key) {
  return String(key)
    .replace(/([A-Z])/g, '_$1')
    .replace(/-/g, '_')
    .toLowerCase()
    .replace(/^_/, '');
}

function toCamelKey(key) {
  return String(key).replace(/[_-]([a-z])/gi, (_, c) => c.toUpperCase());
}

function mapKeys(value, transformKey) {
  if (Array.isArray(value)) return value.map((item) => mapKeys(item, transformKey));
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const [key, nested] of Object.entries(value)) {
    out[transformKey(key)] = mapKeys(nested, transformKey);
  }
  return out;
}

export function toSnake(value) {
  return mapKeys(value, toSnakeKey);
}

export function toCamel(value) {
  return mapKeys(value, toCamelKey);
}
