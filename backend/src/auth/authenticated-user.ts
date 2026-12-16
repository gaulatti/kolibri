import type { Request } from 'express';

export type AuthenticatedUser = {
  userReferenceId: string;
  cognitoSub: string;
  // Seconds since epoch of the most recent interactive sign-in (Cognito auth_time).
  authTime?: number;
};

export type AuthenticatedRequest = Request & {
  user: AuthenticatedUser;
};
