import { pathToFileURL } from 'node:url';
import { APP_CONFIG } from './config.mjs';
import { createOneAdServer } from './http.mjs';

/** @typedef {import('./types.d.mts').AppConfig} AppConfig */

/** @param {AppConfig} [config] */
export function startServer(config = APP_CONFIG) {
  const { server } = createOneAdServer({ config });

  server.listen(config.port, config.host, () => {
    console.info(`${config.appName} listening on http://${config.host}:${config.port}`);
  });

  /** @param {NodeJS.Signals} signal */
  const shutdown = (signal) => {
    console.info(`${signal} received; closing ${config.appName}.`);
    const forcedShutdown = setTimeout(() => {
      console.error('Graceful shutdown timed out; closing active connections.');
      server.closeAllConnections();
    }, config.http.shutdownTimeoutMs);
    forcedShutdown.unref();

    server.close((error) => {
      clearTimeout(forcedShutdown);
      if (error) {
        console.error('Server shutdown failed.', error);
        process.exitCode = 1;
      }
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(entryPath).href) {
  startServer();
}
