// Paging of the list endpoints that send one page at a time (limit and offset in the query)

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// A whole number in [min, max] from a query value, the fallback when it is missing, or null when it is invalid
function parseInteger(value, { min, max = Number.MAX_SAFE_INTEGER, fallback }) {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number >= min && number <= max ? number : null;
}

// { limit, offset } from a query, or null when one of them is not valid
function parsePaging(query) {
  const limit = parseInteger(query.limit, { min: 1, max: MAX_LIMIT, fallback: DEFAULT_LIMIT });
  const offset = parseInteger(query.offset, { min: 0, fallback: 0 });
  return limit === null || offset === null ? null : { limit, offset };
}

const INVALID_PAGING = `limit (1-${MAX_LIMIT}) and offset (0 or more) must be whole numbers`;

module.exports = { parsePaging, INVALID_PAGING };
