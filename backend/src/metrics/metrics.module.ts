import { Global, Module } from '@nestjs/common';
import { MetricsController } from './metrics.controller';
import { KolibriMetrics } from './kolibri-metrics';

@Global()
@Module({
  controllers: [MetricsController],
  providers: [KolibriMetrics],
  exports: [KolibriMetrics],
})
export class MetricsModule {}
