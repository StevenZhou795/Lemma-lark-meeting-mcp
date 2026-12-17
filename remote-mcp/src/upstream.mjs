import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export function getDefaultRuntimeDir(env = process.env) {
  if (typeof env.LARK_MCP_RUNTIME_DIR === 'string' && env.LARK_MCP_RUNTIME_DIR.trim()) {
    return path.resolve(env.LARK_MCP_RUNTIME_DIR.trim());
  }
  if (process.platform === 'win32' && typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim()) {
    return path.join(env.LOCALAPPDATA.trim(), 'LarkMeetingRemoteMCP');
  }
  return path.join(os.homedir(), '.cache', 'lark-meeting-remote-mcp');
}

function readBinFromPackageJson(pkgPath) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  let binRel = null;
  if (typeof pkg.bin === 'string') {
    binRel = pkg.bin;
  } else if (pkg.bin && typeof pkg.bin === 'object') {
    binRel = pkg.bin['lark-mcp'] || Object.values(pkg.bin)[0] || null;
  }
  if (!binRel) {
    throw new Error(`No bin entrypoint found in ${pkgPath}.`);
  }
  const binAbs = path.resolve(path.dirname(pkgPath), binRel);
  if (!fs.existsSync(binAbs)) {
    throw new Error(`Resolved lark-mcp binary does not exist: ${binAbs}`);
  }
  return binAbs;
}

/**
 * Resolve the executable JS entrypoint for @larksuiteoapi/lark-mcp.
 * Checks: 1) LARK_MCP_BIN, 2) projectRoot/node_modules, 3) NTFS/cache runtime dir.
 */
export function resolveLarkMcpBin(projectRoot, env = process.env) {
  if (typeof env.LARK_MCP_BIN === 'string' && env.LARK_MCP_BIN.trim()) {
    const explicit = path.resolve(env.LARK_MCP_BIN.trim());
    if (fs.existsSync(explicit)) {
      return explicit;
    }
    throw new Error(`LARK_MCP_BIN does not exist: ${explicit}`);
  }

  const candidates = [
    path.join(projectRoot, 'node_modules', '@larksuiteoapi', 'lark-mcp', 'package.json'),
    path.join(
      getDefaultRuntimeDir(env),
      'node_modules',
      '@larksuiteoapi',
      'lark-mcp',
      'package.json'
    ),
  ];

  for (const pkgPath of candidates) {
    if (fs.existsSync(pkgPath)) {
      return readBinFromPackageJson(pkgPath);
    }
  }

  throw new Error(
    `Cannot find @larksuiteoapi/lark-mcp in project node_modules or ${getDefaultRuntimeDir(env)}. Run "npm run install-local" (Windows) or "npm install" (NTFS/Linux).`
  );
}

function waitForTcpReady(host, port, timeoutMs, child) {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve, reject) => {
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const onEarlyExit = (code, signal) => {
      fail(
        new Error(
          `Upstream lark-mcp exited before becoming ready (code=${code}, signal=${signal}).`
        )
      );
    };
    child.once('exit', onEarlyExit);

    const tryConnect = () => {
      if (settled) return;
      const socket = net.createConnection({ host, port });
      socket.once('connect', () => {
        socket.destroy();
        if (settled) return;
        settled = true;
        child.removeListener('exit', onEarlyExit);
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (settled) return;
        if (Date.now() >= deadline) {
          child.removeListener('exit', onEarlyExit);
          fail(new Error(`Timed out waiting for upstream ${host}:${port} after ${timeoutMs}ms.`));
          return;
        }
        setTimeout(tryConnect, 150);
      });
    };

    tryConnect();
  });
}

/**
 * Start @larksuiteoapi/lark-mcp on loopback-only 127.0.0.1:<upstreamPort> in streamable mode.
 */
export async function startUpstream(config, options = {}) {
  const projectRoot = options.projectRoot || process.cwd();
  const readyTimeoutMs = options.readyTimeoutMs ?? 15000;
  const binPath = resolveLarkMcpBin(projectRoot);

  const childEnv = {
    ...process.env,
    APP_ID: config.appId,
    APP_SECRET: config.appSecret,
  };
  delete childEnv.USER_ACCESS_TOKEN;
  delete childEnv.MCP_BEARER_TOKEN;

  const args = [
    binPath,
    'mcp',
    '--domain',
    config.larkDomain,
    '--mode',
    'streamable',
    '--host',
    '127.0.0.1',
    '--port',
    String(config.upstreamPort),
    '--language',
    config.larkLanguage,
    '--token-mode',
    'tenant_access_token',
    '--tools',
    config.tools.join(','),
  ];

  const child = spawn(process.execPath, args, {
    cwd: projectRoot,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });

  if (child.stdout) {
    child.stdout.on('data', (chunk) => {
      process.stdout.write(`[upstream] ${chunk}`);
    });
  }
  if (child.stderr) {
    child.stderr.on('data', (chunk) => {
      process.stderr.write(`[upstream] ${chunk}`);
    });
  }

  let ready = false;
  child.on('exit', () => {
    ready = false;
  });

  const stop = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null || child.killed) {
        ready = false;
        resolve();
        return;
      }
      const forceTimer = setTimeout(() => {
        if (child.exitCode === null) {
          child.kill('SIGKILL');
        }
      }, 3000);
      child.once('exit', () => {
        clearTimeout(forceTimer);
        ready = false;
        resolve();
      });
      child.kill('SIGTERM');
    });

  try {
    await waitForTcpReady('127.0.0.1', config.upstreamPort, readyTimeoutMs, child);
    ready = true;
  } catch (err) {
    await stop();
    throw err;
  }

  return {
    child,
    isReady: () => ready && child.exitCode === null,
    stop,
  };
}
