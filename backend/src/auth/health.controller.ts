import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, type DataSource as DataSourceRef } from 'typeorm';
import { Public } from './public.decorator';

export const HEALTH_DATABASE_TIMEOUT_MS = 2_000;

@Controller('health')
export class HealthController {
  // Type-only alias: a value-typed parameter makes ts-jest emit an Object
  // fallback that no test can reach. @Inject keeps the DI token.
  constructor(@Inject(DataSource) private readonly dataSource: DataSourceRef) {}

  @Get()
  @Public()
  // No explicit Promise return type, for the same reason as above.
  async health() {
    if (await this.databaseReachable()) return { status: 'ok' as const };
    throw new ServiceUnavailableException({ status: 'unavailable' });
  }

  private async databaseReachable(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), HEALTH_DATABASE_TIMEOUT_MS);
    });
    const probe = this.dataSource.query('SELECT 1').then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([probe, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
