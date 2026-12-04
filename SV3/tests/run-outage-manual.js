const fs = require('node:fs');
const path = require('node:path');

const FEDERATION_URL = (process.env.FEDERATION_API_URL || 'http://localhost:3004').replace(/\/+$/, '');
const FINANCE_URL = (process.env.FINANCE_API_URL || 'http://localhost:3002').replace(/\/+$/, '');
const REPORTS_DIR = path.join(__dirname, 'reports');
const STUDENT_ID = process.env.TEST_STUDENT_ID || 'SV230002';

async function safeFetch(url) {
  const startedAt = performance.now();
  try {
    const res = await fetch(url, { cache: 'no-store' });
    const body = await res.json();
    return {
      reachable: true,
      http_status: res.status,
      elapsed_ms: Math.round(performance.now() - startedAt),
      body,
    };
  } catch (err) {
    return {
      reachable: false,
      http_status: null,
      elapsed_ms: Math.round(performance.now() - startedAt),
      error: err.message,
    };
  }
}

async function main() {
  const phaseArg = process.argv.find((arg) => arg.startsWith('--phase='));
  const phase = phaseArg ? phaseArg.split('=')[1] : 'during';

  const timestamp = new Date().toISOString();
  const [financeHealth, federationQuery] = await Promise.all([
    safeFetch(`${FINANCE_URL}/health`),
    safeFetch(`${FEDERATION_URL}/api/federation/students/${STUDENT_ID}`),
  ]);

  const record = {
    phase,
    student_id: STUDENT_ID,
    recorded_at: timestamp,
    finance_health: financeHealth,
    federation_response: federationQuery,
  };

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const outPath = path.join(REPORTS_DIR, `manual-outage-${phase}.json`);
  fs.writeFileSync(outPath, JSON.stringify(record, null, 2), 'utf8');

  console.log(JSON.stringify(record, null, 2));
  console.log(`\nĐã lưu kết quả pha "${phase}" tại: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
