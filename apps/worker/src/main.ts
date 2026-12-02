import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import pino from 'pino';

@Module({})
class WorkerModule {}

const logger = pino({ redact: { paths: ['password', 'token', 'email'], censor: '[REDACTED]' } });

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  app.enableShutdownHooks();
  logger.info(
    { component: 'worker', state: 'idle' },
    'Worker foundation ready; no jobs registered',
  );
}

void bootstrap().catch(() => {
  process.stderr.write('Worker startup failed.\n');
  process.exitCode = 1;
});
