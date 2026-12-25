import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { readAiConfig } from './ai/ai.config.js';
import { uploadLimits } from './ai/rag/extract.js';
import { aiLimits } from './ai/rules.js';
import { AppModule } from './app.module.js';
import { readApiConfig, type ApiConfig } from './config.js';
import { readIdentityConfig } from './identity/identity.config.js';
import { connectRedisPubSub } from './identity/protection.js';
import { loadMessengerConfig } from './messenger/messenger.config.js';
import {
  mediaUploadPath,
  mediaUploadType,
  voiceUploadPath,
} from './messenger/messenger.controller.js';
import { mediaLimits } from './messenger/media-types.js';
import { MessengerIoAdapter } from './messenger/realtime.js';
import { voiceLimits, voiceMimeTypes } from './messenger/voice.js';
import { failureName, SafeLogger } from './logger.js';
import { marketplaceEnabled } from './marketplace/enabled.js';
import { workspacesEnabled } from './organizations/enabled.js';
import { professionalProfileEnabled } from './professional-network/enabled.js';
import { SafeExceptionFilter } from './safe-exception.filter.js';
import {
  guardUnsafeMethods,
  jsonBodyErrors,
  rejectUnsafeMethods,
  setSecurityHeaders,
} from './security.js';
import { readIngress, requireWebProxy, trustVercelEdge } from './web-proxy.js';

/** Knowledge files (MA-DEC-044) post their raw bytes; only this route accepts them. */
const studioUploadPath = /^\/api\/v1\/ai\/studio\/knowledge\/upload\/?$/i;

/**
 * An optional module with wrong settings is off, and that is logged. It must not stop the API,
 * and with it sign-in: only the API, ingress and Identity settings do that. The settings checks
 * raise plain errors that name settings, never their values; any other error is logged by its
 * kind only.
 */
function off(module: string, error: unknown): undefined {
  const plain = error instanceof Error && error.constructor === Error;
  new SafeLogger().error(`${module} is off: ${plain ? error.message : failureName(error)}`);
}

function orOff<T>(module: string, read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    return off(module, error);
  }
}

/**
 * Builds and initializes the API without listening: `main.ts` listens on loopback locally,
 * and the Vercel Function (`api/index.mjs`) hands each request to the Express instance.
 */
export async function createApi(
  env: Record<string, string | undefined> = process.env,
): Promise<{ app: NestExpressApplication; config: ApiConfig }> {
  const config = readApiConfig(env);
  const ingress = readIngress(env);
  // Identity is opt-in; without it the API keeps its read-only infrastructure surface.
  const identity = env.IDENTITY_ENABLED === '1' ? readIdentityConfig(env) : undefined;
  // Every module below is optional: wrong settings switch that module off, not the API.
  const withIdentity = identity !== undefined;
  const messenger = await loadMessengerConfig(env, identity).catch((error: unknown) =>
    off('Messenger', error),
  );
  const profiles =
    orOff('Professional profiles', () => professionalProfileEnabled(env, withIdentity)) ?? false;
  const marketplace = orOff('Marketplace', () => marketplaceEnabled(env, withIdentity)) ?? false;
  const workspaces = orOff('Workspaces', () => workspacesEnabled(env, withIdentity)) ?? false;
  const ai = orOff('The AI Assistant', () => readAiConfig(env, withIdentity));
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.create(identity, messenger, profiles, marketplace, workspaces, ai),
    {
      logger: new SafeLogger(),
      bodyParser: false,
    },
  );

  if (messenger) {
    app.useWebSocketAdapter(
      new MessengerIoAdapter(app, messenger, connectRedisPubSub(messenger.redisUrl)),
    );
  }
  app.useGlobalFilters(new SafeExceptionFilter());
  app.disable('x-powered-by');
  // Locally the web app's same-origin `/api` proxy runs on loopback and sets X-Forwarded-For.
  app.set('trust proxy', 'loopback');
  app.use(setSecurityHeaders);
  // Hosted, the visitor's address comes from Vercel's edge or the web proxy (web-proxy.ts).
  if (ingress.kind === 'vercel') app.use(trustVercelEdge());
  if (ingress.kind === 'proxy') app.use(requireWebProxy(ingress.secret));
  if (identity) {
    // Voice messages (MA-DEC-035) post raw audio; only that route accepts audio bodies.
    // Media (MA-DEC-038) posts raw parts of 4 MB; no larger body is ever read.
    const binary = [
      ...(messenger
        ? [
            { path: voiceUploadPath, types: voiceMimeTypes },
            { path: mediaUploadPath, types: [mediaUploadType] },
          ]
        : []),
      ...(ai?.studio ? [{ path: studioUploadPath, types: ['application/octet-stream'] }] : []),
    ];
    app.use(guardUnsafeMethods(identity.trustedOrigins, binary));
    if (ai?.studio) {
      // Somewhat above the file limit, so an oversized file gets the studio's own answer.
      app.use(
        studioUploadPath,
        express.raw({ limit: uploadLimits.bytes + 1024 * 1024, type: 'application/octet-stream' }),
      );
    }
    if (messenger) {
      app.use(
        voiceUploadPath,
        express.raw({ limit: voiceLimits.maxBytes, type: [...voiceMimeTypes] }),
      );
    }
    if (messenger?.media) {
      app.use(
        mediaUploadPath,
        express.raw({ limit: mediaLimits.partBytes, type: mediaUploadType }),
      );
    }
    if (marketplace) {
      // Only the upload routes take a larger body; the origin and JSON-only guard above still
      // applies to them. With Blob storage the archive never passes through here.
      const route = (name: string) =>
        new RegExp(`^/api/v1/marketplace/seller/products/[0-9a-f-]{36}/${name}/?$`, 'i');
      app.use(route('images'), express.json({ limit: '2mb', type: 'application/json' }));
      app.use(
        /^\/api\/v1\/marketplace\/seller\/shop\/banner\/?$/,
        express.json({ limit: '2mb', type: 'application/json' }),
      );
      if (!env.BLOB_READ_WRITE_TOKEN) {
        app.use(route('package'), express.json({ limit: '9mb', type: 'application/json' }));
      }
    }
    if (ai) {
      // A question carries the conversation so far, so this one route takes a larger body.
      app.use(
        '/api/v1/ai/chat',
        express.json({ limit: aiLimits.bodyBytes, type: 'application/json', strict: true }),
      );
      if (ai.studio) {
        // A rating carries the answer; studio editors send documents and conversations.
        app.use(
          '/api/v1/ai/feedback',
          express.json({ limit: aiLimits.bodyBytes, type: 'application/json', strict: true }),
        );
        app.use(
          '/api/v1/ai/studio',
          express.json({ limit: '2mb', type: 'application/json', strict: true }),
        );
      }
    }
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
