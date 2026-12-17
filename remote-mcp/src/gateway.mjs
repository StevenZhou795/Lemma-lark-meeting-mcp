import crypto from 'node:crypto';
import http from 'node:http';

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function isAuthorized(authHeader, expectedToken) {
  if (typeof authHeader !== 'string' || typeof expectedToken !== 'string' || !expectedToken) {
    return false;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    return false;
  }
  const provided = match[1].trim();
  if (!provided) {
    return false;
  }
  return crypto.timingSafeEqual(sha256(provided), sha256(expectedToken));
}

function writeJson(res, statusCode, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

/**
 * Create an HTTP gateway enforcing Bearer auth and streaming /mcp to loopback upstream.
 */
export function createGatewayServer({
  bearerToken,
  upstreamHost = '127.0.0.1',
  upstreamPort,
  isUpstreamReady,
}) {
  return http.createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;

    if (pathname === '/healthz' && req.method === 'GET') {
      const ready = Boolean(isUpstreamReady && isUpstreamReady());
      writeJson(res, ready ? 200 : 503, {
        ok: ready,
        status: ready ? 'ready' : 'starting',
        transport: 'streamable-http',
        tokenMode: 'tenant_access_token',
      });
      return;
    }

    if (pathname === '/mcp') {
      if (!isAuthorized(req.headers.authorization, bearerToken)) {
        writeJson(
          res,
          401,
          {
            error: 'unauthorized',
            message: 'Valid Authorization: Bearer token required.',
          },
          { 'WWW-Authenticate': 'Bearer realm="lark-meeting-mcp"' }
        );
        return;
      }

      if (!isUpstreamReady || !isUpstreamReady()) {
        writeJson(res, 503, {
          error: 'upstream_unavailable',
          message: 'Upstream Lark MCP is not ready.',
        });
        return;
      }

      const forwardHeaders = {};
      for (const [key, value] of Object.entries(req.headers)) {
        const lower = key.toLowerCase();
        if (lower === 'authorization' || lower === 'host') {
          continue;
        }
        if (value !== undefined) {
          forwardHeaders[key] = value;
        }
      }
      forwardHeaders.host = `${upstreamHost}:${upstreamPort}`;

      const proxyReq = http.request(
        {
          hostname: upstreamHost,
          port: upstreamPort,
          path: req.url || '/mcp',
          method: req.method,
          headers: forwardHeaders,
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
          proxyRes.pipe(res);
        }
      );

      proxyReq.on('error', (err) => {
        if (!res.headersSent) {
          writeJson(res, 502, {
            error: 'bad_gateway',
            message: `Upstream request failed: ${err.message}`,
          });
        } else {
          res.destroy(err);
        }
      });

      req.on('close', () => {
        if (!req.complete) {
          proxyReq.destroy();
        }
      });

      req.pipe(proxyReq);
      return;
    }

    writeJson(res, 404, { error: 'not_found' });
  });
}
