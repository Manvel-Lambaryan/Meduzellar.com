import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseHealthService } from './database-health.service.js';
import { HealthController } from './health.controller.js';
import { DenyByDefaultGuard } from './security.js';

@Module({
  controllers: [HealthController],
  providers: [DatabaseHealthService, { provide: APP_GUARD, useClass: DenyByDefaultGuard }],
})
export class AppModule {}
