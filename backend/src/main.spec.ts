/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- these specs load modules in isolation with require() to control evaluation order */
const create = jest.fn();

jest.mock('dotenv/config', () => ({}));
jest.mock('@nestjs/core', () => ({
  NestFactory: { create: (...args: unknown[]) => create(...args) },
}));
jest.mock('./app.module', () => ({ AppModule: class AppModule {} }));
const helmetMiddleware = jest.fn();
const helmet = jest.fn<unknown, unknown[]>(() => helmetMiddleware);
jest.mock('helmet', () => ({
  __esModule: true,
  default: (...args: unknown[]) => helmet(...args),
}));
const applyProductionEnvironment = jest.fn().mockResolvedValue(undefined);
jest.mock('./config/production-environment', () => ({
  applyProductionEnvironment: (...args: unknown[]) =>
    applyProductionEnvironment(...args),
}));

describe('bootstrap', () => {
  const saved = { ...process.env };
  const metricsRegistry = { recordHttpRequest: jest.fn() };
  const app = {
    use: jest.fn(),
    get: jest.fn(() => metricsRegistry),
    useGlobalPipes: jest.fn(),
    enableCors: jest.fn(),
    listen: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    create.mockResolvedValue(app);
    applyProductionEnvironment.mockResolvedValue(undefined);
    app.listen.mockResolvedValue(undefined);
    process.env.CORS_ALLOWED_ORIGINS = 'https://frontend.example';
    delete process.env.PORT;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.exitCode = undefined;
    jest.restoreAllMocks();
  });

  afterAll(() => {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, saved);
  });

  async function boot(): Promise<void> {
    jest.isolateModules(() => {
      require('./main');
    });
    await new Promise((resolve) => setImmediate(resolve));
  }

  it('uses the configured origin and port 3000 when PORT is unset', async () => {
    await boot();
    expect(create).toHaveBeenCalledTimes(1);
    expect(app.get).toHaveBeenCalledWith(expect.any(Function));
    expect(app.use).toHaveBeenCalledWith(helmetMiddleware);
    expect(app.use).toHaveBeenCalledTimes(2);
    expect(app.useGlobalPipes).toHaveBeenCalledTimes(1);
    expect(app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ['https://frontend.example'],
        allowedHeaders: ['Authorization', 'Content-Type'],
      }),
    );
    expect(app.listen).toHaveBeenCalledWith(3000);
  });

  it('refuses to start without a configured frontend origin', async () => {
    for (const value of [undefined, '', ' , ']) {
      jest.clearAllMocks();
      process.exitCode = undefined;
      if (value === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
      else process.env.CORS_ALLOWED_ORIGINS = value;
      await boot();
      expect(create).not.toHaveBeenCalled();
      expect(app.enableCors).not.toHaveBeenCalled();
      expect(app.listen).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    }
  });

  it('applies the production settings before the application is created', async () => {
    const order: string[] = [];
    applyProductionEnvironment.mockImplementation(() => {
      order.push('settings');
      return Promise.resolve();
    });
    create.mockImplementation(() => {
      order.push('create');
      return Promise.resolve(app);
    });
    await boot();
    expect(order).toEqual(['settings', 'create']);
  });

  it('honors configured origins (trimmed, empties dropped) and PORT', async () => {
    process.env.CORS_ALLOWED_ORIGINS =
      ' https://a.example , ,https://b.example';
    process.env.PORT = '4100';
    await boot();
    expect(app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ['https://a.example', 'https://b.example'],
      }),
    );
    expect(app.listen).toHaveBeenCalledWith(4100);
  });
});
