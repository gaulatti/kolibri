import {
  hashToken,
  isWellFormedToken,
  randomToken,
  safeEqual,
} from './mcp-tokens';

describe('mcp-tokens', () => {
  it('generates distinct url-safe random tokens', () => {
    const first = randomToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(first);
  });

  it('hashes deterministically and never returns the raw token', () => {
    expect(hashToken('secret-value')).toBe(hashToken('secret-value'));
    expect(hashToken('secret-value')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('compares equal-length strings in constant time and rejects length mismatches', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });

  it('accepts token-shaped values and refuses malformed ones', () => {
    expect(isWellFormedToken('pat_' + 'a'.repeat(40))).toBe(true);
    expect(isWellFormedToken('short')).toBe(false);
    expect(isWellFormedToken('has space in the middle of it')).toBe(false);
    expect(isWellFormedToken('a'.repeat(513))).toBe(false);
  });
});
