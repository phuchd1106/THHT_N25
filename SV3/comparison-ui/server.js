const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3005;
const PUBLIC_ROOT = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const ALLOWED_FILES = new Set([
  '/index.html',
  '/styles.css',
  '/config.js',
  '/adapter.js',
  '/app.js',
]);

function isAllowedLoopbackTarget(rawTarget) {
  try {
    const parsed = new URL(rawTarget);
    const isHttp = parsed.protocol === 'http:';
    const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    return isHttp && isLoopback ? parsed : null;
  } catch (_) {
    return null;
  }
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleReplicationProxy(req, res, parsedReqUrl) {
  const targetRaw = parsedReqUrl.searchParams.get('target') || '';
  const targetUrl = isAllowedLoopbackTarget(targetRaw);

  if (!targetUrl) {
    res.writeHead(400, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        success: false,
        error: {
          code: 'INVALID_PROXY_TARGET',
          message: 'Chỉ cho phép proxy tới dịch vụ cục bộ (localhost / 127.0.0.1).',
        },
      })
    );
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const method = req.method === 'POST' ? 'POST' : 'GET';
    const fetchOptions = {
      method,
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-store',
      },
    };

    if (method === 'POST') {
      const bodyText = await readRequestBody(req);
      fetchOptions.headers['Content-Type'] = 'application/json';
      fetchOptions.body = bodyText || '{}';
    }

    const upstream = await fetch(targetUrl.toString(), fetchOptions);
    const responseText = await upstream.text();

    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(responseText);
  } catch (err) {
    res.writeHead(502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        success: false,
        error: {
          code: err.name === 'AbortError' ? 'PROXY_TIMEOUT' : 'PROXY_TARGET_UNREACHABLE',
          message: `Không kết nối được tới Replication Service (${targetUrl.origin}).`,
        },
      })
    );
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const reqPath = parsedUrl.pathname;

  if (reqPath === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        success: true,
        data: {
          service: 'comparison-ui',
          status: 'UP',
          timestamp: new Date().toISOString(),
        },
      })
    );
    return;
  }

  if (reqPath === '/api/proxy/replication') {
    await handleReplicationProxy(req, res, parsedUrl);
    return;
  }

  const targetPath = reqPath === '/' ? '/index.html' : reqPath;
  if (!ALLOWED_FILES.has(targetPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const filePath = path.join(PUBLIC_ROOT, targetPath.slice(1));
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`[comparison-ui] Running on http://localhost:${PORT}`);
});
