import { createApi } from './server.js';

async function bootstrap(): Promise<void> {
  const { app, config } = await createApi();
  await app.listen(config.port, config.host);
}

void bootstrap().catch(() => {
  process.stderr.write('API startup failed; check local configuration.\n');
  process.exitCode = 1;
});
