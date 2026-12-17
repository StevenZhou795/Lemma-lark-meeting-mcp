#!/usr/bin/env node
/**
 * Cross-platform launcher for the official Lark OpenAPI MCP server (@larksuiteoapi/lark-mcp).
 * Keeps stdout reserved strictly for MCP stdio JSON-RPC messages; all logs go to stderr.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const LARK_PACKAGE = '@larksuiteoapi/lark-mcp@0.5.1';
const DEFAULT_DOMAIN = 'https://open.larksuite.com';
const LARK_TOOLS = [
  'bitable.v1.appTableField.list',
  'bitable.v1.appTableRecord.list',
  'bitable.v1.appTableRecord.search',
  'bitable.v1.appTableRecord.batchGet',
  'bitable.v1.appTableRecord.batchCreate',
  'bitable.v1.appTableRecord.batchUpdate',
  'contact.v3.user.batchGetId',
];

function writeErr(message) {
  process.stderr.write(`${message}\n`);
}

function printUsage() {
  writeErr(
    'Usage: node start.mjs [--mode mcp|login] [--data-dir <path>] [--domain <url>]'
  );
}

function parseArgs(argv) {
  let mode = 'mcp';
  let dataDir = '';
  let domain = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    }
    if (arg === '--mode' && i + 1 < argv.length) {
      mode = argv[++i];
      continue;
    }
    if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length);
      continue;
    }
    if (arg === '--data-dir' && i + 1 < argv.length) {
      dataDir = argv[++i];
      continue;
    }
    if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
      continue;
    }
    if (arg === '--domain' && i + 1 < argv.length) {
      domain = argv[++i];
      continue;
    }
    if (arg.startsWith('--domain=')) {
      domain = arg.slice('--domain='.length);
      continue;
    }
    writeErr(`Unknown or incomplete argument: ${arg}`);
    printUsage();
    process.exit(1);
  }

  if (mode !== 'mcp' && mode !== 'login') {
    writeErr(`Invalid --mode "${mode}". Expected "mcp" or "login".`);
    process.exit(1);
  }

  return { mode, dataDir, domain };
}

function isUnset(value) {
  if (typeof value !== 'string') {
    return true;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || /^\$\{[A-Z0-9_]+\}$/.test(trimmed);
}

function resolveDataDir(cliDataDir) {
  if (!isUnset(cliDataDir)) {
    return path.resolve(cliDataDir.trim());
  }
  if (!isUnset(process.env.PLUGIN_DATA)) {
    return path.resolve(process.env.PLUGIN_DATA.trim());
  }
  if (process.platform === 'win32' && !isUnset(process.env.LOCALAPPDATA)) {
    return path.join(process.env.LOCALAPPDATA.trim(), 'LarkMeetingTasks');
  }
  return path.join(os.homedir(), '.lark-meeting-tasks');
}

function promptVisible(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stderr,
      terminal: true,
    });
    rl.question(promptText, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function promptHidden(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('Interactive TTY is required for hidden secret input.'));
      return;
    }

    process.stderr.write(promptText);
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();

    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (chunk) => {
      const str = chunk.toString('utf8');
      for (const ch of str) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stderr.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }
        if (ch >= ' ') {
          value += ch;
        }
      }
    };

    stdin.on('data', onData);
  });
}

function quoteCmdArg(arg) {
  if (/[\s"&|<>^(),;]/.test(arg)) {
    return `"${arg.replace(/"/g, '\\"')}"`;
  }
  return arg;
}

function spawnNpx(npxArgs, cwd, env) {
  if (process.platform === 'win32') {
    const npxCli = path.join(
      path.dirname(process.execPath),
      'node_modules',
      'npm',
      'bin',
      'npx-cli.js'
    );
    if (fs.existsSync(npxCli)) {
      return spawn(process.execPath, [npxCli, ...npxArgs], {
        cwd,
        env,
        stdio: 'inherit',
        shell: false,
      });
    }

    const comspec = process.env.ComSpec || 'cmd.exe';
    const commandLine = `npx.cmd ${npxArgs.map(quoteCmdArg).join(' ')}`;
    return spawn(comspec, ['/d', '/s', '/c', commandLine], {
      cwd,
      env,
      stdio: 'inherit',
      shell: false,
      windowsVerbatimArguments: true,
    });
  }

  return spawn('npx', npxArgs, {
    cwd,
    env,
    stdio: 'inherit',
    shell: false,
  });
}

async function main() {
  const { mode, dataDir: cliDataDir, domain: cliDomain } = parseArgs(
    process.argv.slice(2)
  );
  const dataDir = resolveDataDir(cliDataDir);
  fs.mkdirSync(dataDir, { recursive: true });

  const domain = !isUnset(cliDomain)
    ? cliDomain.trim()
    : !isUnset(process.env.LARK_DOMAIN)
      ? process.env.LARK_DOMAIN.trim()
      : DEFAULT_DOMAIN;

  let appId = [process.env.APP_ID, process.env.LARK_APP_ID].find(
    (candidate) => !isUnset(candidate)
  );
  let appSecret = [process.env.APP_SECRET, process.env.LARK_APP_SECRET].find(
    (candidate) => !isUnset(candidate)
  );

  if (mode === 'login' && (isUnset(appId) || isUnset(appSecret))) {
    if (!process.stdin.isTTY) {
      writeErr(
        'Missing Lark credentials. Set APP_ID and APP_SECRET or run from an interactive terminal to enter them locally.'
      );
      process.exit(1);
    }
    if (isUnset(appId)) {
      appId = await promptVisible(
        'Lark App ID (enter locally; do not send it in chat): '
      );
    }
    if (isUnset(appSecret)) {
      appSecret = await promptHidden('Lark App Secret (hidden input): ');
    }
  }

  if (isUnset(appId) || isUnset(appSecret)) {
    writeErr(
      'Missing Lark credentials. Configure LARK_APP_ID and LARK_APP_SECRET in Antigravity (Customizations > Installed > Lark Meeting Tasks), or set APP_ID and APP_SECRET locally. Do not send credentials in chat.'
    );
    process.exit(1);
  }

  const childEnv = {
    ...process.env,
    APP_ID: appId.trim(),
    APP_SECRET: appSecret,
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
  };
  // Prevent an inherited USER_ACCESS_TOKEN from overriding OAuth user sessions.
  delete childEnv.USER_ACCESS_TOKEN;

  const npxArgs =
    mode === 'login'
      ? ['--yes', LARK_PACKAGE, 'login', '--domain', domain]
      : [
          '--yes',
          LARK_PACKAGE,
          'mcp',
          '--domain',
          domain,
          '--mode',
          'stdio',
          '--language',
          'zh',
          '--token-mode',
          'user_access_token',
          '--oauth',
          '--tools',
          LARK_TOOLS.join(','),
        ];

  const child = spawnNpx(npxArgs, dataDir, childEnv);

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('error', (error) => {
    writeErr(`Failed to launch Lark MCP (${error.message}). Ensure Node.js 20+ and npx are installed.`);
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    if (signal) {
      process.exit(1);
    }
    process.exit(code ?? 1);
  });
}

main().catch((error) => {
  writeErr(`Unexpected launcher error: ${error.message}`);
  process.exit(1);
});
