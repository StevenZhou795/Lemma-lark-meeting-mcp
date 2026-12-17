import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadEnvFile } from './config.mjs';
import { createGatewayServer } from './gateway.mjs';
import { startUpstream } from './upstream.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

async function main() {
  loadEnvFile(path.join(projectRoot, '.env'));
  const config = loadConfig(process.env);

  const upstream = await startUpstream(config, { projectRoot });
  const server = createGatewayServer({
    bearerToken: config.bearerToken,
    upstreamHost: '127.0.0.1',
    upstreamPort: config.upstreamPort,
    isUpstreamReady: upstream.isReady,
  });

  let shuttingDown = false;
  const shutdown = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    await new Promise((resolve) => server.close(() => resolve()));
    await upstream.stop();
    process.exit(exitCode);
  };

  upstream.child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(
        `[gateway] Upstream lark-mcp exited unexpectedly (code=${code}, signal=${signal}).`
      );
      void shutdown(1);
    }
  });

  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const displayHost = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
  console.log(
    `[gateway] Lark Streamable HTTP MCP listening on http://${config.host}:${config.port}/mcp`
  );
  console.log(
    `[gateway] Health check: http://${displayHost}:${config.port}/healthz (tokenMode=tenant_access_token)`
  );
}

main().catch((err) => {
  console.error(`[gateway] Startup failed: ${err.message}`);
  process.exit(1);
});
