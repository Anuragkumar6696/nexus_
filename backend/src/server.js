const config = require('./config');
const { buildApp } = require('./app');

function main() {
  const { app, runtime } = buildApp();
  runtime.startBackground();
  const server = app.listen(config.port, () => {
    console.log(`[nexus] listening on http://localhost:${config.port}`);
    console.log(`[nexus] DB path: ${config.dbPath}`);
    console.log(`[nexus] workers: ${config.worker.count} | retries: max=${config.retry.maxAttempts} base=${config.retry.baseDelayMs}ms`);
  });
  const shutdown = (signal) => {
    console.log(`[nexus] ${signal} received; graceful shutdown`);
    runtime.stopBackground();
    server.close(() => {
      require('./db').closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return { server, runtime };
}

if (require.main === module) main();
module.exports = { main };
