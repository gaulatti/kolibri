import { Injectable } from '@nestjs/common';

/**
 * Port for Pompeii's Authorize call. The production binding is the gRPC client
 * that wraps the vendored authorization.proto; until that binding exists the
 * default below answers "undecidable", so /mcp fails closed with 503.
 */
export type PompeiiAuthorization =
  | { decision: 'allow'; subject: string; scopes: string[] }
  | { decision: 'deny' }
  | { decision: 'undecidable' };

export interface PompeiiAuthorizer {
  authorize(token: string): Promise<PompeiiAuthorization>;
}

@Injectable()
export class UnconfiguredPompeiiAuthorizer implements PompeiiAuthorizer {
  authorize(): Promise<PompeiiAuthorization> {
    return Promise.resolve({ decision: 'undecidable' });
  }
}
