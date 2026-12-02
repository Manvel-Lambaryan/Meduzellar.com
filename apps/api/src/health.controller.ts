import { Controller, Get } from '@nestjs/common';
import { DatabaseHealthService } from './database-health.service.js';
import { PublicInfrastructure } from './security.js';

@Controller('health')
export class HealthController {
  constructor(private readonly databaseHealth: DatabaseHealthService) {}

  @Get()
  @PublicInfrastructure()
  async health(): Promise<{ status: 'ok' }> {
    await this.databaseHealth.check();
    return { status: 'ok' };
  }
}
