const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { createRequire } = require('module');
const {
  getSourceDbConfig,
  checkDatabases,
  checkReportingDatabase,
  findReportingSqlPath,
} = require('./init-db');

const SV3_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(SV3_DIR, '..');
const XAMPP_MYSQLD = 'C:\\xampp\\mysql\\bin\\mysqld.exe';
const XAMPP_MY_INI = 'C:\\xampp\\mysql\\bin\\my.ini';

function findSv2IntegrationDir() {
  const candidates = [
    path.join(ROOT_DIR, 'integration-service'),
    path.join(ROOT_DIR, '..', 'cuoi_ky_thht', 'SV2', 'integration-service'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'src', 'server.js'))) || null;
}

const SERVICES = [
  {
    key: 'academic',
    label: 'Academic API (SV1)',
    dir: path.join(ROOT_DIR, 'academic-service'),
    entry: 'src/server.js',
    port: 3001,
    healthUrl: 'http://localhost:3001/health',
  },
  {
    key: 'finance',
    label: 'Finance API (SV1)',
    dir: path.join(ROOT_DIR, 'finance-service'),
    entry: 'src/server.js',
    port: 3002,
    healthUrl: 'http://localhost:3002/health',
  },
  {
    key: 'federation',
    label: 'Federation API (SV3)',
    dir: path.join(SV3_DIR, 'federation-service'),
    entry: 'src/server.js',
    port: 3004,
    healthUrl: 'http://localhost:3004/health',
  },
  {
    key: 'ui',
    label: 'Comparison UI (SV3)',
    dir: path.join(SV3_DIR, 'comparison-ui'),
    entry: 'server.js',
    port: 3005,
    healthUrl: 'http://localhost:3005/health',
  },
];

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(600);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      resolve(false);
    });
    socket.connect(port, host);
  });
}

async function waitForPort(port, host = '127.0.0.1', timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(port, host)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function waitForHealth(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch (_) {
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function ensureEnvAndModules(serviceDir, requireNpm) {
  const envPath = path.join(serviceDir, '.env');
  const envExamplePath = path.join(serviceDir, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
    fs.copyFileSync(envExamplePath, envPath);
    console.log(`[start-all] Đã tạo ${path.relative(ROOT_DIR, envPath)} từ .env.example`);
  }

  if (requireNpm) {
    const pkgPath = path.join(serviceDir, 'package.json');
    const modulesPath = path.join(serviceDir, 'node_modules');
    if (fs.existsSync(pkgPath) && !fs.existsSync(modulesPath)) {
      console.log(`[start-all] Đang cài đặt dependencies cho ${path.basename(serviceDir)}...`);
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install'], {
        cwd: serviceDir,
        stdio: 'inherit',
      });
    }
  }
}

function pipePrefixed(stream, prefix, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim()) target.write(`[${prefix}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.trim()) target.write(`[${prefix}] ${buffer}\n`);
  });
}

async function ensureInitialSv2Sync() {
  try {
    const metricsRes = await fetch('http://127.0.0.1:3003/api/replication/metrics?semester=2026-1');
    const metricsJson = await metricsRes.json();
    if (metricsRes.ok && metricsJson.success && !metricsJson.data?.last_sync_at) {
      const syncRes = await fetch('http://127.0.0.1:3003/api/replication/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ semester: '2026-1', mode: 'full' }),
      });
      const syncJson = await syncRes.json();
      if (syncRes.ok && syncJson.success) {
        console.log(
          `[start-all] SV2 Full Sync ban đầu hoàn tất: ${syncJson.data.received} bản ghi (${syncJson.data.duration_ms}ms)`
        );
      }
    }
  } catch (_) {
  }
}

async function main() {
  const spawnedChildren = [];
  let mysqldChild = null;

  const cleanup = () => {
    for (const child of spawnedChildren) {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    }
    if (mysqldChild && !mysqldChild.killed) {
      mysqldChild.kill('SIGTERM');
    }
  };

  process.on('SIGINT', () => {
    console.log('\n[start-all] Đang dừng các service...');
    cleanup();
    setTimeout(() => process.exit(0), 500);
  });

  process.on('SIGTERM', () => {
    cleanup();
    setTimeout(() => process.exit(0), 500);
  });

  for (const svc of SERVICES) {
    ensureEnvAndModules(svc.dir, svc.key !== 'ui');
  }

  const dbCfg = getSourceDbConfig();
  const dbHost = dbCfg.academic.host;
  const dbPort = dbCfg.academic.port;
  const dbRunning = await isPortOpen(dbPort, dbHost);

  if (!dbRunning) {
    const isLocalXampp =
      (dbHost === '127.0.0.1' || dbHost === 'localhost') &&
      dbPort === 3306 &&
      fs.existsSync(XAMPP_MYSQLD) &&
      fs.existsSync(XAMPP_MY_INI);

    if (isLocalXampp) {
      console.log('[start-all] Port 3306 chưa mở. Đang khởi động MySQL/MariaDB từ XAMPP...');
      mysqldChild = spawn(XAMPP_MYSQLD, [`--defaults-file=${XAMPP_MY_INI}`, '--standalone'], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      const ready = await waitForPort(dbPort, dbHost, 15000);
      if (!ready) {
        throw new Error('Không thể khởi động MySQL trên port 3306.');
      }
    } else {
      throw new Error(
        `Không thể kết nối tới MySQL tại ${dbHost}:${dbPort}. Hãy bật MySQL Server (hoặc kiểm tra DB_HOST/DB_PORT trong .env) rồi chạy lại.`
      );
    }
  }

  const mysql = createRequire(__filename)(
    path.join(ROOT_DIR, 'academic-service', 'node_modules', 'mysql2', 'promise.js')
  );
  const dbStatus = await checkDatabases(mysql);
  if (!dbStatus.ready) {
    cleanup();
    const hint = dbStatus.missingSchema
      ? 'Nếu đây là máy mới chưa nạp schema SV1, hãy chạy thủ công: node SV3/scripts/init-db.js --init'
      : 'Kiểm tra kết nối MySQL, cấu hình .env hoặc quyền tài khoản academic_user / finance_user (không tự nạp lại để tránh ghi đè dữ liệu hiện có).';
    throw new Error(`Kiểm tra CSDL nguồn thất bại (${dbStatus.reason}). ${hint}`);
  }

  console.log(
    `[start-all] CSDL nguồn sẵn sàng: ${dbStatus.faculties} khoa, ${dbStatus.students} sinh viên, ${dbStatus.tuitions} khoản học phí.`
  );

  for (const svc of SERVICES) {
    const alreadyRunning = await isPortOpen(svc.port);
    if (alreadyRunning) {
      console.log(`[start-all] ${svc.label} đã chạy sẵn trên port ${svc.port}.`);
      continue;
    }

    const child = spawn(process.execPath, [svc.entry], {
      cwd: svc.dir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    spawnedChildren.push(child);
    pipePrefixed(child.stdout, svc.key, process.stdout);
    pipePrefixed(child.stderr, svc.key, process.stderr);

    const healthy = await waitForHealth(svc.healthUrl, 15000);
    if (!healthy) {
      cleanup();
      throw new Error(`${svc.label} không phản hồi health check tại ${svc.healthUrl}`);
    }
    console.log(`[start-all] ${svc.label} -> UP (${svc.healthUrl})`);
  }

  let sv2Running = await isPortOpen(3003);
  const sv2Dir = findSv2IntegrationDir();
  if (!sv2Running && sv2Dir && findReportingSqlPath()) {
    const repStatus = await checkReportingDatabase(mysql, sv2Dir);
    if (!repStatus.ready) {
      const repHint = repStatus.missingSchema
        ? 'Chạy "node SV3/scripts/init-db.js --init-reporting" nếu muốn khởi tạo reporting_db.'
        : 'Kiểm tra cấu hình hoặc quyền kết nối reporting_db.';
      console.error(`[start-all] Bỏ qua SV2 Replication API do lỗi kết nối reporting_db (${repStatus.reason}). ${repHint}`);
    } else {
      const sv2HasEnv = fs.existsSync(path.join(sv2Dir, '.env'));
      const sv2HasModules = fs.existsSync(path.join(sv2Dir, 'node_modules'));
      const sv2Env = { ...process.env };
      if (!sv2HasModules) {
        sv2Env.NODE_PATH = path.join(ROOT_DIR, 'academic-service', 'node_modules');
      }
      if (!sv2HasEnv) {
        Object.assign(sv2Env, {
          PORT: '3003',
          ACADEMIC_URL: 'http://127.0.0.1:3001',
          FINANCE_URL: 'http://127.0.0.1:3002',
          DB_HOST: dbHost,
          DB_PORT: String(dbPort),
          DB_USER: process.env.REPORTING_DB_USER || 'reporting_user',
          DB_PASSWORD: process.env.REPORTING_DB_PASSWORD || 'reporting_pass_123',
          DB_NAME: 'reporting_db',
          SOURCE_TIMEOUT_MS: '3000',
          SYNC_PAGE_SIZE: '100',
        });
      }

      const sv2Child = spawn(process.execPath, ['src/server.js'], {
        cwd: sv2Dir,
        env: sv2Env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      spawnedChildren.push(sv2Child);
      pipePrefixed(sv2Child.stdout, 'replication', process.stdout);
      pipePrefixed(sv2Child.stderr, 'replication', process.stderr);

      const sv2Healthy = await waitForHealth('http://127.0.0.1:3003/health', 15000);
      if (sv2Healthy) {
        sv2Running = true;
        console.log('[start-all] Replication API (SV2) -> UP (http://127.0.0.1:3003/health)');
        await ensureInitialSv2Sync();
      } else {
        console.log('[start-all] Không khởi chạy được Replication API (SV2); UI sẽ dùng chế độ Mock.');
      }
    }
  } else if (sv2Running) {
    console.log('[start-all] Replication API (SV2) đã chạy sẵn trên port 3003.');
  }

  console.log('\n============================================================');
  console.log(`Hệ thống demo ${sv2Running ? 'SV1 + SV2 + SV3' : 'SV1 + SV3'} đã sẵn sàng!`);
  console.log('  - Comparison UI  : http://localhost:3005');
  console.log('  - Federation API : http://localhost:3004/api/federation/students/SV230002');
  if (sv2Running) {
    console.log('  - Replication API: http://127.0.0.1:3003/api/replication/students/SV230002/tuition');
  }
  console.log('  - Academic API   : http://localhost:3001/health');
  console.log('  - Finance API    : http://localhost:3002/health');
  console.log('Nhấn Ctrl+C để dừng các service đã khởi chạy.');
  console.log('============================================================\n');
}

main().catch((err) => {
  console.error('[start-all] Lỗi:', err.message);
  process.exit(1);
});
