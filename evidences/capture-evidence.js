// Chạy: NODE_PATH=<thư mục chứa playwright-core> node evidences/capture-evidence.js
// Yêu cầu: 3001,3002,3003,3004,3005 đang chạy (node SV3/scripts/start-all.js)
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = __dirname;
const FED = 'http://localhost:3004', REP = 'http://127.0.0.1:3003', FIN = 'http://localhost:3002', UI = 'http://localhost:3005';
const SID = 'SV230002', SEM = '2026-1';
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const log = [];
const L = (m) => { const s = `[${new Date().toISOString()}] ${m}`; console.log(s); log.push(s); };

async function req(url, opt = {}) {
  const t0 = performance.now(); const sent = new Date().toISOString();
  let status = 0, body = null;
  try { const r = await fetch(url, { cache: 'no-store', ...opt }); status = r.status; body = await r.json().catch(() => null); }
  catch (e) { body = { error: e.cause?.code || e.message }; }
  return { sent_at_utc: sent, status, elapsed_ms: Number((performance.now() - t0).toFixed(2)), body };
}
const getFed = () => req(`${FED}/api/federation/students/${SID}?semester=${SEM}`);
const getRep = () => req(`${REP}/api/replication/students/${SID}/tuition?semester=${SEM}`);
const getFin = () => req(`${FIN}/api/finance/students/${SID}/tuition?semester=${SEM}`);
const metrics = () => req(`${REP}/api/replication/metrics?semester=${SEM}`);
const save = (n, o) => fs.writeFileSync(path.join(OUT, n), JSON.stringify(o, null, 2), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pidOnPort(port) {
  const out = execFileSync('netstat', ['-ano', '-p', 'tcp']).toString();
  for (const line of out.split(/\r?\n/)) {
    if (line.includes(`:${port} `) && /LISTENING/.test(line)) return line.trim().split(/\s+/).pop();
  }
  return null;
}

async function waitIdle(page) {
  await page.waitForFunction(() => { const b = document.getElementById('queryBtn'); return b && !b.disabled && b.textContent.includes('Truy vấn so sánh'); }, null, { timeout: 20000 });
  await sleep(1500);
}
async function shot(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  L(`Đã chụp ${name}`);
}

(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'SV3/scripts/init-db.js'), '--reset'], { stdio: 'pipe' });
  L('Reset finance_db về baseline');
  const full = await req(`${REP}/api/replication/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ semester: SEM, mode: 'full' }) });
  L(`SV2 Full Sync: HTTP ${full.status}, ${JSON.stringify(full.body?.data)}`);
  const m0 = await metrics(); save('SV2_metrics_after_full_sync.json', { full_sync: full, metrics: m0 });

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(UI); await page.waitForSelector('#modeLiveBtn');
  await page.click('#modeLiveBtn'); await waitIdle(page);
  await page.fill('#studentIdInput', SID); await page.selectOption('#semesterSelect', SEM);
  const R = {};

  // IT-01
  await page.click('#queryBtn'); await waitIdle(page);
  R.IT01 = { scenario: 'Tra cứu ban đầu', fin: await getFin(), fed: await getFed(), rep: await getRep(), sv2_metrics: await metrics() };
  save('IT01.json', R.IT01); await shot(page, 'IT01_comparison.png');
  L(`IT-01 fed=${R.IT01.fed.body.tuition?.total_amount} rep=${R.IT01.rep.body.data?.tuition?.total_amount}`);

  // IT-02: PATCH qua UI (preset 18.000.000), auto requery
  const patchResp = page.waitForResponse((r) => r.url().includes('/api/finance/students') && r.request().method() === 'PATCH');
  await page.click('#presetIt01Btn');
  const pr = await patchResp; const patchBody = await pr.json(); const patchDoneAt = new Date().toISOString();
  await waitIdle(page);
  R.IT02 = { scenario: 'Sau PATCH 18.000.000, chưa sync bản sao', patch: { status: pr.status(), body: patchBody, observed_at_utc: patchDoneAt }, fin: await getFin(), fed: await getFed(), rep: await getRep() };
  save('IT02.json', R.IT02); await shot(page, 'IT02_before_sync.png');
  L(`IT-02 PATCH updated_at=${patchBody.data?.updated_at} fed=${R.IT02.fed.body.tuition?.total_amount} rep=${R.IT02.rep.body.data?.tuition?.total_amount}`);

  // IT-03: Incremental sync qua UI
  const t0 = new Date().toISOString();
  const syncResp = page.waitForResponse((r) => r.url().includes('replication') && r.request().method() === 'POST');
  await page.click('#liveIncSyncBtn');
  const sr = await syncResp; const syncBody = await sr.json();
  await waitIdle(page);
  R.IT03 = { scenario: 'Sau Incremental Sync', sync_clicked_at_utc: t0, sync: { status: sr.status(), body: syncBody }, fin: await getFin(), fed: await getFed(), rep: await getRep(), sv2_metrics: await metrics() };
  save('IT03.json', R.IT03); await shot(page, 'IT03_after_sync.png');
  L(`IT-03 sync=${JSON.stringify(syncBody.data)} fed=${R.IT03.fed.body.tuition?.total_amount} rep=${R.IT03.rep.body.data?.tuition?.total_amount}`);

  // IT-04: dừng Finance API
  const pid = pidOnPort(3002); L(`Finance PID=${pid}`);
  const stopAt = new Date().toISOString();
  execFileSync('taskkill', ['/PID', pid, '/F', '/T']); await sleep(1000);
  await page.click('#queryBtn'); await waitIdle(page);
  R.IT04 = { scenario: 'Finance API tạm dừng', finance_stopped_at_utc: stopAt, fin: await getFin(), fed: await getFed(), rep: await getRep() };
  save('IT04.json', R.IT04); await shot(page, 'IT04_finance_down.png');
  L(`IT-04 fed http=${R.IT04.fed.status} partial=${R.IT04.fed.body.is_partial} tuition=${JSON.stringify(R.IT04.fed.body.tuition)} rep=${R.IT04.rep.body.data?.tuition?.total_amount}`);

  // IT-05: khởi động lại Finance API
  const startAt = new Date().toISOString();
  const child = spawn(process.execPath, ['src/server.js'], { cwd: path.join(ROOT, 'finance-service'), detached: true, stdio: 'ignore', windowsHide: true }); child.unref();
  for (let i = 0; i < 40; i++) { if ((await req(`${FIN}/health`)).status === 200) break; await sleep(300); }
  const upAt = new Date().toISOString();
  await page.click('#queryBtn'); await waitIdle(page);
  R.IT05 = { scenario: 'Finance API khởi động lại', finance_start_at_utc: startAt, finance_healthy_at_utc: upAt, fin: await getFin(), fed: await getFed(), rep: await getRep() };
  save('IT05.json', R.IT05); await shot(page, 'IT05_recovered.png');
  L(`IT-05 fed=${R.IT05.fed.body.tuition?.total_amount} partial=${R.IT05.fed.body.is_partial} rep=${R.IT05.rep.body.data?.tuition?.total_amount}`);

  await browser.close();
  execFileSync(process.execPath, [path.join(ROOT, 'SV3/scripts/init-db.js'), '--reset'], { stdio: 'pipe' });
  L('Đã reset finance_db về baseline sau kiểm thử');
  fs.writeFileSync(path.join(OUT, 'test_summary.log'), log.join('\n') + '\n', 'utf8');
})().catch((e) => { console.error(e); process.exit(1); });
