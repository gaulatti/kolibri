import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Request } from 'express';

export const METRICS_TOKEN_FILE_ENV = 'METRICS_TOKEN_FILE';

const METRICS_UNAVAILABLE = 'Metrics are not available';

/**
 * Guards GET /metrics with a bearer token read from METRICS_TOKEN_FILE on each
 * request, so the token can rotate without a restart. A missing, unreadable or
 * empty token file fails closed with 503; a wrong or absent bearer gets 401.
 */
@Injectable()
export class MetricsTokenGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const expected = await readExpectedToken();
    const request = context.switchToHttp().getRequest<Request>();
    const presented = bearerToken(request.headers.authorization);
    if (presented === undefined || !tokensMatch(presented, expected)) {
      throw new UnauthorizedException('Metrics token required');
    }
    return true;
  }
}

async function readExpectedToken(): Promise<string> {
  const path = process.env[METRICS_TOKEN_FILE_ENV]?.trim();
  if (!path) throw new ServiceUnavailableException(METRICS_UNAVAILABLE);
  let token: string;
  try {
    token = (await readFile(path, 'utf8')).trim();
  } catch {
    throw new ServiceUnavailableException(METRICS_UNAVAILABLE);
  }
  if (!token) throw new ServiceUnavailableException(METRICS_UNAVAILABLE);
  return token;
}

function bearerToken(authorization: string | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec((authorization ?? '').trim());
  return match?.[1];
}

function tokensMatch(presented: string, expected: string): boolean {
  return timingSafeEqual(digest(presented), digest(expected));
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
