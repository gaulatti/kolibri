import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

const TOKEN_SHAPE = /^[A-Za-z0-9._~+/=_-]{20,8192}$/;

/** A Pompeii personal access token: the fixed prefix and 43 base64url characters. */
const PAT_SHAPE = /^pmp_pat_[A-Za-z0-9_-]{43}$/;

/** A JWT: three non-empty base64url segments separated by dots. */
const MAX_JWT_LENGTH = 8192;
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function isWellFormedToken(token: string): boolean {
  return TOKEN_SHAPE.test(token);
}

/**
 * Only these shapes are sent to Pompeii Authorize: a JWT, or a well-formed
 * personal access token. Every other bearer value is refused before any call.
 */
export function isAuthorizeToken(token: string): boolean {
  return (
    (token.length <= MAX_JWT_LENGTH && JWT_SHAPE.test(token)) ||
    PAT_SHAPE.test(token)
  );
}
