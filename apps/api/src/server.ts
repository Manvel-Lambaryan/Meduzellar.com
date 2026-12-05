import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { AppModule } from './app.module.js';
import { readApiConfig, type ApiConfig } from './config.js';
import { readIdentityConfig } from './identity/identity.config.js';
import { SafeLogger } from './logger.js';
import { SafeExceptionFilter } from './safe-exception.filter.js';
import {
  guardUnsafeMethods,
  jsonBodyErrors,
  rejectUnsafeMethods,
  setSecurityHeaders,
} from './security.js';
import { readProxySecret, requireWebProxy } from './web-proxy.js';

/**
 * Builds and initializes the API without listening: `main.ts` listens on loopback locally,
 * and the Vercel Function (`api/index.mjs`) hands each request to the Express instance.
 */
export async function createApi(
  env: Record<string, string | undefined> = process.env,
): Promise<{ app: NestExpressApplication; config: ApiConfig }> {
  const config = readApiConfig(env);
  const proxySecret = readProxySecret(env);
  // Identity is opt-in; without it the API keeps its read-only infrastructure surface.
  const identity = env.IDENTITY_ENABLED === '1' ? readIdentityConfig(env) : undefined;
  const app = await NestFactory.create<NestExpressApplication>(AppModule.create(identity), {
    logger: new SafeLogger(),
    bodyParser: false,
  });
  app.useGlobalFilters(new SafeExceptionFilter());
  app.disable('x-powered-by');
  // Locally the web app's same-origin `/api` proxy runs on loopback and sets X-Forwarded-For.
  app.set('trust proxy', 'loopback');
  app.use(setSecurityHeaders);
  // Hosted, only the web proxy may call; it passes the visitor's address (web-proxy.ts).
  if (proxySecret) app.use(requireWebProxy(proxySecret));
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
  await app.init();
  return { app, config };
}
