import {
  type ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import {
  METRICS_TOKEN_FILE_ENV,
  MetricsTokenGuard,
} from './metrics-token.guard';

jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }));

const readFileMock = readFile as unknown as jest.Mock;
const TOKEN_PATH = '/run/secrets/metrics-token';
const TOKEN = 'metrics-token-value-0123456789';

function context(authorization?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: authorization ? { authorization } : {} }),
    }),
  } as unknown as ExecutionContext;
}

describe('MetricsTokenGuard', () => {
  const savedPath = process.env[METRICS_TOKEN_FILE_ENV];
  let guard: MetricsTokenGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env[METRICS_TOKEN_FILE_ENV] = TOKEN_PATH;
    readFileMock.mockResolvedValue(`${TOKEN}\n`);
    guard = new MetricsTokenGuard();
  });

  afterAll(() => {
    if (savedPath === undefined) delete process.env[METRICS_TOKEN_FILE_ENV];
    else process.env[METRICS_TOKEN_FILE_ENV] = savedPath;
  });

  it('allows a request whose bearer token matches the trimmed token file', async () => {
    await expect(guard.canActivate(context(`Bearer ${TOKEN}`))).resolves.toBe(
      true,
    );
    expect(readFileMock).toHaveBeenCalledWith(TOKEN_PATH, 'utf8');
  });

  it('accepts the bearer scheme case-insensitively', async () => {
    await expect(guard.canActivate(context(`bearer ${TOKEN}`))).resolves.toBe(
      true,
    );
  });

  it('answers 503 when METRICS_TOKEN_FILE is not configured', async () => {
    delete process.env[METRICS_TOKEN_FILE_ENV];

    await expect(guard.canActivate(context(`Bearer ${TOKEN}`))).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(readFileMock).not.toHaveBeenCalled();
  });

  it('answers 503 when METRICS_TOKEN_FILE is only whitespace', async () => {
    process.env[METRICS_TOKEN_FILE_ENV] = '   ';

    await expect(guard.canActivate(context(`Bearer ${TOKEN}`))).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(readFileMock).not.toHaveBeenCalled();
  });

  it('answers 503 when the token file is missing or unreadable', async () => {
    readFileMock.mockRejectedValue(
      Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }),
    );

    await expect(guard.canActivate(context(`Bearer ${TOKEN}`))).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('answers 503 when the token file is empty', async () => {
    readFileMock.mockResolvedValue(' \n');

    await expect(guard.canActivate(context(`Bearer ${TOKEN}`))).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('answers 503 even without a bearer when the token file is missing', async () => {
    readFileMock.mockRejectedValue(new Error('ENOENT'));

    await expect(guard.canActivate(context())).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('answers 401 when no Authorization header is sent', async () => {
    await expect(guard.canActivate(context())).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('answers 401 for a malformed Authorization header', async () => {
    await expect(guard.canActivate(context(`Basic ${TOKEN}`))).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(context('Bearer one two'))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('answers 401 for a wrong bearer token, including a prefix of the real one', async () => {
    await expect(
      guard.canActivate(context('Bearer wrong-token')),
    ).rejects.toThrow(UnauthorizedException);
    await expect(
      guard.canActivate(context(`Bearer ${TOKEN.slice(0, 10)}`)),
    ).rejects.toThrow(UnauthorizedException);
  });
});
