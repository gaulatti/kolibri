/**
 * Sign-in allow-list read from ALLOWED_EMAIL_DOMAINS and ALLOWED_EMAILS.
 * When neither variable is set every verified user is admitted, as before.
 * When either is set, only a verified email matching one of the entries is
 * admitted; an identity without a verified email is refused.
 */
export type SignInAllowList =
  | { enforced: false }
  | { enforced: true; domains: Set<string>; emails: Set<string> };

export function signInAllowListFromEnvironment(
  environment: NodeJS.ProcessEnv,
): SignInAllowList {
  const domains = listFromEnvironment(environment.ALLOWED_EMAIL_DOMAINS).map(
    (domain) => domain.replace(/^@/, ''),
  );
  const emails = listFromEnvironment(environment.ALLOWED_EMAILS);
  if (domains.length === 0 && emails.length === 0) return { enforced: false };
  return {
    enforced: true,
    domains: new Set(domains),
    emails: new Set(emails),
  };
}

export function isSignInAllowed(
  allowList: SignInAllowList,
  email: string | undefined,
): boolean {
  if (!allowList.enforced) return true;
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;
  if (allowList.emails.has(normalized)) return true;
  const at = normalized.lastIndexOf('@');
  if (at < 0) return false;
  return allowList.domains.has(normalized.slice(at + 1));
}

function listFromEnvironment(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}
