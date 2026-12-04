const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const MISSING_SCHEMA_CODES = new Set(['ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE']);

function loadMysql2() {
  const candidates = [
    path.join(ROOT_DIR, 'academic-service', 'node_modules', 'mysql2', 'promise.js'),
    path.join(ROOT_DIR, 'finance-service', 'node_modules', 'mysql2', 'promise.js'),
    'mysql2/promise',
  ];

  for (const candidate of candidates) {
    try {
      return createRequire(__filename)(candidate);
    } catch (_) {
      continue;
    }
  }

  throw new Error('Không tìm thấy thư viện mysql2. Hãy chạy npm install trong academic-service hoặc finance-service.');
}

function readEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return {};
  const result = {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const val = line.slice(eqIndex + 1).trim();
    result[key] = val;
  }
  return result;
}

function getSourceDbConfig() {
  const academicEnv = readEnvFile(path.join(ROOT_DIR, 'academic-service', '.env'));
  const financeEnv = readEnvFile(path.join(ROOT_DIR, 'finance-service', '.env'));
  return {
    academic: {
      host: process.env.DB_HOST || academicEnv.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || academicEnv.DB_PORT) || 3306,
      user: process.env.ACADEMIC_DB_USER || academicEnv.DB_USER || 'academic_user',
      password: process.env.ACADEMIC_DB_PASSWORD ?? academicEnv.DB_PASSWORD ?? 'academic_pass_123',
      database: academicEnv.DB_NAME || 'academic_db',
    },
    finance: {
      host: process.env.DB_HOST || financeEnv.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || financeEnv.DB_PORT) || 3306,
      user: process.env.FINANCE_DB_USER || financeEnv.DB_USER || 'finance_user',
      password: process.env.FINANCE_DB_PASSWORD ?? financeEnv.DB_PASSWORD ?? 'finance_pass_123',
      database: financeEnv.DB_NAME || 'finance_db',
    },
  };
}

function findReportingSqlPath() {
  const candidates = [
    path.join(ROOT_DIR, 'database', '04_reporting_db.sql'),
    path.join(ROOT_DIR, '..', 'cuoi_ky_thht', 'SV2', 'database', '04_reporting_db.sql'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function adaptSqlForMariaDb(sql) {
  return sql
    .replace(
      /REGEXP_LIKE\(\s*student_id\s*,\s*'\^SV\[0-9\]\{6\}\$'\s*,\s*'c'\s*\)/g,
      () => "student_id REGEXP BINARY '^SV[0-9]{6}$'"
    )
    .replace(/\bSTORED\s+NOT\s+NULL\b/g, 'STORED');
}

async function createRootConnection(mysql) {
  const dbCfg = getSourceDbConfig();
  return mysql.createConnection({
    host: process.env.DB_HOST || dbCfg.academic.host,
    port: Number(process.env.DB_PORT) || dbCfg.academic.port,
    user: process.env.DB_ROOT_USER || 'root',
    password: process.env.DB_ROOT_PASSWORD ?? '',
    multipleStatements: true,
    charset: 'utf8mb4',
    timezone: 'Z',
  });
}

async function runSqlFile(conn, filePath, isMariaDb) {
  const rawSql = fs.readFileSync(filePath, 'utf8');
  const sql = isMariaDb ? adaptSqlForMariaDb(rawSql) : rawSql;
  await conn.query(sql);
}

async function checkDatabases(mysql) {
  const cfg = getSourceDbConfig();
  let academicConn;
  let financeConn;

  try {
    academicConn = await mysql.createConnection({
      ...cfg.academic,
      connectTimeout: 3000,
      timezone: 'Z',
    });
    const [studentsCount] = await academicConn.query('SELECT COUNT(*) AS cnt FROM students');
    const [facultiesCount] = await academicConn.query('SELECT COUNT(*) AS cnt FROM faculties');

    financeConn = await mysql.createConnection({
      ...cfg.finance,
      connectTimeout: 3000,
      timezone: 'Z',
    });
    const [tuitionCount] = await financeConn.query('SELECT COUNT(*) AS cnt FROM tuition_fees');

    return {
      ready: true,
      faculties: Number(facultiesCount[0].cnt),
      students: Number(studentsCount[0].cnt),
      tuitions: Number(tuitionCount[0].cnt),
    };
  } catch (err) {
    const code = err.code || 'DB_CONNECTION_ERROR';
    return {
      ready: false,
      missingSchema: MISSING_SCHEMA_CODES.has(code),
      code,
      reason: `${code}: ${err.message}`,
    };
  } finally {
    if (academicConn) await academicConn.end().catch(() => {});
    if (financeConn) await financeConn.end().catch(() => {});
  }
}

async function checkReportingDatabase(mysql, sv2Dir) {
  const sv2Env = sv2Dir ? readEnvFile(path.join(sv2Dir, '.env')) : {};
  const cfg = getSourceDbConfig();
  let reportingConn;

  try {
    reportingConn = await mysql.createConnection({
      host: process.env.DB_HOST || sv2Env.DB_HOST || cfg.academic.host,
      port: Number(process.env.DB_PORT || sv2Env.DB_PORT || cfg.academic.port) || 3306,
      user: process.env.REPORTING_DB_USER || sv2Env.DB_USER || 'reporting_user',
      password: process.env.REPORTING_DB_PASSWORD ?? sv2Env.DB_PASSWORD ?? 'reporting_pass_123',
      database: sv2Env.DB_NAME || 'reporting_db',
      connectTimeout: 3000,
      timezone: 'Z',
    });
    const [rows] = await reportingConn.query('SELECT COUNT(*) AS cnt FROM tuition_replica');
    return { ready: true, replicas: Number(rows[0].cnt) };
  } catch (err) {
    const code = err.code || 'DB_CONNECTION_ERROR';
    return {
      ready: false,
      missingSchema: MISSING_SCHEMA_CODES.has(code),
      code,
      reason: `${code}: ${err.message}`,
    };
  } finally {
    if (reportingConn) await reportingConn.end().catch(() => {});
  }
}

async function initReportingDatabase(conn, isMariaDb) {
  const sqlPath = findReportingSqlPath();
  if (!sqlPath) {
    return { skipped: true };
  }

  await runSqlFile(conn, sqlPath, isMariaDb);
  const reportingPass = process.env.REPORTING_DB_PASSWORD || 'reporting_pass_123';
  await conn.query("CREATE USER IF NOT EXISTS 'reporting_user'@'localhost' IDENTIFIED BY ?;", [reportingPass]);
  await conn.query("CREATE USER IF NOT EXISTS 'reporting_user'@'127.0.0.1' IDENTIFIED BY ?;", [reportingPass]);
  await conn.query("GRANT SELECT, INSERT, UPDATE, DELETE ON reporting_db.* TO 'reporting_user'@'localhost';");
  await conn.query("GRANT SELECT, INSERT, UPDATE, DELETE ON reporting_db.* TO 'reporting_user'@'127.0.0.1';");
  await conn.query('FLUSH PRIVILEGES;');
  return { skipped: false, sqlPath };
}

async function main() {
  const mode = process.argv[2] || '--init';
  const mysql = loadMysql2();

  if (mode === '--check') {
    const status = await checkDatabases(mysql);
    const reporting = await checkReportingDatabase(mysql);
    console.log(JSON.stringify({ ...status, reporting }, null, 2));
    process.exit(status.ready ? 0 : 1);
  }

  let conn;
  try {
    conn = await createRootConnection(mysql);
    const [versionRows] = await conn.query('SELECT VERSION() AS version');
    const dbVersion = String(versionRows[0].version || '');
    const isMariaDb = dbVersion.toLowerCase().includes('mariadb');

    if (mode === '--init') {
      await runSqlFile(conn, path.join(ROOT_DIR, 'database', '01_academic_db.sql'), isMariaDb);
      await runSqlFile(conn, path.join(ROOT_DIR, 'database', '02_finance_db.sql'), isMariaDb);
      const status = await checkDatabases(mysql);
      if (!status.ready) {
        throw new Error(`Khởi tạo xong nhưng kiểm tra kết nối thất bại: ${status.reason}`);
      }
      console.log(
        `[init-db] Đã khởi tạo thành công (${dbVersion}${isMariaDb ? ' - chế độ tương thích MariaDB' : ''}): ` +
        `${status.faculties} khoa, ${status.students} sinh viên, ${status.tuitions} bản ghi học phí.`
      );
      return;
    }

    if (mode === '--init-reporting') {
      const repRes = await initReportingDatabase(conn, isMariaDb);
      if (repRes.skipped) {
        console.log('[init-db] Không tìm thấy database/04_reporting_db.sql của SV2, bỏ qua reporting_db.');
        return;
      }
      const status = await checkReportingDatabase(mysql);
      if (!status.ready) {
        throw new Error(`Khởi tạo reporting_db thất bại: ${status.reason}`);
      }
      console.log(`[init-db] Đã khởi tạo reporting_db + reporting_user thành công (từ ${repRes.sqlPath}).`);
      return;
    }

    if (mode === '--reset') {
      await runSqlFile(conn, path.join(ROOT_DIR, 'database', '03_reset_demo.sql'), isMariaDb);
      const status = await checkDatabases(mysql);
      console.log('[init-db] Đã reset dữ liệu demo về baseline 2026-11-30T01:00:00.000Z và khôi phục quyền finance_user.', status);
      return;
    }

    if (mode === '--revoke-finance') {
      await conn.query("REVOKE SELECT, UPDATE ON finance_db.tuition_fees FROM 'finance_user'@'localhost';");
      await conn.query("REVOKE SELECT, UPDATE ON finance_db.tuition_fees FROM 'finance_user'@'127.0.0.1';");
      await conn.query('FLUSH PRIVILEGES;');
      console.log('[init-db] Đã tạm thu hồi quyền finance_user trên finance_db.tuition_fees (mô phỏng Finance 503).');
      return;
    }

    if (mode === '--restore-finance') {
      await conn.query("GRANT SELECT, UPDATE ON finance_db.tuition_fees TO 'finance_user'@'localhost';");
      await conn.query("GRANT SELECT, UPDATE ON finance_db.tuition_fees TO 'finance_user'@'127.0.0.1';");
      await conn.query('FLUSH PRIVILEGES;');
      console.log('[init-db] Đã khôi phục quyền SELECT, UPDATE cho finance_user.');
      return;
    }

    console.error(`Tham số không hợp lệ: ${mode}. Hỗ trợ: --init | --init-reporting | --check | --reset | --revoke-finance | --restore-finance`);
    process.exit(1);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[init-db] Lỗi:', err.message);
    process.exit(1);
  });
}

module.exports = {
  getSourceDbConfig,
  checkDatabases,
  checkReportingDatabase,
  findReportingSqlPath,
  main,
};
