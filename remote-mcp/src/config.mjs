import fs from 'node:fs';

export const DEFAULT_TOOLS = [
  'bitable.v1.appTableField.list',
  'bitable.v1.appTableRecord.list',
  'bitable.v1.appTableRecord.search',
  'bitable.v1.appTableRecord.batchGet',
  'bitable.v1.appTableRecord.batchCreate',
  'bitable.v1.appTableRecord.batchUpdate',
  'contact.v3.user.batchGetId',
];

const PLACEHOLDER_VALUES = new Set([
  'cli_replace_me',
  'replace_me',
  'replace_with_at_least_24_char_random_token',
]);

/**
 * Load KEY=VALUE pairs from a local .env file without overriding existing process.env keys.
 */
export function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return false;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
  return true;
}

function isPlaceholderOrEmpty(value) {
  if (typeof value !== 'string') {
    return true;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || PLACEHOLDER_VALUES.has(trimmed);
}

function parsePort(raw, defaultValue, name) {
  if (raw === undefined || String(raw).trim() === '') {
    return defaultValue;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    throw new Error(`${name} must be an integer port between 1 and 65535.`);
  }
  const port = Number(str);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer port between 1 and 65535.`);
  }
  return port;
}

export function loadConfig(env = process.env) {
  const appId = env.APP_ID;
  if (isPlaceholderOrEmpty(appId)) {
    throw new Error('APP_ID is required and must not be a placeholder value.');
  }

  const appSecret = env.APP_SECRET;
  if (isPlaceholderOrEmpty(appSecret)) {
    throw new Error('APP_SECRET is required and must not be a placeholder value.');
  }

  const bearerToken = env.MCP_BEARER_TOKEN;
  if (isPlaceholderOrEmpty(bearerToken) || bearerToken.trim().length < 24) {
    throw new Error(
      'MCP_BEARER_TOKEN is required, must not be a placeholder, and must be at least 24 characters.'
    );
  }

  const host =
    typeof env.HOST === 'string' && env.HOST.trim().length > 0
      ? env.HOST.trim()
      : '127.0.0.1';
  const port = parsePort(env.PORT, 8787, 'PORT');
  const upstreamPort = parsePort(env.UPSTREAM_PORT, 13001, 'UPSTREAM_PORT');
  if (port === upstreamPort) {
    throw new Error('PORT and UPSTREAM_PORT must be different.');
  }

  const larkDomain =
    typeof env.LARK_DOMAIN === 'string' && env.LARK_DOMAIN.trim().length > 0
      ? env.LARK_DOMAIN.trim()
      : 'https://open.larksuite.com';
  const larkLanguage =
    typeof env.LARK_LANGUAGE === 'string' && env.LARK_LANGUAGE.trim().length > 0
      ? env.LARK_LANGUAGE.trim()
      : 'zh';

  const tools =
    typeof env.LARK_TOOLS === 'string' && env.LARK_TOOLS.trim().length > 0
      ? env.LARK_TOOLS.split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [...DEFAULT_TOOLS];

  if (tools.length === 0) {
    throw new Error('LARK_TOOLS must contain at least one tool name.');
  }

  return {
    appId: appId.trim(),
    appSecret: appSecret.trim(),
    bearerToken: bearerToken.trim(),
    host,
    port,
    upstreamPort,
    larkDomain,
    larkLanguage,
    tools,
  };
}
