import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { AppModule } from './app.module.js';
import { readApiConfig } from './config.js';
import { readIdentityConfig } from './identity/identity.config.js';
import { SafeLogger } from './logger.js';
import { SafeExceptionFilter } from './safe-exception.filter.js';
import {
  guardUnsafeMethods,
  jsonBodyErrors,
  rejectUnsafeMethods,
  setSecurityHeaders,
} from './security.js';

async function bootstrap(): Promise<void> {
  const config = readApiConfig(process.env);
  // Identity is opt-in; without it the API keeps its read-only infrastructure surface.
  const identity =
    process.env.IDENTITY_ENABLED === '1' ? readIdentityConfig(process.env) : undefined;
  const app = await NestFactory.create<NestExpressApplication>(AppModule.create(identity), {
    logger: new SafeLogger(),
    bodyParser: false,
  });
  app.useGlobalFilters(new SafeExceptionFilter());
  app.disable('x-powered-by');
  // The web app's same-origin `/api` proxy runs on loopback and sets X-Forwarded-For.
  app.set('trust proxy', 'loopback');
  app.use(setSecurityHeaders);
  if (identity) {
    app.use(guardUnsafeMethods(identity.trustedOrigins));
    app.use('/api/v1', express.json({ limit: '16kb', type: 'application/json', strict: true }));
    app.use('/api/v1', jsonBodyErrors);
  } else {
    app.use(rejectUnsafeMethods);
  }
  app.setGlobalPrefix('api/v1', { exclude: [{ path: 'health', method: RequestMethod.GET }] });
  app.enableCors({
    origin: config.webOrigin,
    credentials: false,
    methods: ['GET', 'HEAD', 'OPTIONS'],
    allowedHeaders: ['Accept', 'Content-Type'],
  });
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
}

void bootstrap().catch(() => {
  process.stderr.write('API startup failed; check local configuration.\n');
  process.exitCode = 1;
});
