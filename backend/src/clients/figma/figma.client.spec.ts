import { KolibriMetrics } from '../../metrics/kolibri-metrics';
import {
  FIGMA_MAX_RESPONSE_BYTES,
  FIGMA_REQUEST_TIMEOUT_MS,
  FigmaClient,
  FigmaRequestError,
  FigmaResponseTooLargeError,
  readLimitedBody,
} from './figma.client';

/** A fetch that never answers and rejects with the signal's reason once aborted. */
function unansweredFetch(): jest.SpyInstance {
  return jest.spyOn(global, 'fetch').mockImplementation(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) return reject(signal.reason as Error);
        signal?.addEventListener('abort', () => reject(signal.reason as Error));
      }),
  );
}

describe('FigmaClient', () => {
  let metrics: KolibriMetrics;

  beforeEach(() => {
    metrics = new KolibriMetrics();
  });

  afterEach(() => jest.restoreAllMocks());

  it('counts every Figma attempt by outcome, including network failures', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ document: {} })))
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockRejectedValueOnce(new TypeError('network down'));

    await new FigmaClient(metrics).loadFile('file-key', 'figma-token');
    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).rejects.toThrow();
    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).rejects.toThrow('network down');

    expect(request).toHaveBeenCalledTimes(3);
    expect(metrics.render()).toContain(
      'kolibri_figma_requests_total{result="succeeded"} 1',
    );
    expect(metrics.render()).toContain(
      'kolibri_figma_requests_total{result="failed"} 2',
    );
  });

  it('requests vector geometry paths with the file snapshot', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ document: {} })));

    await new FigmaClient(metrics).loadFile('file/key', 'figma-token');

    expect(request).toHaveBeenCalledWith(
      'https://api.figma.com/v1/files/file%2Fkey?geometry=paths',
      {
        headers: { 'X-Figma-Token': 'figma-token' },
        signal: expect.any(AbortSignal) as unknown,
      },
    );
  });

  it('bounds each request with the 30 second Figma timeout', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ document: {} })));

    await new FigmaClient(metrics).loadFile('file-key', 'figma-token');

    expect(FIGMA_REQUEST_TIMEOUT_MS).toBe(30_000);
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(request).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        signal: expect.any(AbortSignal) as unknown,
      }),
    );
  });

  it('fails the file request when Figma does not answer within the timeout', async () => {
    const controller = new AbortController();
    jest.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    unansweredFetch();

    const pending = new FigmaClient(metrics)
      .loadFile('file-key', 'figma-token')
      .catch((error: unknown) => error);
    controller.abort(new DOMException('timed out', 'TimeoutError'));

    await expect(pending).resolves.toMatchObject({ name: 'TimeoutError' });
  });

  it('retries an image request that times out before giving up', async () => {
    const controllers = [
      new AbortController(),
      new AbortController(),
      new AbortController(),
    ];
    jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValueOnce(controllers[0].signal)
      .mockReturnValueOnce(controllers[1].signal)
      .mockReturnValueOnce(controllers[2].signal);
    const request = unansweredFetch();
    controllers.forEach((controller) =>
      controller.abort(new DOMException('timed out', 'TimeoutError')),
    );

    await expect(
      new FigmaClient(metrics).loadImageAssets('file-key', 'figma-token', [
        'imageRef',
      ]),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('rejects a file response whose declared size exceeds the cap', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response('{}', {
        headers: {
          'content-length': String(FIGMA_MAX_RESPONSE_BYTES + 1),
        },
      }),
    );

    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).rejects.toBeInstanceOf(FigmaResponseTooLargeError);
  });

  it('reports a failed response whose body is too large to read without its body text', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response('x', {
        status: 500,
        statusText: 'Internal Server Error',
        headers: {
          'content-length': String(FIGMA_MAX_RESPONSE_BYTES + 1),
        },
      }),
    );

    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).rejects.toMatchObject({
      name: 'FigmaRequestError',
      statusCode: 500,
      stderr: 'Internal Server Error',
    });
  });

  it('parses a file response within the size cap', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ name: 'Fixture', document: {} })),
      );

    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).resolves.toEqual({ name: 'Fixture', document: {} });
  });

  it('rejects an image asset whose declared size exceeds the cap', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            meta: { images: { imageRef: 'https://images.example/asset' } },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response('x', {
          headers: { 'content-length': String(FIGMA_MAX_RESPONSE_BYTES + 1) },
        }),
      );

    await expect(
      new FigmaClient(metrics).loadImageAssets('file-key', 'figma-token', [
        'imageRef',
      ]),
    ).rejects.toBeInstanceOf(FigmaResponseTooLargeError);
  });

  it('reads a body in full when it is within the limit', async () => {
    await expect(
      readLimitedBody(new Response(new Uint8Array([1, 2, 3])), 3),
    ).resolves.toEqual(Buffer.from([1, 2, 3]));
  });

  it('reads an empty body as an empty buffer', async () => {
    await expect(readLimitedBody(new Response(null), 3)).resolves.toEqual(
      Buffer.alloc(0),
    );
  });

  it('stops reading a streamed body as soon as it exceeds the limit', async () => {
    const cancel = jest.fn().mockResolvedValue(undefined);
    const reader = {
      read: jest
        .fn()
        .mockResolvedValueOnce({ done: false, value: new Uint8Array(2) })
        .mockResolvedValueOnce({ done: false, value: new Uint8Array(2) }),
      cancel,
    };
    const response = {
      headers: new Headers(),
      body: { getReader: () => reader },
    } as unknown as Response;

    await expect(readLimitedBody(response, 3)).rejects.toBeInstanceOf(
      FigmaResponseTooLargeError,
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('treats a non-numeric Content-Length as unknown and reads the body', async () => {
    await expect(
      readLimitedBody(
        new Response(new Uint8Array([9]), {
          headers: { 'content-length': 'not-a-number' },
        }),
        1,
      ),
    ).resolves.toEqual(Buffer.from([9]));
  });

  it('preserves sanitized HTTP failure context', async () => {
    const token = 'figd_sensitive-token-value-123456';
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: `denied ${token}` }), {
        status: 403,
      }),
    );

    let failure: unknown;
    try {
      await new FigmaClient(metrics).loadFile('file-key', token);
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      name: 'FigmaRequestError',
      statusCode: 403,
      command: 'GET Figma file',
    });
    expect(JSON.stringify(failure)).toContain('denied');
    expect(JSON.stringify(failure)).not.toContain(token);
  });

  it('retries transient image requests', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            meta: { images: { imageRef: 'https://images.example/asset' } },
          }),
        ),
      )
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));

    await expect(
      new FigmaClient(metrics).loadImageAssets('file-key', 'figma-token', [
        'imageRef',
      ]),
    ).resolves.toEqual([{ imageRef: 'imageRef', contentBase64: 'AQID' }]);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('returns no images without a network request', async () => {
    const request = jest.spyOn(global, 'fetch');
    await expect(
      new FigmaClient(metrics).loadImageAssets('file', 'token', []),
    ).resolves.toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    [
      new Response('manifest denied', { status: 403 }),
      'GET Figma image manifest',
    ],
    [new Response('server error', { status: 500 }), 'GET Figma image manifest'],
  ])('reports image manifest failures', async (response, command) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(response);
    await expect(
      new FigmaClient(metrics).loadImageAssets('file', 'token', ['ref']),
    ).rejects.toMatchObject({ command });
  });

  it('reports missing image references and failed asset downloads', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ meta: { images: {} } })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ meta: { images: { ref: 'https://asset.test' } } }),
        ),
      )
      .mockResolvedValueOnce(new Response('asset denied', { status: 404 }));
    const client = new FigmaClient(metrics);
    await expect(
      client.loadImageAssets('file', 'token', ['ref']),
    ).rejects.toThrow('unavailable');
    await expect(
      client.loadImageAssets('file', 'token', ['ref']),
    ).rejects.toMatchObject({ command: 'GET Figma image asset ref' });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('throws the final network error after all retry attempts', async () => {
    jest.useFakeTimers();
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('offline'));
    const pending = new FigmaClient(metrics).loadImageAssets('file', 'token', [
      'ref',
    ]);
    const rejection = expect(pending).rejects.toThrow('offline');
    await jest.runAllTimersAsync();
    await rejection;
    jest.useRealTimers();
  });

  it('loads a local JSON fixture', async () => {
    await expect(
      new FigmaClient(metrics).loadFixture('package.json'),
    ).resolves.toMatchObject({ name: 'backend' });
  });

  it('falls back to the status text, then to no detail, when the error body is empty', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response('', { status: 404, statusText: 'Not Found' }),
      )
      .mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).rejects.toMatchObject({ statusCode: 404, stderr: 'Not Found' });
    await expect(
      new FigmaClient(metrics).loadFile('file-key', 'figma-token'),
    ).rejects.toMatchObject({ statusCode: 404, stderr: undefined });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('describes a request error with the default command', () => {
    expect(new FigmaRequestError(500).message).toBe(
      'GET Figma file failed with HTTP 500',
    );
  });
});
