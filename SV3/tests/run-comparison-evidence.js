const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SV3_DIR = path.resolve(__dirname, '..');
const REPORTS_DIR = path.join(__dirname, 'reports');
const INIT_DB_SCRIPT = path.join(SV3_DIR, 'scripts', 'init-db.js');

const REPLICATION_URL = (process.env.REPLICATION_API_URL || 'http://127.0.0.1:3003').replace(/\/+$/, '');
const FEDERATION_URL = (process.env.FEDERATION_API_URL || 'http://localhost:3004').replace(/\/+$/, '');
const FINANCE_URL = (process.env.FINANCE_API_URL || 'http://localhost:3002').replace(/\/+$/, '');
const UI_URL = (process.env.UI_URL || 'http://localhost:3005').replace(/\/+$/, '');

async function req(url, options = {}) {
  const started = performance.now();
  const res = await fetch(url, { cache: 'no-store', ...options });
  const elapsedMs = Number((performance.now() - started).toFixed(2));
  const body = await res.json();
  return { status: res.status, elapsedMs, body };
}

function buildMarkdown(report) {
  const m = report.steps.metrics_after_full_sync.body.data;
  const totalBytes = (m.estimated_data_bytes || 0) + (m.estimated_index_bytes || 0);

  return [
    '# Bằng chứng đo kiểm thực tế SV2 (Replication) vs SV3 (Federation)',
    '',
    `- Thời điểm chạy (UTC): \`${report.executed_at}\``,
    `- SV2 Replication API: \`${REPLICATION_URL}\``,
    `- SV3 Federation API: \`${FEDERATION_URL}\``,
    `- Trạng thái tổng hợp: **${report.passed}/${report.total} PASS**`,
    '',
    '## 1. Số liệu đo được từ SV2 (`reporting_db`) & SV3',
    '',
    `- **Số bản ghi bản sao (kỳ 2026-1):** ${m.replica_records} bản ghi (từ 19 bản ghi học phí của 20 sinh viên; \`SV230020\` không có phí)`,
    `- **Dung lượng ước tính bảng \`tuition_replica\`:** \`data_bytes = ${m.estimated_data_bytes} B\`, \`index_bytes = ${m.estimated_index_bytes} B\` (tổng \`${totalBytes} bytes\` ≈ ${(totalBytes / 1024).toFixed(1)} KB)`,
    `- **Thời gian Full Sync ban đầu:** ${report.steps.full_sync.body.data.duration_ms} ms`,
    `- **Thời gian Incremental Sync (IT-01):** ${report.steps.incremental_sync.body.data.duration_ms} ms (\`updated = ${report.steps.incremental_sync.body.data.updated}\`)`,
    `- **Độ trễ cập nhật -> bản sao đo được sau Incremental Sync:** ${report.steps.after_incremental_sv2.body.data.tuition.update_to_replication_ms} ms`,
    '',
    '## 2. Kết quả từng bước đối chiếu thực nghiệm',
    '',
    '| Bước | Kịch bản | Kết quả SV2 (Replication) | Kết quả SV3 (Federation) |',
    '|---|---|---|---|',
    `| 1 | Baseline SV230002 | ${report.steps.baseline_sv2.body.data.tuition.total_amount.toLocaleString('vi-VN')} VND (${report.steps.baseline_sv2.elapsedMs} ms) | ${report.steps.baseline_sv3.body.tuition.total_amount.toLocaleString('vi-VN')} VND (${report.steps.baseline_sv3.elapsedMs} ms) |`,
    `| 2 | Ngay sau PATCH SV230002 -> 18.000.000 | **${report.steps.after_patch_before_sync_sv2.body.data.tuition.total_amount.toLocaleString('vi-VN')} VND (bản sao cũ)** (${report.steps.after_patch_before_sync_sv2.elapsedMs} ms) | **${report.steps.after_patch_before_sync_sv3.body.tuition.total_amount.toLocaleString('vi-VN')} VND (dữ liệu mới ngay)** (${report.steps.after_patch_before_sync_sv3.elapsedMs} ms) |`,
    `| 3 | Sau khi SV2 chạy Incremental Sync | ${report.steps.after_incremental_sv2.body.data.tuition.total_amount.toLocaleString('vi-VN')} VND (${report.steps.after_incremental_sv2.elapsedMs} ms) | ${report.steps.baseline_sv3.body.tuition ? report.steps.after_patch_before_sync_sv3.body.tuition.total_amount.toLocaleString('vi-VN') : '-'} VND |`,
    `| 4 | Khi Finance DB gián đoạn (503) | **HTTP ${report.steps.during_outage_sv2.status} — vẫn trả đủ ${report.steps.during_outage_sv2.body.data.tuition.total_amount.toLocaleString('vi-VN')} VND** (${report.steps.during_outage_sv2.elapsedMs} ms); Sync lỗi HTTP ${report.steps.during_outage_sv2_sync.status} | **HTTP ${report.steps.during_outage_sv3.status} — \`is_partial: true\`, giữ SV, \`tuition: null\`** (${report.steps.during_outage_sv3.elapsedMs} ms) |`,
    `| 5 | Thiếu học phí (SV230020) | HTTP ${report.steps.no_tuition_sv2.status} (\`tuition_status: ${report.steps.no_tuition_sv2.body.data.tuition_status}\`) | HTTP ${report.steps.no_tuition_sv3.status} (\`finance: ${report.steps.no_tuition_sv3.body.source_status.finance}\`, \`tuition: null\`) |`,
    '',
    '## 3. Dữ liệu JSON thô đối chiếu IT-01 & Outage',
    '',
    '```json',
    JSON.stringify(report.highlights, null, 2),
    '```',
  ].join('\n');
}

async function main() {
  const steps = {};
  let passed = 0;
  let total = 0;

  function check(label, fn) {
    total++;
    fn();
    passed++;
    console.log(`[PASS] ${label}`);
  }

  let revoked = false;
  try {
    execFileSync(process.execPath, [INIT_DB_SCRIPT, '--reset'], { stdio: 'pipe' });

    steps.full_sync = await req(`${REPLICATION_URL}/api/replication/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ semester: '2026-1', mode: 'full' }),
    });
    check('SV2 Full Sync 2026-1', () => {
      assert.equal(steps.full_sync.status, 200);
      assert.equal(steps.full_sync.body.data.received, 19);
    });

    steps.metrics_after_full_sync = await req(`${REPLICATION_URL}/api/replication/metrics?semester=2026-1`);
    check('SV2 Metrics (19 bản ghi & dung lượng bảng)', () => {
      assert.equal(steps.metrics_after_full_sync.status, 200);
      assert.equal(steps.metrics_after_full_sync.body.data.replica_records, 19);
      assert.ok(steps.metrics_after_full_sync.body.data.estimated_data_bytes > 0);
    });

    steps.baseline_sv2 = await req(`${REPLICATION_URL}/api/replication/students/SV230002/tuition?semester=2026-1`);
    steps.baseline_sv3 = await req(`${FEDERATION_URL}/api/federation/students/SV230002?semester=2026-1`);
    check('Baseline SV230002 khớp 15.000.000 ở cả SV2 và SV3', () => {
      assert.equal(steps.baseline_sv2.body.data.tuition.total_amount, 15000000);
      assert.equal(steps.baseline_sv3.body.tuition.total_amount, 15000000);
    });

    steps.ui_proxy_sv2 = await req(
      `${UI_URL}/api/proxy/replication?target=${encodeURIComponent(`${REPLICATION_URL}/api/replication/students/SV230002/tuition?semester=2026-1`)}`
    );
    const blockedFinanceProxy = await req(
      `${UI_URL}/api/proxy/replication?target=${encodeURIComponent(`${FINANCE_URL}/api/finance/tuitions`)}`
    );
    const blockedArbitraryPath = await req(
      `${UI_URL}/api/proxy/replication?target=${encodeURIComponent(`${REPLICATION_URL}/api/other`)}`
    );
    check('Comparison UI Proxy chỉ cho phép đúng API của SV2 và chặn cổng/route khác', () => {
      assert.equal(steps.ui_proxy_sv2.status, 200);
      assert.equal(steps.ui_proxy_sv2.body.data.method, 'replication');
      assert.equal(blockedFinanceProxy.status, 403);
      assert.equal(blockedArbitraryPath.status, 403);
    });

    steps.patch_it01 = await req(`${FINANCE_URL}/api/finance/students/SV230002/tuition?semester=2026-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ total_amount: 18000000 }),
    });
    assert.equal(steps.patch_it01.status, 200);

    steps.after_patch_before_sync_sv2 = await req(`${REPLICATION_URL}/api/replication/students/SV230002/tuition?semester=2026-1`);
    steps.after_patch_before_sync_sv3 = await req(`${FEDERATION_URL}/api/federation/students/SV230002?semester=2026-1`);
    check('IT-01: Ngay sau PATCH 18M, SV2 vẫn trả 15M (cũ) còn SV3 trả ngay 18M (độ trễ = 0)', () => {
      assert.equal(steps.after_patch_before_sync_sv2.body.data.tuition.total_amount, 15000000);
      assert.equal(steps.after_patch_before_sync_sv3.body.tuition.total_amount, 18000000);
      assert.equal(
        steps.after_patch_before_sync_sv3.body.tuition.source_updated_at,
        steps.patch_it01.body.data.updated_at
      );
    });

    steps.incremental_sync = await req(`${REPLICATION_URL}/api/replication/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ semester: '2026-1', mode: 'incremental' }),
    });
    steps.after_incremental_sv2 = await req(`${REPLICATION_URL}/api/replication/students/SV230002/tuition?semester=2026-1`);
    check('Sau Incremental Sync, SV2 cập nhật lên 18M', () => {
      assert.equal(steps.incremental_sync.status, 200);
      assert.equal(steps.incremental_sync.body.data.updated, 1);
      assert.equal(steps.after_incremental_sv2.body.data.tuition.total_amount, 18000000);
    });

    steps.no_tuition_sv2 = await req(`${REPLICATION_URL}/api/replication/students/SV230020/tuition?semester=2026-1`);
    steps.no_tuition_sv3 = await req(`${FEDERATION_URL}/api/federation/students/SV230020?semester=2026-1`);
    check('SV230020 thiếu học phí khớp hành vi giữa SV2 và SV3', () => {
      assert.equal(steps.no_tuition_sv2.status, 200);
      assert.equal(steps.no_tuition_sv2.body.data.tuition_status, 'no_tuition');
      assert.equal(steps.no_tuition_sv2.body.data.tuition, null);
      assert.equal(steps.no_tuition_sv3.status, 200);
      assert.equal(steps.no_tuition_sv3.body.source_status.finance, 'NOT_FOUND');
      assert.equal(steps.no_tuition_sv3.body.tuition, null);
    });

    execFileSync(process.execPath, [INIT_DB_SCRIPT, '--reset'], { stdio: 'pipe' });
    await req(`${REPLICATION_URL}/api/replication/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ semester: '2026-1', mode: 'full' }),
    });

    execFileSync(process.execPath, [INIT_DB_SCRIPT, '--revoke-finance'], { stdio: 'pipe' });
    revoked = true;

    steps.during_outage_sv2 = await req(`${REPLICATION_URL}/api/replication/students/SV230002/tuition?semester=2026-1`);
    steps.during_outage_sv3 = await req(`${FEDERATION_URL}/api/federation/students/SV230002?semester=2026-1`);
    steps.during_outage_sv2_sync = await req(`${REPLICATION_URL}/api/replication/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ semester: '2026-1', mode: 'incremental' }),
    });
    check('Khi Finance DB 503: SV2 đọc vẫn trả 15M đủ dữ liệu (sync lỗi 503); SV3 trả is_partial=true, tuition=null', () => {
      assert.equal(steps.during_outage_sv2.status, 200);
      assert.equal(steps.during_outage_sv2.body.data.tuition.total_amount, 15000000);
      assert.equal(steps.during_outage_sv2_sync.status, 503);
      assert.equal(steps.during_outage_sv3.status, 200);
      assert.equal(steps.during_outage_sv3.body.is_partial, true);
      assert.equal(steps.during_outage_sv3.body.tuition, null);
      assert.equal(steps.during_outage_sv3.body.student.full_name, 'Trần Thị Bình');
    });

    execFileSync(process.execPath, [INIT_DB_SCRIPT, '--reset'], { stdio: 'pipe' });
    revoked = false;

    const report = {
      executed_at: new Date().toISOString(),
      passed,
      total,
      steps,
      highlights: {
        sv2_metrics: steps.metrics_after_full_sync.body.data,
        it01_before_sync: {
          sv2_replication: steps.after_patch_before_sync_sv2.body.data,
          sv3_federation: steps.after_patch_before_sync_sv3.body,
        },
        it01_after_incremental_sync: {
          sync_summary: steps.incremental_sync.body.data,
          sv2_replication: steps.after_incremental_sv2.body.data,
        },
        finance_outage_503: {
          sv2_read_from_replica: steps.during_outage_sv2.body.data,
          sv2_sync_attempt: { status: steps.during_outage_sv2_sync.status, body: steps.during_outage_sv2_sync.body },
          sv3_federation_partial: steps.during_outage_sv3.body,
        },
      },
    };

    fs.mkdirSync(REPORTS_DIR, { recursive: true });
    const jsonPath = path.join(REPORTS_DIR, 'comparison-evidence.json');
    const mdPath = path.join(REPORTS_DIR, 'comparison-evidence.md');
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
    fs.writeFileSync(mdPath, buildMarkdown(report), 'utf8');

    console.log(`\nĐã xuất bằng chứng đối chiếu SV2 vs SV3:`);
    console.log(`- JSON: ${jsonPath}`);
    console.log(`- Markdown: ${mdPath}`);
    console.log(`Tổng kết: ${passed}/${total} PASS`);
  } finally {
    if (revoked) {
      execFileSync(process.execPath, [INIT_DB_SCRIPT, '--reset'], { stdio: 'ignore' });
    }
  }
}

main().catch((err) => {
  console.error('[run-comparison-evidence] Lỗi:', err);
  process.exit(1);
});
