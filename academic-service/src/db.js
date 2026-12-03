const mysql = require('mysql2/promise');

/**
 * Tạo duy nhất một Connection Pool bằng mysql2/promise để kết nối riêng tới academic_db.
 * - Không ghi cứng mật khẩu hay thông tin tài khoản trong mã nguồn; toàn bộ đọc từ .env.
 * - Academic API chỉ sử dụng tài khoản academic_user (chỉ có quyền SELECT trên academic_db),
 *   tuyệt đối không kết nối tới finance_db.
 */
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
  // Bắt buộc mysql2 diễn giải dữ liệu DATETIME(3) đọc từ MySQL theo chuẩn UTC
  timezone: 'Z',
  // Demo cục bộ: cho phép mysql2 lấy khóa RSA của MySQL qua loopback.
  // Kết nối từ xa cần TLS hoặc khóa máy chủ được xác thực riêng.
  allowPublicKeyRetrieval: (process.env.DB_HOST || '127.0.0.1') === '127.0.0.1',
});

/**
 * Theo dõi các kết nối vật lý (underlying PoolConnection) đã thiết lập thành công
 * phiên làm việc UTC (+00:00).
 *
 * Dùng WeakSet để khi một kết nối vật lý bị đóng hoặc hủy khỏi pool,
 * bộ thu gom rác (Garbage Collector) tự giải phóng tham chiếu, không gây rò rỉ bộ nhớ.
 */
const utcInitializedConnections = new WeakSet();

/**
 * Xác định đối tượng kết nối vật lý thực sự bên trong lớp bọc của mysql2/promise.
 * Trong mysql2/promise, mỗi lần pool.getConnection() trả về một đối tượng PromisePoolConnection mới,
 * còn thuộc tính conn.connection chính là PoolConnection vật lý được tái sử dụng trong pool.
 */
function getPhysicalConnection(promiseConn) {
  return promiseConn && promiseConn.connection ? promiseConn.connection : promiseConn;
}

/**
 * Mượn một kết nối từ pool và bảo đảm kết nối vật lý đó đã hoàn tất
 * lệnh SET time_zone = '+00:00' trước khi thực thi bất kỳ truy vấn nghiệp vụ nào.
 *
 * Cơ chế an toàn:
 * - Chỉ đánh dấu vào WeakSet SAU KHI await conn.query("SET time_zone = '+00:00'") thành công.
 * - Nếu thiết lập UTC thất bại: gọi conn.destroy() để đóng và loại kết nối khỏi pool,
 *   sau đó ném lỗi ra ngoài (không bao giờ trả về cho truy vấn nghiệp vụ và không gọi release()).
 */
async function getUtcConnection() {
  const conn = await pool.getConnection();
  const physicalConn = getPhysicalConnection(conn);

  if (!utcInitializedConnections.has(physicalConn)) {
    try {
      await conn.query("SET time_zone = '+00:00'");
      utcInitializedConnections.add(physicalConn);
    } catch (err) {
      // Hủy kết nối bị lỗi ngay lập tức để không quay trở lại pool ở trạng thái chưa chuẩn UTC
      conn.destroy();
      throw err;
    }
  }

  return conn;
}

/**
 * Thực thi truy vấn dạng query() (dùng cho Health Check, COUNT và phân trang LIMIT ? OFFSET ?).
 * Nếu getUtcConnection() ném lỗi (kết nối đã bị destroy), hàm thoát ngay nên không gọi release().
 * Nếu đã có kết nối hợp lệ, conn.release() luôn chạy trong finally để tránh rò rỉ connection.
 */
async function query(sql, params) {
  const conn = await getUtcConnection();
  try {
    return await conn.query(sql, params);
  } finally {
    conn.release();
  }
}

/**
 * Thực thi truy vấn prepared statement dạng execute() (dùng cho truy vấn chi tiết theo student_id).
 * Luôn giải phóng kết nối hợp lệ về pool trong finally.
 */
async function execute(sql, params) {
  const conn = await getUtcConnection();
  try {
    return await conn.execute(sql, params);
  } finally {
    conn.release();
  }
}

module.exports = {
  pool,
  query,
  execute,
};
