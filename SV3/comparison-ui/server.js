const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3005;
const PUBLIC_ROOT = __dirname;
const REPLICATION_API_URL = process.env.REPLICATION_API_URL || 'http://127.0.0.1:3003';
const REPLICATION_URL_PARSED = new URL(REPLICATION_API_URL);
const ALLOWED_REPLICATION_PORT = REPLICATION_URL_PARSED.port || '3003';
const ALLOWED_REPLICATION_HOSTS = new Set(['127.0.0.1', 'localhost', REPLICATION_URL_PARSED.hostname]);
const MAX_PROXY_BODY_BYTES = 8192;

const STUDENT_TUITION_PATH_REGEX = /^\/api\/replication\/students\/[A-Za-z0-9_-]{1,32}\/tuition$/;
const SEMESTER_QUERY_PATHS = new Set(['/api/replication/metrics', '/api/replication/sync-log']);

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

function hasOnlyOptionalSemesterQuery(searchParams) {
  for (const key of searchParams.keys()) {
    if (key !== 'semester') return false;
  }
  return true;
}

function validateSv2ProxyTarget(method, rawTarget) {
  if (method !== 'GET' && method !== 'POST') {
    return { allowed: false, status: 405, code: 'METHOD_NOT_ALLOWED', message: 'Proxy chỉ hỗ trợ GET và POST.' };
  }

  let parsed;
  try {
    parsed = new URL(rawTarget);
  } catch (_) {
    return { allowed: false, status: 400, code: 'INVALID_PROXY_TARGET', message: 'URL đích không hợp lệ.' };
  }

  if (
    parsed.protocol !== 'http:' ||
    !ALLOWED_REPLICATION_HOSTS.has(parsed.hostname) ||
    (parsed.port || '80') !== ALLOWED_REPLICATION_PORT
  ) {
    return {
      allowed: false,
      status: 403,
      code: 'FORBIDDEN_PROXY_TARGET',
      message: `Proxy chỉ cho phép gọi tới Replication API của SV2 trên cổng ${ALLOWED_REPLICATION_PORT}.`,
    };
  }

  if (method === 'GET') {
    if (parsed.pathname === '/health' && parsed.search === '') {
      return { allowed: true, url: parsed };
    }
    if (
      (STUDENT_TUITION_PATH_REGEX.test(parsed.pathname) || SEMESTER_QUERY_PATHS.has(parsed.pathname)) &&
      hasOnlyOptionalSemesterQuery(parsed.searchParams)
    ) {
      return { allowed: true, url: parsed };
    }
  }

  if (method === 'POST' && parsed.pathname === '/api/replication/sync' && parsed.search === '') {
    return { allowed: true, url: parsed };
  }

  return {
    allowed: false,
    status: 403,
    code: 'FORBIDDEN_PROXY_ENDPOINT',
    message: 'Endpoint không thuộc danh sách API được phép của SV2.',
  };
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

async function handleReplicationProxy(req, res, parsedReqUrl) {
  const targetRaw = parsedReqUrl.searchParams.get('target') || '';
  const check = validateSv2ProxyTarget(req.method, targetRaw);

  if (!check.allowed) {
    return sendJson(res, check.status, {
      success: false,
      error: {
        code: check.code,
        message: check.message,
      },
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const fetchOptions = {
      method: req.method,
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-store',
      },
    };

    if (req.method === 'POST') {
      const bodyText = await readRequestBody(req, MAX_PROXY_BODY_BYTES);
      fetchOptions.headers['Content-Type'] = 'application/json';
      fetchOptions.body = bodyText || '{}';
    }

    const upstream = await fetch(check.url.toString(), fetchOptions);
    const responseText = await upstream.text();

    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(responseText);
  } catch (err) {
    if (err.message === 'BODY_TOO_LARGE') {
      return sendJson(res, 413, {
        success: false,
        error: {
          code: 'BODY_TOO_LARGE',
          message: 'Body vượt quá giới hạn cho phép.',
        },
      });
    }
    return sendJson(res, 502, {
      success: false,
      error: {
        code: err.name === 'AbortError' ? 'PROXY_TIMEOUT' : 'PROXY_TARGET_UNREACHABLE',
        message: `Không kết nối được tới Replication Service (${check.url.origin}).`,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const reqPath = parsedUrl.pathname;

  if (reqPath === '/health') {
    return sendJson(res, 200, {
      success: true,
      data: {
        service: 'comparison-ui',
        status: 'UP',
        timestamp: new Date().toISOString(),
      },
    });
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
