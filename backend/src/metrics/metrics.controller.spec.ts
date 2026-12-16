import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { DataSource } from 'typeorm';
import { IS_PUBLIC_ROUTE } from '../auth/auth.constants';
import { KolibriMetrics, PROMETHEUS_CONTENT_TYPE } from './kolibri-metrics';
import { MetricsController } from './metrics.controller';
import { MetricsTokenGuard } from './metrics-token.guard';

describe('MetricsController', () => {
  let query: jest.Mock;
  let dataSource: { isInitialized: boolean; query: jest.Mock };
  let metrics: KolibriMetrics;
  let controller: MetricsController;

  beforeEach(() => {
    query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
    dataSource = { isInitialized: true, query };
    metrics = new KolibriMetrics();
    controller = new MetricsController(
      metrics,
      dataSource as unknown as DataSource,
    );
  });

  it('is served at /metrics, public for the Cognito guard and token-guarded', () => {
    const scrape = Object.getOwnPropertyDescriptor(
      MetricsController.prototype,
      'scrape',
    )?.value as object;
    expect(Reflect.getMetadata(PATH_METADATA, MetricsController)).toBe(
      'metrics',
    );
    expect(Reflect.getMetadata(IS_PUBLIC_ROUTE, scrape)).toBe(true);
    expect(Reflect.getMetadata(GUARDS_METADATA, scrape)).toEqual([
      MetricsTokenGuard,
    ]);
  });

  it('reports the database ready after a successful probe', async () => {
    const output = await controller.scrape();

    expect(query).toHaveBeenCalledWith('SELECT 1');
    expect(output).toContain('kolibri_database_ready 1');
    expect(output).toContain('# TYPE kolibri_generation_runs_active gauge');
  });

  it('reports the database not ready when the probe fails', async () => {
    query.mockRejectedValue(new Error('connection refused'));

    const output = await controller.scrape();

    expect(output).toContain('kolibri_database_ready 0');
    expect(output).not.toContain('connection refused');
  });

  it('reports the database not ready without probing when the data source is not initialized', async () => {
    dataSource.isInitialized = false;

    const output = await controller.scrape();

    expect(query).not.toHaveBeenCalled();
    expect(output).toContain('kolibri_database_ready 0');
  });

  it('exposes the Prometheus text content type', () => {
    expect(PROMETHEUS_CONTENT_TYPE).toBe(
      'text/plain; version=0.0.4; charset=utf-8',
    );
  });
});
