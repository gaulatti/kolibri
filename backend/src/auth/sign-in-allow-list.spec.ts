import {
  isSignInAllowed,
  signInAllowListFromEnvironment,
} from './sign-in-allow-list';

describe('sign-in allow-list', () => {
  it('is not enforced when neither variable is set or both are blank', () => {
    expect(signInAllowListFromEnvironment({})).toEqual({ enforced: false });
    expect(
      signInAllowListFromEnvironment({
        ALLOWED_EMAIL_DOMAINS: ' , ',
        ALLOWED_EMAILS: '',
      }),
    ).toEqual({ enforced: false });
  });

  it('normalises domains (dropping a leading @) and addresses', () => {
    const allowList = signInAllowListFromEnvironment({
      ALLOWED_EMAIL_DOMAINS: ' @Example.test, example.org ',
      ALLOWED_EMAILS: ' Reviewer@Partner.example ',
    });
    expect(allowList).toEqual({
      enforced: true,
      domains: new Set(['example.test', 'example.org']),
      emails: new Set(['reviewer@partner.example']),
    });
  });

  it('admits everyone when the list is not enforced, even without an email', () => {
    const allowList = signInAllowListFromEnvironment({});
    expect(isSignInAllowed(allowList, undefined)).toBe(true);
    expect(isSignInAllowed(allowList, 'anyone@example.org')).toBe(true);
  });

  it('admits an email whose domain is listed', () => {
    const allowList = signInAllowListFromEnvironment({
      ALLOWED_EMAIL_DOMAINS: 'Example.test',
    });
    expect(isSignInAllowed(allowList, 'Owner@Example.test ')).toBe(true);
    expect(isSignInAllowed(allowList, 'javier@example.test.evil.example')).toBe(
      false,
    );
  });

  it('admits an exactly listed address', () => {
    const allowList = signInAllowListFromEnvironment({
      ALLOWED_EMAILS: 'reviewer@partner.example',
    });
    expect(isSignInAllowed(allowList, 'REVIEWER@partner.example')).toBe(true);
    expect(isSignInAllowed(allowList, 'other@partner.example')).toBe(false);
  });

  it('refuses an enforced list when the identity has no usable email', () => {
    const allowList = signInAllowListFromEnvironment({
      ALLOWED_EMAIL_DOMAINS: 'Example.test',
    });
    expect(isSignInAllowed(allowList, undefined)).toBe(false);
    expect(isSignInAllowed(allowList, '   ')).toBe(false);
  });

  it('refuses an email without an at-sign', () => {
    const allowList = signInAllowListFromEnvironment({
      ALLOWED_EMAIL_DOMAINS: 'Example.test',
    });
    expect(isSignInAllowed(allowList, 'Example.test')).toBe(false);
  });
});
