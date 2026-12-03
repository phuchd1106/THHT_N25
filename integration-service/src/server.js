require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const { createSources, IntegrationError, studentIdPattern, semesterPattern } = require('./sources');
const { createReporting } = require('./reporting');

const intOption = (name, fallback, min, max) => {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} phải là số nguyên từ ${min} đến ${max}`);
  return n;
};

const sources = createSources({
  academicUrl: process.env.ACADEMIC_URL || 'http://127.0.0.1:3001',
  financeUrl: process.env.FINANCE_URL || 'http://127.0.0.1:3002',
  timeoutMs: intOption('SOURCE_TIMEOUT_MS', 3000, 1, 60000),
  pageSize: intOption('SYNC_PAGE_SIZE', 100, 1, 100)
});
const host = process.env.DB_HOST || '127.0.0.1';
const pool = mysql.createPool({
  host,
  port: intOption('DB_PORT', 3310, 1, 65535),
  user: process.env.DB_USER || 'reporting_user',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'reporting_db',
  timezone: 'Z',
  connectTimeout: 3000,
  connectionLimit: 6,
  queueLimit: 20,
  allowPublicKeyRetrieval: host === '127.0.0.1'
});
const reporting = createReporting(pool, sources);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '8kb' }));
app.use('/api/replication', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

function invalid(message) {
  return new IntegrationError(400, 'INVALID_REQUEST', message, 'request');
}
function semester(value = '2026-1') {
  if (typeof value !== 'string' || !semesterPattern.test(value)) throw invalid('Học kỳ phải có dạng YYYY-[1-3].');
  return value;
}
function querySemester(req) {
  if (Object.keys(req.query).some((key) => key !== 'semester')) throw invalid('Chỉ hỗ trợ tham số semester.');
  return semester(req.query.semester);
}
const route = (action) => async (req, res, next) => {
  try {
    res.json({ success: true, data: await action(req) });
  } catch (error) {
    next(error);
  }
};

app.get('/health', route(async () => {
  await pool.query('SELECT semester_code FROM replication_state LIMIT 1');
  return { service: 'replication-api', status: 'UP', database: 'CONNECTED' };
}));
app.post('/api/replication/sync', route((req) => {
  const body = req.body;
  if (Object.keys(req.query).length || !req.is('application/json') || !body || typeof body !== 'object'
      || Array.isArray(body) || Object.keys(body).some((key) => !['semester', 'mode'].includes(key))) {
    throw invalid('Body JSON chỉ nhận semester và mode.');
  }
  const { mode = 'full' } = body;
  if (!['full', 'incremental'].includes(mode)) throw invalid('mode phải là full hoặc incremental.');
  return reporting.sync(semester(body.semester), mode);
}));
app.get('/api/replication/students/:student_id/tuition', route((req) => {
  const id = req.params.student_id;
  if (!studentIdPattern.test(id)) throw invalid('Mã sinh viên phải là SV kèm 6 chữ số.');
  return reporting.report(id, querySemester(req));
}));
app.get('/api/replication/sync-log', route((req) => reporting.logs(querySemester(req))));
app.get('/api/replication/metrics', route((req) => reporting.metrics(querySemester(req))));
app.use((req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy endpoint.' } }));
app.use((err, req, res, next) => {
  let error = err;
  if (err.type === 'entity.parse.failed') error = invalid('JSON không hợp lệ.');
  else if (err.type === 'entity.too.large') error = new IntegrationError(413, 'BODY_TOO_LARGE', 'Body quá lớn.', 'request');
  else if (!(err instanceof IntegrationError)) {
    console.error('Replication service error:', err.code || err.name);
    error = err.code
      ? new IntegrationError(503, 'REPORTING_UNAVAILABLE', 'Không truy cập được CSDL báo cáo.', 'reporting')
      : new IntegrationError(500, 'INTERNAL_ERROR', 'Có lỗi tại dịch vụ tích hợp.', 'integration');
  }
  res.status(error.status).json({ success: false, error: { code: error.code, message: error.message, source: error.source } });
});

const port = intOption('PORT', 3003, 1, 65535);
app.listen(port, '127.0.0.1', () => console.log(`Replication API: http://127.0.0.1:${port}`));
