require('dotenv').config();

function normalizeUrl(url, fallback) {
  return String(url || fallback).replace(/\/+$/, '');
}

function parseTimeout(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 500 || num > 10000) {
    return fallback;
  }
  return Math.round(num);
}

function getConfig(overrides = {}) {
  return {
    port: Number(overrides.port ?? process.env.PORT) || 3004,
    academicApiUrl: normalizeUrl(
      overrides.academicApiUrl ?? process.env.ACADEMIC_API_URL,
      'http://localhost:3001'
    ),
    financeApiUrl: normalizeUrl(
      overrides.financeApiUrl ?? process.env.FINANCE_API_URL,
      'http://localhost:3002'
    ),
    sourceTimeoutMs: parseTimeout(
      overrides.sourceTimeoutMs ?? process.env.SOURCE_TIMEOUT_MS,
      2500
    ),
    defaultSemester: String(
      overrides.defaultSemester ?? process.env.DEFAULT_SEMESTER ?? '2026-1'
    ),
  };
}

module.exports = {
  getConfig,
};
