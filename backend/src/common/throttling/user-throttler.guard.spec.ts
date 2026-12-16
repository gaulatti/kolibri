/* eslint-disable @typescript-eslint/unbound-method -- route handlers are read only to resolve their throttle metadata; they are never invoked unbound */
import type { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerException,
  ThrottlerModule,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../../auth/authenticated-user';
import { GenerationController } from '../../generation/generation.controller';
import { UserThrottlerGuard } from './user-throttler.guard';
import { THROTTLE_WINDOW_MS } from './throttling.limits';

type Hits = Map<string, number>;

/** In-memory stand-in for the throttler storage: counts hits per key and blocks past the limit. */
function countingStorage(): { storage: ThrottlerStorage; keys: string[] } {
  const hits: Hits = new Map();
  const keys: string[] = [];
  const storage = {
    increment: jest.fn((key: string, ttl: number, limit: number) => {
      keys.push(key);
      const totalHits = (hits.get(key) ?? 0) + 1;
      hits.set(key, totalHits);
      return Promise.resolve({
        totalHits,
        timeToExpire: ttl,
        isBlocked: totalHits > limit,
        timeToBlockExpire: totalHits > limit ? ttl : 0,
      });
    }),
  } as unknown as ThrottlerStorage;
  return { storage, keys };
}

function contextFor(
  handler: (...args: unknown[]) => unknown,
  request: Partial<AuthenticatedRequest>,
): ExecutionContext {
  const response = { header: jest.fn(), setHeader: jest.fn() };
  return {
    getClass: () => GenerationController,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
}

function userRequest(userReferenceId: string): Partial<AuthenticatedRequest> {
  return {
    ip: '198.51.100.10',
    headers: {},
    user: { userReferenceId, cognitoSub: `sub-${userReferenceId}` },
  };
}

function anonymousRequest(ip: string): Partial<AuthenticatedRequest> {
  return { ip, headers: {} };
}

async function outcome(
  guard: UserThrottlerGuard,
  context: ExecutionContext,
): Promise<'allowed' | number> {
  try {
    await guard.canActivate(context);
    return 'allowed';
  } catch (error) {
    if (error instanceof ThrottlerException) return error.getStatus();
    throw error;
  }
}

describe('UserThrottlerGuard', () => {
  const saved = {
    API_REQUESTS_PER_MINUTE: process.env.API_REQUESTS_PER_MINUTE,
    RUN_CREATES_PER_MINUTE: process.env.RUN_CREATES_PER_MINUTE,
  };

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  function guardWith(storage: ThrottlerStorage): UserThrottlerGuard {
    return new UserThrottlerGuard(
      {
        throttlers: [
          {
            name: 'default',
            ttl: THROTTLE_WINDOW_MS,
            limit: () => Number(process.env.API_REQUESTS_PER_MINUTE ?? 60),
          },
        ],
      },
      storage,
      new Reflector(),
    );
  }

  it('resolves through Nest dependency injection with the throttler options and storage', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: THROTTLE_WINDOW_MS, limit: 60 }],
        }),
      ],
      providers: [UserThrottlerGuard],
    }).compile();

    expect(moduleRef.get(UserThrottlerGuard)).toBeInstanceOf(
      UserThrottlerGuard,
    );
    await moduleRef.close();
  });

  it('answers 429 once one user exceeds the per-minute request limit', async () => {
    process.env.API_REQUESTS_PER_MINUTE = '2';
    const { storage } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.history;

    expect(
      await outcome(guard, contextFor(handler, userRequest('user-a'))),
    ).toBe('allowed');
    expect(
      await outcome(guard, contextFor(handler, userRequest('user-a'))),
    ).toBe('allowed');
    expect(
      await outcome(guard, contextFor(handler, userRequest('user-a'))),
    ).toBe(429);
  });

  it('counts each authenticated user separately', async () => {
    process.env.API_REQUESTS_PER_MINUTE = '1';
    const { storage, keys } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.history;

    expect(
      await outcome(guard, contextFor(handler, userRequest('user-a'))),
    ).toBe('allowed');
    expect(
      await outcome(guard, contextFor(handler, userRequest('user-b'))),
    ).toBe('allowed');
    expect(
      await outcome(guard, contextFor(handler, userRequest('user-a'))),
    ).toBe(429);
    expect(new Set(keys).size).toBe(2);
  });

  it('counts a request without a verified user by client address', async () => {
    process.env.API_REQUESTS_PER_MINUTE = '1';
    const { storage, keys } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.history;

    expect(
      await outcome(
        guard,
        contextFor(handler, anonymousRequest('203.0.113.7')),
      ),
    ).toBe('allowed');
    expect(
      await outcome(
        guard,
        contextFor(handler, anonymousRequest('203.0.113.7')),
      ),
    ).toBe(429);
    expect(
      await outcome(
        guard,
        contextFor(handler, anonymousRequest('203.0.113.8')),
      ),
    ).toBe('allowed');
    expect(new Set(keys).size).toBe(2);
  });

  it('keys a user and an address that happen to share a value apart', async () => {
    const { storage, keys } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.history;

    await outcome(guard, contextFor(handler, userRequest('shared-value')));
    await outcome(guard, contextFor(handler, anonymousRequest('shared-value')));

    expect(new Set(keys).size).toBe(2);
  });

  it('limits run creation to 10 requests per minute by default', async () => {
    delete process.env.RUN_CREATES_PER_MINUTE;
    delete process.env.API_REQUESTS_PER_MINUTE;
    const { storage } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.generate;

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      expect(
        await outcome(guard, contextFor(handler, userRequest('creator'))),
      ).toBe('allowed');
    }
    expect(
      await outcome(guard, contextFor(handler, userRequest('creator'))),
    ).toBe(429);
  });

  it('honours RUN_CREATES_PER_MINUTE from the environment', async () => {
    process.env.RUN_CREATES_PER_MINUTE = '1';
    const { storage } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.generate;

    expect(
      await outcome(guard, contextFor(handler, userRequest('creator'))),
    ).toBe('allowed');
    expect(
      await outcome(guard, contextFor(handler, userRequest('creator'))),
    ).toBe(429);
  });

  it('applies the general limit, not the run-creation limit, to other routes', async () => {
    process.env.RUN_CREATES_PER_MINUTE = '1';
    const { storage } = countingStorage();
    const guard = guardWith(storage);
    const handler = GenerationController.prototype.history;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect(
        await outcome(guard, contextFor(handler, userRequest('reader'))),
      ).toBe('allowed');
    }
  });
});
