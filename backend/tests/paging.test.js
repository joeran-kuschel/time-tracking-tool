const { parsePaging, INVALID_PAGING } = require('../src/utils/paging');

describe('parsePaging', () => {
  test('uses 50 per page from the start when nothing is given', () => {
    expect(parsePaging({})).toEqual({ limit: 50, offset: 0 });
    expect(parsePaging({ limit: '', offset: '' })).toEqual({ limit: 50, offset: 0 });
  });

  test('reads limit and offset', () => {
    expect(parsePaging({ limit: '10', offset: '30' })).toEqual({ limit: 10, offset: 30 });
  });

  test('accepts the limits 1 and 200 and an offset of 0', () => {
    expect(parsePaging({ limit: '1', offset: '0' })).toEqual({ limit: 1, offset: 0 });
    expect(parsePaging({ limit: '200' })).toEqual({ limit: 200, offset: 0 });
  });

  test.each(['0', '201', '-1', '1.5', 'abc', '1e2', ' 5', '+5'])('refuses the limit %s', (limit) => {
    expect(parsePaging({ limit })).toBeNull();
  });

  test.each(['-1', '1.5', 'abc', '0x10'])('refuses the offset %s', (offset) => {
    expect(parsePaging({ offset })).toBeNull();
  });

  test('refuses a parameter sent twice', () => {
    expect(parsePaging({ limit: ['1', '2'] })).toBeNull();
    expect(parsePaging({ offset: ['1', '2'] })).toBeNull();
  });

  test('has a message that names both parameters', () => {
    expect(INVALID_PAGING).toBe('limit (1-200) and offset (0 or more) must be whole numbers');
  });
});
