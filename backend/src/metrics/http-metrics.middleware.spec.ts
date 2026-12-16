import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import type { KolibriMetrics } from './kolibri-metrics';
import { httpMetricsMiddleware } from './http-metrics.middleware';

function fakeResponse(statusCode = 200): Response & EventEmitter {
  return Object.assign(new EventEmitter(), {
    statusCode,
  }) as unknown as Response & EventEmitter;
}

describe('httpMetricsMiddleware', () => {
  let recordHttpRequest: jest.Mock;
  let metrics: KolibriMetrics;
  let next: jest.Mock;
  const nextFunction = (): NextFunction => next;

  beforeEach(() => {
    recordHttpRequest = jest.fn();
    metrics = { recordHttpRequest } as unknown as KolibriMetrics;
    next = jest.fn();
  });

  afterEach(() => jest.restoreAllMocks());

  it('passes the request on and records the matched route template when the response finishes', () => {
    jest
      .spyOn(performance, 'now')
      .mockReturnValueOnce(1000)
      .mockReturnValueOnce(1250);
    const request = {
      method: 'GET',
      route: { path: '/design-systems/:id' },
    } as unknown as Request;
    const response = fakeResponse(200);

    httpMetricsMiddleware(metrics)(request, response, nextFunction());

    expect(next).toHaveBeenCalledTimes(1);
    expect(recordHttpRequest).not.toHaveBeenCalled();
    response.emit('finish');
    expect(recordHttpRequest).toHaveBeenCalledWith(
      'GET',
      '/design-systems/:id',
      200,
      0.25,
    );
  });

  it('labels requests that matched no route as unmatched, never by URL', () => {
    const request = {
      method: 'GET',
      url: '/no/such/path?secret=1',
    } as unknown as Request;
    const response = fakeResponse(404);

    httpMetricsMiddleware(metrics)(request, response, nextFunction());
    response.emit('finish');

    expect(recordHttpRequest).toHaveBeenCalledWith(
      'GET',
      'unmatched',
      404,
      expect.any(Number),
    );
  });

  it('treats a route without a string path as unmatched', () => {
    const request = {
      method: 'POST',
      route: { path: /abc/ },
    } as unknown as Request;
    const response = fakeResponse(401);

    httpMetricsMiddleware(metrics)(request, response, nextFunction());
    response.emit('finish');

    expect(recordHttpRequest).toHaveBeenCalledWith(
      'POST',
      'unmatched',
      401,
      expect.any(Number),
    );
  });
});
