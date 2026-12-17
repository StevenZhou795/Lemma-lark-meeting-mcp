import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { createGatewayServer, isAuthorized } from '../src/gateway.mjs';

const VALID_TOKEN = 'test_bearer_token_at_least_24_chars_long';

describe('config validation', () => {
  test('rejects missing, placeholder, or short MCP_BEARER_TOKEN', () => {
    assert.throws(
      () =>
        loadConfig({
          APP_ID: 'cli_real_123',
          APP_SECRET: 'real_secret_123',
          MCP_BEARER_TOKEN: 'short',
        }),
      /MCP_BEARER_TOKEN/
    );

    assert.throws(
      () =>
        loadConfig({
          APP_ID: 'cli_replace_me',
          APP_SECRET: 'real_secret_123',
          MCP_BEARER_TOKEN: VALID_TOKEN,
        }),
      /APP_ID/
    );
  });

  test('accepts valid config and applies defaults', () => {
    const cfg = loadConfig({
      APP_ID: 'cli_real_123',
      APP_SECRET: 'real_secret_123',
      MCP_BEARER_TOKEN: VALID_TOKEN,
    });
    assert.equal(cfg.host, '127.0.0.1');
    assert.equal(cfg.port, 8787);
    assert.equal(cfg.upstreamPort, 13001);
    assert.equal(cfg.tools.length, 7);
  });
});

describe('gateway HTTP proxy & Bearer auth', () => {
  let upstreamServer;
  let upstreamPort;
  let gatewayServer;
  let gatewayUrl;
  let upstreamReady = true;
  let lastUpstreamHeaders = null;

  before(async () => {
    upstreamServer = http.createServer((req, res) => {
      lastUpstreamHeaders = { ...req.headers };
      if (req.url === '/mcp' && req.method === 'POST') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Mcp-Session-Id': 'session-abc-123',
          });
          res.end(JSON.stringify({ echoed: JSON.parse(body) }));
        });
        return;
      }
      if (req.url === '/mcp' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
        });
        res.write('event: message\ndata: {"ok":true}\n\n');
        setTimeout(() => {
          res.write('event: message\ndata: {"done":true}\n\n');
          res.end();
        }, 20);
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise((resolve) => {
      upstreamServer.listen(0, '127.0.0.1', () => {
        upstreamPort = upstreamServer.address().port;
        resolve();
      });
    });

    gatewayServer = createGatewayServer({
      bearerToken: VALID_TOKEN,
      upstreamHost: '127.0.0.1',
      upstreamPort,
      isUpstreamReady: () => upstreamReady,
    });

    await new Promise((resolve) => {
      gatewayServer.listen(0, '127.0.0.1', () => {
        gatewayUrl = `http://127.0.0.1:${gatewayServer.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => gatewayServer.close(() => resolve()));
    await new Promise((resolve) => upstreamServer.close(() => resolve()));
  });

  test('isAuthorized compares Bearer tokens safely', () => {
    assert.equal(isAuthorized(`Bearer ${VALID_TOKEN}`, VALID_TOKEN), true);
    assert.equal(isAuthorized(`bearer ${VALID_TOKEN}`, VALID_TOKEN), true);
    assert.equal(isAuthorized('Bearer wrong', VALID_TOKEN), false);
    assert.equal(isAuthorized('Basic abc', VALID_TOKEN), false);
    assert.equal(isAuthorized(undefined, VALID_TOKEN), false);
  });

  test('GET /healthz reflects upstream readiness', async () => {
    upstreamReady = true;
    const r1 = await fetch(`${gatewayUrl}/healthz`);
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(j1.ok, true);
    assert.equal(j1.status, 'ready');

    upstreamReady = false;
    const r2 = await fetch(`${gatewayUrl}/healthz`);
    assert.equal(r2.status, 503);
    const j2 = await r2.json();
    assert.equal(j2.ok, false);
    upstreamReady = true;
  });

  test('POST /mcp rejects missing or invalid Bearer token with 401', async () => {
    const r1 = await fetch(`${gatewayUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"jsonrpc":"2.0","id":1,"method":"initialize"}',
    });
    assert.equal(r1.status, 401);
    assert.match(r1.headers.get('www-authenticate') || '', /^Bearer /);

    const r2 = await fetch(`${gatewayUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer invalid_token_value',
        'Content-Type': 'application/json',
      },
      body: '{"jsonrpc":"2.0","id":1,"method":"initialize"}',
    });
    assert.equal(r2.status, 401);
  });

  test('POST /mcp with valid token strips Authorization and preserves Mcp-Session-Id', async () => {
    lastUpstreamHeaders = null;
    const payload = { jsonrpc: '2.0', id: 1, method: 'initialize' };
    const r = await fetch(`${gatewayUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${VALID_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('mcp-session-id'), 'session-abc-123');
    const json = await r.json();
    assert.deepEqual(json.echoed, payload);
    assert.equal(lastUpstreamHeaders.authorization, undefined);
  });

  test('GET /mcp with valid token streams text/event-stream response', async () => {
    const r = await fetch(`${gatewayUrl}/mcp`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /text\/event-stream/);
    const text = await r.text();
    assert.match(text, /"ok":true/);
    assert.match(text, /"done":true/);
  });

  test('unknown route returns 404', async () => {
    const r = await fetch(`${gatewayUrl}/unknown`);
    assert.equal(r.status, 404);
  });
});
