import { Injectable } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { KolibriMetrics } from '../../metrics/kolibri-metrics';
import { sanitizeLogText } from '../../observability/safe-error';
import type { FigmaFile, FigmaImageAsset } from './figma.types';

/** Upper bound for one Figma request, including reading its body. */
export const FIGMA_REQUEST_TIMEOUT_MS = 30_000;
/** Largest response body accepted from Figma or its asset CDN. */
export const FIGMA_MAX_RESPONSE_BYTES = 256 * 1024 * 1024;

export class FigmaResponseTooLargeError extends Error {
  override readonly name = 'FigmaResponseTooLargeError';

  constructor(readonly maxBytes: number) {
    super(`Figma response exceeded ${maxBytes} bytes`);
  }
}

export class FigmaRequestError extends Error {
  override readonly name = 'FigmaRequestError';

  constructor(
    readonly statusCode: number,
    readonly command = 'GET Figma file',
    readonly stderr?: string,
  ) {
    super(`${command} failed with HTTP ${statusCode}`);
  }
}

@Injectable()
export class FigmaClient {
  constructor(private readonly metrics: KolibriMetrics) {}

  async loadFile(fileKey: string, token: string): Promise<FigmaFile> {
    const response = await this.fetchFigma(
      `https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}?geometry=paths`,
      {
        headers: { 'X-Figma-Token': token },
        signal: AbortSignal.timeout(FIGMA_REQUEST_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      throw await figmaResponseError(response, 'GET Figma file', token);
    }

    const body = await readLimitedBody(response, FIGMA_MAX_RESPONSE_BYTES);
    return JSON.parse(body.toString('utf8')) as FigmaFile;
  }

  async loadImageAssets(
    fileKey: string,
    token: string,
    imageReferences: string[],
  ): Promise<FigmaImageAsset[]> {
    if (!imageReferences.length) return [];
    const response = await this.fetchWithRetry(
      `https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}/images`,
      { headers: { 'X-Figma-Token': token } },
    );
    if (!response.ok) {
      throw await figmaResponseError(
        response,
        'GET Figma image manifest',
        token,
      );
    }
    const result = (await response.json()) as {
      meta?: { images?: Record<string, string | null> };
    };
    return Promise.all(
      imageReferences.map(async (imageRef) => {
        const url = result.meta?.images?.[imageRef];
        if (!url) {
          throw new Error(
            `Figma image asset is unavailable for reference ${imageRef}`,
          );
        }
        const image = await this.fetchWithRetry(url);
        if (!image.ok) {
          throw await figmaResponseError(
            image,
            `GET Figma image asset ${imageRef}`,
            token,
          );
        }
        return {
          imageRef,
          contentBase64: (
            await readLimitedBody(image, FIGMA_MAX_RESPONSE_BYTES)
          ).toString('base64'),
        };
      }),
    );
  }

  /** Every request sent to Figma passes here so kolibri_figma_requests_total counts each attempt. */
  private async fetchFigma(
    input: string,
    init?: RequestInit,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      this.metrics.recordFigmaRequest('failed');
      throw error;
    }
    this.metrics.recordFigmaRequest(response.ok ? 'succeeded' : 'failed');
    return response;
  }

  private async fetchWithRetry(
    input: string,
    init?: RequestInit,
  ): Promise<Response> {
    const attempts = 3;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await this.fetchFigma(input, {
          ...init,
          signal: AbortSignal.timeout(FIGMA_REQUEST_TIMEOUT_MS),
        });
        if (
          attempt === attempts ||
          (response.status !== 429 && response.status < 500)
        ) {
          return response;
        }
      } catch (error) {
        if (attempt === attempts) throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, 100 * 2 ** (attempt - 1)),
      );
    }
  }

  async loadFixture(filePath: string): Promise<FigmaFile> {
    const json = await readFile(filePath, 'utf8');
    return JSON.parse(json) as FigmaFile;
  }
}

/**
 * Reads a response body into memory, refusing bodies larger than maxBytes.
 * The declared Content-Length is checked first, then the streamed bytes, so an
 * oversized body is rejected even when the server does not declare its size.
 */
export async function readLimitedBody(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new FigmaResponseTooLargeError(maxBytes);
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new FigmaResponseTooLargeError(maxBytes);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

async function figmaResponseError(
  response: Response,
  command: string,
  token: string,
): Promise<FigmaRequestError> {
  const body = await readLimitedBody(response, FIGMA_MAX_RESPONSE_BYTES).then(
    (buffer) => sanitizeLogText(buffer.toString('utf8'), [token]),
    () => '',
  );
  return new FigmaRequestError(
    response.status,
    command,
    body || response.statusText || undefined,
  );
}
