import { ServiceUnavailableException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  HealthController,
  HEALTH_DATABASE_TIMEOUT_MS,
} from './health.controller';

describe('HealthController', () => {
  const query = jest.fn();
  const controller = new HealthController({ query } as unknown as DataSource);

  beforeEach(() => {
    query.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('answers ok when the database responds to SELECT 1', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);

    await expect(controller.health()).resolves.toEqual({ status: 'ok' });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('answers 503 unavailable when the database query fails', async () => {
    query.mockRejectedValue(new Error('connection refused'));

    const failure = await controller.health().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect((failure as ServiceUnavailableException).getStatus()).toBe(503);
    expect((failure as ServiceUnavailableException).getResponse()).toEqual({
      status: 'unavailable',
    });
  });

  it('answers 503 unavailable when the database does not respond within the timeout', async () => {
    jest.useFakeTimers();
    query.mockReturnValue(new Promise(() => undefined));

    const pending = controller.health().catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(HEALTH_DATABASE_TIMEOUT_MS);

    const failure = await pending;
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect((failure as ServiceUnavailableException).getResponse()).toEqual({
      status: 'unavailable',
    });
  });

  it('clears its timeout once the database has answered', async () => {
    jest.useFakeTimers();
    query.mockResolvedValue([{ '?column?': 1 }]);

    await expect(controller.health()).resolves.toEqual({ status: 'ok' });
    expect(jest.getTimerCount()).toBe(0);
  });
});
