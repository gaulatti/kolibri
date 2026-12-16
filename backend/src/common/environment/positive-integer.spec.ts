import { positiveIntegerFromEnvironment } from './positive-integer';

describe('positiveIntegerFromEnvironment', () => {
  it('returns the fallback when the variable is unset or blank', () => {
    expect(positiveIntegerFromEnvironment({}, 'LIMIT', 7)).toBe(7);
    expect(positiveIntegerFromEnvironment({ LIMIT: '   ' }, 'LIMIT', 7)).toBe(
      7,
    );
  });

  it('parses a trimmed positive integer', () => {
    expect(positiveIntegerFromEnvironment({ LIMIT: ' 12 ' }, 'LIMIT', 7)).toBe(
      12,
    );
  });

  it.each(['0', '-3', '1.5', 'abc', '1e3x'])(
    'rejects %p with a named error',
    (value) => {
      expect(() =>
        positiveIntegerFromEnvironment({ LIMIT: value }, 'LIMIT', 7),
      ).toThrow('LIMIT must be a positive integer');
    },
  );
});
