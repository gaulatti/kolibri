import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../../auth/authenticated-user';

/**
 * Tracks requests per authenticated user. Requests that reach the throttler
 * without a verified user (public routes, failed authentication) are tracked
 * by client address. Register it after the authentication guard so that
 * `request.user` is already set when the tracker runs.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(
    request: Record<string, unknown>,
  ): Promise<string> {
    const user = (request as Partial<AuthenticatedRequest>).user;
    if (user?.userReferenceId) return `user:${user.userReferenceId}`;
    return `ip:${await super.getTracker(request)}`;
  }
}
