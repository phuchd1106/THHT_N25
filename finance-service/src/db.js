const mysql = require('mysql2/promise');

// Pool duy nhất, chỉ kết nối tới Finance Database bằng cấu hình môi trường.
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  connectTimeout: 3000,
  timezone: 'Z',
  // Finance Database dùng caching_sha2_password; chỉ cho lấy khóa RSA qua loopback.
  allowPublicKeyRetrieval: (process.env.DB_HOST || '127.0.0.1') === '127.0.0.1',
});

// Theo dõi kết nối vật lý đã chuyển múi giờ phiên làm việc sang UTC.
const utcInitializedConnections = new WeakSet();

async function getUtcConnection() {
  const conn = await pool.getConnection();
  const physicalConn = conn.connection || conn;

  if (!utcInitializedConnections.has(physicalConn)) {
    try {
      await conn.query("SET time_zone = '+00:00'");
      utcInitializedConnections.add(physicalConn);
    } catch (err) {
      conn.destroy();
      throw err;
    }
  }

  return conn;
}

async function query(sql, params) {
  const conn = await getUtcConnection();
  try {
    return await conn.query(sql, params);
  } finally {
    conn.release();
  }
}

async function execute(sql, params) {
  const conn = await getUtcConnection();
  try {
    return await conn.execute(sql, params);
  } finally {
    conn.release();
  }
}

async function withTransaction(callback) {
  const conn = await getUtcConnection();
  let transactionStarted = false;

  try {
    await conn.beginTransaction();
    transactionStarted = true;
    const result = await callback(conn);
    await conn.commit();
    transactionStarted = false;
    return result;
  } catch (err) {
    if (transactionStarted) {
      await conn.rollback();
    }
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  pool,
  query,
  execute,
  withTransaction,
};
