const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const SV3_DIR = path.resolve(__dirname, '..');
const REPORTS_DIR = path.join(__dirname, 'reports');
const FEDERATION_URL = (process.env.FEDERATION_API_URL || 'http://localhost:3004').replace(/\/+$/, '');
const ACADEMIC_URL = (process.env.ACADEMIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
const FINANCE_URL = (process.env.FINANCE_API_URL || 'http://localhost:3002').replace(/\/+$/, '');
const INIT_DB_SCRIPT = path.join(SV3_DIR, 'scripts', 'init-db.js');

function loadFederationCreateApp() {
  const appPath = path.join(SV3_DIR, 'federation-service', 'src', 'app.js');
  return createRequire(__filename)(appPath).createApp;
}

async function requestJson(url, options = {}) {
  const startedAt = performance.now();
  const res = await fetch(url, { cache: 'no-store', ...options });
  const elapsedMs = Math.round(performance.now() - startedAt);
  const body = await res.json();
  return { status: res.status, elapsedMs, body };
}

function startMockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function startAppServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function buildMarkdownReport(summary) {
  const lines = [
    '# Báo cáo kiểm thử tự động SV3 — Data Federation',
    '',
    `- Thời điểm chạy (UTC): \`${summary.executed_at}\``,
    `- Federation URL: \`${summary.targets.federation_url}\``,
    `- Academic URL: \`${summary.targets.academic_url}\``,
    `- Finance URL: \`${summary.targets.finance_url}\``,
    `- Kết quả tổng hợp: **${summary.passed}/${summary.total} PASSED** (${summary.failed} FAILED)`,
    '',
    '## Bảng tóm tắt kịch bản',
    '',
    '| ID | Nhóm | Kịch bản kiểm thử | HTTP | Response (ms) | Kết quả |',
    '|---|---|---|---|---|---|',
  ];

  for (const item of summary.cases) {
    lines.push(
      `| ${item.id} | ${item.category} | ${item.name} | ${item.http_status ?? '-'} | ${item.response_time_ms ?? '-'} | ${item.passed ? 'PASS' : 'FAIL'} |`
    );
  }

  lines.push('', '## Chi tiết bằng chứng từng ca kiểm thử', '');

  for (const item of summary.cases) {
    lines.push(`### ${item.id}: ${item.name}`);
    lines.push(`- Trạng thái: **${item.passed ? 'PASS' : 'FAIL'}**`);
    lines.push(`- Thời điểm ghi nhận: \`${item.timestamp}\``);
    lines.push(`- HTTP Status: \`${item.http_status}\``);
    if (item.notes) {
      lines.push(`- Ghi chú: ${item.notes}`);
    }
    if (item.error) {
      lines.push(`- Lỗi assertion: \`${item.error}\``);
    }
    if (item.evidence !== undefined) {
      lines.push('', '```json', JSON.stringify(item.evidence, null, 2), '```', '');
    }
  }

  return lines.join('\n');
}

async function run() {
  const skipDbOutage = process.argv.includes('--skip-db-outage');
  const results = [];

  async function runCase(id, category, name, fn) {
    const timestamp = new Date().toISOString();
    try {
      const detail = await fn();
      results.push({
        id,
        category,
        name,
        timestamp,
        passed: true,
        http_status: detail.httpStatus ?? null,
        response_time_ms: detail.responseTimeMs ?? null,
        notes: detail.notes || '',
        evidence: detail.evidence,
      });
      console.log(`[PASS] ${id} - ${name} (${detail.responseTimeMs ?? '-'}ms)`);
    } catch (err) {
      results.push({
        id,
        category,
        name,
        timestamp,
        passed: false,
        http_status: null,
        response_time_ms: null,
        error: err.message,
      });
      console.error(`[FAIL] ${id} - ${name}: ${err.message}`);
    }
  }

  await runCase('T0', 'Health', 'Kiểm tra /health của Academic, Finance, Federation', async () => {
    const [aca, fin, fed] = await Promise.all([
      requestJson(`${ACADEMIC_URL}/health`),
      requestJson(`${FINANCE_URL}/health`),
      requestJson(`${FEDERATION_URL}/health`),
    ]);
    assert.equal(aca.status, 200);
    assert.equal(fin.status, 200);
    assert.equal(fed.status, 200);
    assert.equal(fed.body.data.cache_enabled, false);
    assert.equal(fed.body.data.replica_storage, false);
    assert.equal(fed.body.data.sources.academic, 'UP');
    assert.equal(fed.body.data.sources.finance, 'UP');

    return {
      httpStatus: 200,
      responseTimeMs: fed.elapsedMs,
      notes: 'Cả 3 service đang UP, Federation không dùng cache hay bản sao.',
      evidence: fed.body,
    };
  });

  await runCase('T1-A', 'Normal', 'Hai nguồn bình thường — SV230002 (kỳ 2026-1)', async () => {
    const res = await requestJson(`${FEDERATION_URL}/api/federation/students/SV230002`);
    assert.equal(res.status, 200);
    assert.equal(res.body.strategy, 'FEDERATION');
    assert.equal(res.body.last_synced_at, null);
    assert.equal(res.body.is_partial, false);
    assert.equal(res.body.source_status.academic, 'UP');
    assert.equal(res.body.source_status.finance, 'UP');
    assert.equal(res.body.student.student_id, 'SV230002');
    assert.equal(res.body.student.full_name, 'Trần Thị Bình');
    assert.equal(res.body.tuition.total_amount, 15000000);
    assert.equal(res.body.tuition.paid_amount, 7500000);
    assert.equal(res.body.tuition.remaining_amount, 7500000);
    assert.equal(res.body.tuition.payment_status, 'PARTIAL');
    assert.equal(res.body.fee_source, 'Finance API (Truy vấn trực tiếp)');

    return {
      httpStatus: res.status,
      responseTimeMs: res.body.response_time_ms,
      evidence: res.body,
    };
  });

  await runCase('T1-B', 'Normal', 'Hai nguồn bình thường — SV230001 (kỳ 2025-2)', async () => {
    const res = await requestJson(`${FEDERATION_URL}/api/federation/students/SV230001?semester=2025-2`);
    assert.equal(res.status, 200);
    assert.equal(res.body.semester_code, '2025-2');
    assert.equal(res.body.student.full_name, 'Nguyễn Văn An');
    assert.equal(res.body.tuition.total_amount, 13000000);
    assert.equal(res.body.tuition.payment_status, 'PAID');

    return {
      httpStatus: res.status,
      responseTimeMs: res.body.response_time_ms,
      evidence: res.body,
    };
  });

  await runCase('T2-A', 'Missing/Invalid', 'Mã SV không tồn tại ở Academic (SV999999 -> HTTP 404)', async () => {
    const res = await requestJson(`${FEDERATION_URL}/api/federation/students/SV999999`);
    assert.equal(res.status, 404);
    assert.equal(res.body.student, null);
    assert.equal(res.body.tuition, null);
    assert.equal(res.body.source_status.academic, 'NOT_FOUND');
    assert.ok(res.body.errors.length > 0);

    return {
      httpStatus: res.status,
      responseTimeMs: res.body.response_time_ms,
      evidence: res.body,
    };
  });

  await runCase('T2-B', 'Missing/Invalid', 'Mã SV sai định dạng (sv230002 -> HTTP 400)', async () => {
    const res = await requestJson(`${FEDERATION_URL}/api/federation/students/sv230002`);
    assert.equal(res.status, 400);
    assert.equal(res.body.student, null);
    assert.equal(res.body.tuition, null);
    assert.ok(res.body.errors.length > 0);

    return {
      httpStatus: res.status,
      responseTimeMs: res.body.response_time_ms,
      evidence: res.body,
    };
  });

  await runCase('T2-C', 'Missing/Invalid', 'Có SV ở Academic nhưng thiếu khoản phí ở Finance (SV230020)', async () => {
    const res = await requestJson(`${FEDERATION_URL}/api/federation/students/SV230020`);
    assert.equal(res.status, 200);
    assert.equal(res.body.student.student_id, 'SV230020');
    assert.equal(res.body.student.academic_status, 'GRADUATED');
    assert.equal(res.body.tuition, null);
    assert.equal(res.body.source_status.academic, 'UP');
    assert.equal(res.body.source_status.finance, 'NOT_FOUND');
    assert.equal(res.body.is_partial, false);
    assert.ok(res.body.warnings.length > 0);

    return {
      httpStatus: res.status,
      responseTimeMs: res.body.response_time_ms,
      evidence: res.body,
    };
  });

  await runCase('T3', 'Freshness (0-Lag)', 'PATCH Finance SV230002 lên 18.000.000 và truy vấn lại Federation ngay lập tức', async () => {
    const patchRes = await requestJson(`${FINANCE_URL}/api/finance/students/SV230002/tuition`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ total_amount: 18000000 }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.total_amount, 18000000);
    assert.equal(patchRes.body.data.remaining_amount, 10500000);

    const fedAfterPatch = await requestJson(`${FEDERATION_URL}/api/federation/students/SV230002`);
    assert.equal(fedAfterPatch.status, 200);
    assert.equal(fedAfterPatch.body.tuition.total_amount, 18000000);
    assert.equal(fedAfterPatch.body.tuition.remaining_amount, 10500000);
    assert.equal(fedAfterPatch.body.tuition.source_updated_at, patchRes.body.data.updated_at);
    assert.equal(fedAfterPatch.body.last_synced_at, null);

    const restoreRes = await requestJson(`${FINANCE_URL}/api/finance/students/SV230002/tuition`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ total_amount: 15000000 }),
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.data.total_amount, 15000000);

    return {
      httpStatus: fedAfterPatch.status,
      responseTimeMs: fedAfterPatch.body.response_time_ms,
      notes: `source_updated_at khớp ngay với PATCH (${patchRes.body.data.updated_at}), sau đó đã khôi phục 15.000.000 VND.`,
      evidence: {
        patch_response: patchRes.body.data,
        federation_immediately_after_patch: fedAfterPatch.body,
      },
    };
  });

  if (!skipDbOutage) {
    await runCase('T4-LIVE', 'Outage & Recovery', 'Gián đoạn Finance DB thật (503) -> is_partial=true -> Khôi phục bình thường', async () => {
      let revoked = false;
      try {
        execFileSync(process.execPath, [INIT_DB_SCRIPT, '--revoke-finance'], { stdio: 'pipe' });
        revoked = true;

        const finHealthDown = await requestJson(`${FINANCE_URL}/health`);
        assert.equal(finHealthDown.status, 503);

        const fedDuringOutage = await requestJson(`${FEDERATION_URL}/api/federation/students/SV230002`);
        assert.equal(fedDuringOutage.status, 200);
        assert.equal(fedDuringOutage.body.is_partial, true);
        assert.equal(fedDuringOutage.body.source_status.academic, 'UP');
        assert.equal(fedDuringOutage.body.source_status.finance, 'DOWN');
        assert.equal(fedDuringOutage.body.student.student_id, 'SV230002');
        assert.equal(fedDuringOutage.body.student.full_name, 'Trần Thị Bình');
        assert.equal(fedDuringOutage.body.tuition, null);
        assert.ok(fedDuringOutage.body.errors.some((msg) => msg.includes('Finance API không khả dụng')));

        execFileSync(process.execPath, [INIT_DB_SCRIPT, '--reset'], { stdio: 'pipe' });
        revoked = false;

        const finHealthUp = await requestJson(`${FINANCE_URL}/health`);
        assert.equal(finHealthUp.status, 200);

        const fedRecovered = await requestJson(`${FEDERATION_URL}/api/federation/students/SV230002`);
        assert.equal(fedRecovered.status, 200);
        assert.equal(fedRecovered.body.is_partial, false);
        assert.equal(fedRecovered.body.source_status.academic, 'UP');
        assert.equal(fedRecovered.body.source_status.finance, 'UP');
        assert.equal(fedRecovered.body.tuition.total_amount, 15000000);

        return {
          httpStatus: fedDuringOutage.status,
          responseTimeMs: fedDuringOutage.body.response_time_ms,
          notes: 'Đã test ngắt quyền finance_user (Finance trả 503), Federation trả is_partial=true và giữ nguyên SV230002; sau đó khôi phục và reset baseline.',
          evidence: {
            finance_health_during_outage: finHealthDown,
            federation_during_outage: fedDuringOutage.body,
            federation_after_recovery: fedRecovered.body,
          },
        };
      } finally {
        if (revoked) {
          execFileSync(process.execPath, [INIT_DB_SCRIPT, '--reset'], { stdio: 'ignore' });
        }
      }
    });
  }

  const createApp = loadFederationCreateApp();

  await runCase('T4-FINANCE-STOPPED', 'Outage (Simulated)', 'Finance tắt tiến trình (ECONNREFUSED) -> HTTP 200, is_partial=true, vẫn giữ thông tin SV', async () => {
    const closedFinance = await startMockServer((req, res) => res.end());
    const closedFinanceUrl = closedFinance.url;
    await closedFinance.close();

    const fedServer = await startAppServer(
      createApp({
        academicApiUrl: ACADEMIC_URL,
        financeApiUrl: closedFinanceUrl,
        sourceTimeoutMs: 800,
      })
    );

    try {
      const res = await requestJson(`${fedServer.url}/api/federation/students/SV230002`);
      assert.equal(res.status, 200);
      assert.equal(res.body.is_partial, true);
      assert.equal(res.body.source_status.academic, 'UP');
      assert.equal(res.body.source_status.finance, 'DOWN');
      assert.equal(res.body.student.student_id, 'SV230002');
      assert.equal(res.body.student.full_name, 'Trần Thị Bình');
      assert.equal(res.body.tuition, null);
      assert.ok(res.body.errors.some((msg) => msg.includes('Finance API không khả dụng')));

      return {
        httpStatus: res.status,
        responseTimeMs: res.body.response_time_ms,
        notes: 'Academic thật (3001) + cổng Finance đã đóng (ECONNREFUSED).',
        evidence: res.body,
      };
    } finally {
      await fedServer.close();
    }
  });

  await runCase('T4-TIMEOUT', 'Outage (Simulated)', 'Finance vượt ngưỡng timeout (2500ms) -> HTTP 200, is_partial=true, finance=TIMEOUT', async () => {
    const slowFinance = await startMockServer((req, res) => {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: {} }));
        }
      }, 2200);
    });
    const fedServer = await startAppServer(
      createApp({
        academicApiUrl: ACADEMIC_URL,
        financeApiUrl: slowFinance.url,
        sourceTimeoutMs: 700,
      })
    );

    try {
      const res = await requestJson(`${fedServer.url}/api/federation/students/SV230002`);
      assert.equal(res.status, 200);
      assert.equal(res.body.is_partial, true);
      assert.equal(res.body.source_status.academic, 'UP');
      assert.equal(res.body.source_status.finance, 'TIMEOUT');
      assert.equal(res.body.student.student_id, 'SV230002');
      assert.equal(res.body.tuition, null);
      assert.ok(res.body.response_time_ms < 1800);

      return {
        httpStatus: res.status,
        responseTimeMs: res.body.response_time_ms,
        notes: 'Academic thật (3001) + Finance giả lập treo; Federation ngắt sau 700ms và trả kết quả không đầy đủ.',
        evidence: res.body,
      };
    } finally {
      await fedServer.close();
      await slowFinance.close();
    }
  });

  await runCase('T4-ACADEMIC-DOWN', 'Outage (Simulated)', 'Academic không phản hồi / DOWN -> HTTP 503, thông báo rõ Academic không khả dụng', async () => {
    const closedServer = await startMockServer((req, res) => res.end());
    const unusedUrl = closedServer.url;
    await closedServer.close();

    const fedServer = await startAppServer(
      createApp({
        academicApiUrl: unusedUrl,
        financeApiUrl: FINANCE_URL,
        sourceTimeoutMs: 800,
      })
    );

    try {
      const res = await requestJson(`${fedServer.url}/api/federation/students/SV230002`);
      assert.equal(res.status, 503);
      assert.equal(res.body.student, null);
      assert.equal(res.body.tuition, null);
      assert.equal(res.body.source_status.academic, 'DOWN');
      assert.ok(res.body.errors.some((msg) => msg.includes('Academic API không khả dụng')));

      return {
        httpStatus: res.status,
        responseTimeMs: res.body.response_time_ms,
        evidence: res.body,
      };
    } finally {
      await fedServer.close();
    }
  });

  await runCase('T5-MISMATCH-GUARD', 'Validation', 'Chặn ghép dữ liệu khi Finance trả sai mã SV hoặc sai học kỳ', async () => {
    const mismatchedFinance = await startMockServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          success: true,
          data: {
            student_id: 'SV230001',
            semester_code: '2025-2',
            total_amount: 13000000,
            paid_amount: 13000000,
            remaining_amount: 0,
            payment_status: 'PAID',
            currency: 'VND',
            updated_at: '2026-06-15T01:00:00.000Z',
          },
        })
      );
    });

    const fedServer = await startAppServer(
      createApp({
        academicApiUrl: ACADEMIC_URL,
        financeApiUrl: mismatchedFinance.url,
        sourceTimeoutMs: 800,
      })
    );

    try {
      const res = await requestJson(`${fedServer.url}/api/federation/students/SV230002?semester=2026-1`);
      assert.equal(res.status, 200);
      assert.equal(res.body.student.student_id, 'SV230002');
      assert.equal(res.body.tuition, null);
      assert.equal(res.body.is_partial, true);
      assert.equal(res.body.source_status.finance, 'DOWN');
      assert.ok(res.body.errors.some((msg) => msg.includes('không khớp mã sinh viên')));

      return {
        httpStatus: res.status,
        responseTimeMs: res.body.response_time_ms,
        notes: 'Academic thật (SV230002) + Finance giả lập trả nhầm SV230001/2025-2; Federation từ chối ghép.',
        evidence: res.body,
      };
    } finally {
      await fedServer.close();
      await mismatchedFinance.close();
    }
  });

  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;

  const summary = {
    executed_at: new Date().toISOString(),
    targets: {
      federation_url: FEDERATION_URL,
      academic_url: ACADEMIC_URL,
      finance_url: FINANCE_URL,
    },
    total: results.length,
    passed,
    failed,
    cases: results,
  };

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const jsonPath = path.join(REPORTS_DIR, 'test-evidence.json');
  const mdPath = path.join(REPORTS_DIR, 'test-evidence.md');
  fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2), 'utf8');
  fs.writeFileSync(mdPath, buildMarkdownReport(summary), 'utf8');

  console.log(`\nĐã xuất bằng chứng kiểm thử:`);
  console.log(`- JSON: ${jsonPath}`);
  console.log(`- Markdown: ${mdPath}`);
  console.log(`Tổng kết: ${passed}/${results.length} PASS`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('[tests-sv3] Lỗi chạy bộ kiểm thử:', err);
  process.exit(1);
});
