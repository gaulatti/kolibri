import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import { DataSource, type DataSource as DataSourceRef } from 'typeorm';
import { Public } from '../auth/public.decorator';
import {
  KolibriMetrics,
  type KolibriMetrics as KolibriMetricsRef,
  PROMETHEUS_CONTENT_TYPE,
} from './kolibri-metrics';
import { MetricsTokenGuard } from './metrics-token.guard';

@Controller('metrics')
export class MetricsController {
  constructor(
    @Inject(KolibriMetrics) private readonly metrics: KolibriMetricsRef,
    @Inject(DataSource) private readonly dataSource: DataSourceRef,
  ) {}

  @Get()
  @Public()
  @UseGuards(MetricsTokenGuard)
  @Header('Content-Type', PROMETHEUS_CONTENT_TYPE)
  async scrape() {
    this.metrics.setDatabaseReady(await databaseReady(this.dataSource));
    return this.metrics.render();
  }
}

async function databaseReady(dataSource: DataSourceRef): Promise<boolean> {
  if (!dataSource.isInitialized) return false;
  try {
    await dataSource.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
