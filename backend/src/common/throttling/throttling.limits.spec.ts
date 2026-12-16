import {
  DEFAULT_REQUESTS_PER_MINUTE,
  DEFAULT_RUN_CREATES_PER_MINUTE,
  requestsPerMinute,
  runCreatesPerMinute,
} from './throttling.limits';

describe('throttling limits', () => {
  it('defaults to 60 requests and 10 run creations per minute', () => {
    expect(requestsPerMinute({})).toBe(DEFAULT_REQUESTS_PER_MINUTE);
    expect(runCreatesPerMinute({})).toBe(DEFAULT_RUN_CREATES_PER_MINUTE);
    expect(requestsPerMinute({})).toBe(60);
    expect(runCreatesPerMinute({})).toBe(10);
  });

  it('reads both limits from the environment', () => {
    const environment = {
      API_REQUESTS_PER_MINUTE: '120',
      RUN_CREATES_PER_MINUTE: '4',
    };
    expect(requestsPerMinute(environment)).toBe(120);
    expect(runCreatesPerMinute(environment)).toBe(4);
  });

  it('rejects a limit that is not a positive integer', () => {
    expect(() => requestsPerMinute({ API_REQUESTS_PER_MINUTE: '0' })).toThrow(
      'API_REQUESTS_PER_MINUTE must be a positive integer',
    );
    expect(() =>
      runCreatesPerMinute({ RUN_CREATES_PER_MINUTE: 'ten' }),
    ).toThrow('RUN_CREATES_PER_MINUTE must be a positive integer');
  });
});
