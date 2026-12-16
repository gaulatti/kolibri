import {
  hashToken,
  isAuthorizeToken,
  isWellFormedToken,
  randomToken,
  safeEqual,
} from './mcp-tokens';

describe('isAuthorizeToken', () => {
  it('routes a JWT and a well-formed pmp_pat_ value to Authorize', () => {
    expect(
      isAuthorizeToken('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig-_part'),
    ).toBe(true);
    expect(isAuthorizeToken('pmp_pat_' + 'A'.repeat(43))).toBe(true);
    expect(
      isAuthorizeToken('pmp_pat_' + '-_09'.repeat(10) + 'a'.repeat(3)),
    ).toBe(true);
  });

  it.each([
    ['a pmp_pat_ value one character short', 'pmp_pat_' + 'a'.repeat(42)],
    ['a pmp_pat_ value one character long', 'pmp_pat_' + 'a'.repeat(44)],
    ['a pmp_pat_ value with a plus sign', 'pmp_pat_' + 'a'.repeat(42) + '+'],
    ['a pmp_pat_ value with a dot', 'pmp_pat_' + 'a'.repeat(42) + '.'],
    ['the legacy pat_ prefix', 'pat_' + 'a'.repeat(43)],
    ['an empty JWT segment', 'a..c'],
    ['two JWT segments', 'aaaa.bbbb'],
    ['an opaque value', 'opaque-' + 'b'.repeat(40)],
  ])('refuses %s without routing it to Authorize', (_label, token) => {
    expect(isAuthorizeToken(token)).toBe(false);
  });
});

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
    expect(isWellFormedToken('a'.repeat(8193))).toBe(false);
    expect(isWellFormedToken('a'.repeat(900))).toBe(true);
    const longJwt = ['h'.repeat(300), 'p'.repeat(300), 's'.repeat(200)].join(
      '.',
    );
    expect(longJwt.length).toBeGreaterThan(512);
    expect(isAuthorizeToken(longJwt)).toBe(true);
  });
});
