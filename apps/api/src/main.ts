import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { readApiConfig } from './config.js';
import { SafeLogger } from './logger.js';
import { SafeExceptionFilter } from './safe-exception.filter.js';
import { rejectUnsafeMethods, setSecurityHeaders } from './security.js';

async function bootstrap(): Promise<void> {
  const config = readApiConfig(process.env);
  const app = await NestFactory.create(AppModule, { logger: new SafeLogger(), bodyParser: false });
  app.useGlobalFilters(new SafeExceptionFilter());
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use(setSecurityHeaders);
  app.use(rejectUnsafeMethods);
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
