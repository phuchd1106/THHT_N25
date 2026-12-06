require('dotenv').config();
// Nạp biến môi trường trước khi khởi tạo Connection Pool trong db.js

const express = require('express');
const cors = require('cors');
const db = require('./db');
const {
  isValidStudentId,
  parsePagination,
  nowIsoUtc,
  serializeStudent,
  sendSuccess,
  sendError,
  handleUnexpectedError,
} = require('./utils');

const app = express();
const PORT = Number(process.env.PORT) || 3001;

// ============================================================================
// 1. MIDDLEWARE NỀN (Đúng thứ tự Express 4: cors -> express.json -> routes)
// ============================================================================
app.use(cors());
app.use(express.json());

// Câu SELECT chuẩn dùng chung cho cả endpoint danh sách và chi tiết.
// Dùng DATE_FORMAT(s.date_of_birth, '%Y-%m-%d') để trả chuỗi thuần YYYY-MM-DD,
// tránh mysql2 chuyển thành JS Date gây lệch ngày do múi giờ.
const STUDENT_SELECT_COLUMNS = `
  s.student_id,
  s.full_name,
  DATE_FORMAT(s.date_of_birth, '%Y-%m-%d') AS date_of_birth,
  s.gender,
  s.email,
  s.faculty_id,
  f.faculty_code,
  f.faculty_name,
  s.class_name,
  s.enrollment_year,
  s.academic_status,
  s.updated_at
`;

// ============================================================================
// 2. CÁC API ENDPOINT (Giữ nguyên tuyệt đối API Contract đã thống nhất)
// ============================================================================

/**
 * Endpoint 1: GET /health
 * Kiểm tra Academic API đang chạy và thực sự truy cập được bảng students trong academic_db.
 * Nếu MySQL dừng hoặc tài khoản academic_user bị mất quyền -> trả HTTP 503 DATABASE_UNAVAILABLE.
 */
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1 FROM students LIMIT 1');
    return sendSuccess(res, {
      service: 'academic-api',
      status: 'UP',
      database: 'CONNECTED',
      timestamp: nowIsoUtc(),
    });
  } catch (err) {
    return handleUnexpectedError(res, err);
  }
});

/**
 * Endpoint 2: GET /api/academic/students?page=1&page_size=10
 * Lấy danh sách sinh viên có phân trang, JOIN bảng faculties, sắp xếp theo student_id ASC.
 * Không truy cập Finance Database; từ chối mọi query parameter ngoài page và page_size.
 */
app.get('/api/academic/students', async (req, res) => {
  const allowedQueryKeys = new Set(['page', 'page_size']);
  const unknownKeys = Object.keys(req.query).filter((key) => !allowedQueryKeys.has(key));

  if (unknownKeys.length > 0) {
    return sendError(
      res,
      400,
      'INVALID_REQUEST',
      `Tham số truy vấn không được hỗ trợ: ${unknownKeys.join(', ')}.`
    );
  }

  const pagination = parsePagination(req.query);
  if (!pagination.valid) {
    return sendError(res, 400, 'INVALID_REQUEST', pagination.message);
  }

  try {
    const [countRows] = await db.query('SELECT COUNT(*) AS total_items FROM students');
    const totalItems = Number(countRows[0].total_items);
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pagination.pageSize);

    // Dùng db.query() với tham số số nguyên đã kiểm tra chặt cho LIMIT ? OFFSET ?
    // để tránh lỗi ER_WRONG_ARGUMENTS của prepared statement trên MySQL 8+.
    const [rows] = await db.query(
      `SELECT ${STUDENT_SELECT_COLUMNS}
       FROM students s
       INNER JOIN faculties f ON s.faculty_id = f.faculty_id
       ORDER BY s.student_id ASC
       LIMIT ? OFFSET ?`,
      [pagination.pageSize, pagination.offset]
    );

    return sendSuccess(res, {
      items: rows.map(serializeStudent),
      pagination: {
        page: pagination.page,
        page_size: pagination.pageSize,
        total_items: totalItems,
        total_pages: totalPages,
      },
    });
  } catch (err) {
    return handleUnexpectedError(res, err);
  }
});

/**
 * Endpoint 3: GET /api/academic/students/:student_id
 * Lấy thông tin chi tiết một sinh viên kèm khoa theo student_id (phục vụ SV3 - Federation).
 * Dùng db.execute() (prepared statement) với parameterized query.
 */
app.get('/api/academic/students/:student_id', async (req, res) => {
  const { student_id } = req.params;

  if (!isValidStudentId(student_id)) {
    return sendError(
      res,
      400,
      'INVALID_STUDENT_ID',
      'Mã sinh viên không hợp lệ. Định dạng bắt buộc: SV kèm 6 chữ số (ví dụ: SV230002).'
    );
  }

  try {
    const [rows] = await db.execute(
      `SELECT ${STUDENT_SELECT_COLUMNS}
       FROM students s
       INNER JOIN faculties f ON s.faculty_id = f.faculty_id
       WHERE s.student_id = ?`,
      [student_id]
    );

    if (rows.length === 0) {
      return sendError(
        res,
        404,
        'STUDENT_NOT_FOUND',
        `Không tìm thấy sinh viên có mã ${student_id}.`
      );
    }

    return sendSuccess(res, serializeStudent(rows[0]));
  } catch (err) {
    return handleUnexpectedError(res, err);
  }
});

// ============================================================================
// 3. XỬ LÝ ENDPOINT KHÔNG TỒN TẠI (404 Handler)
// Đặt sau toàn bộ routes và trước Error-handling middleware.
// ============================================================================
app.use((req, res) => {
  return sendError(
    res,
    404,
    'INVALID_REQUEST',
    `Không tìm thấy endpoint ${req.method} ${req.originalUrl}.`
  );
});

// ============================================================================
// 4. ERROR-HANDLING MIDDLEWARE (Bắt buộc đủ 4 tham số: err, req, res, next)
// Lỗi JSON sai cú pháp từ express.json() đi thẳng vào đây, không bị 404 handler chặn.
// ============================================================================
app.use((err, req, res, next) => {
  if (
    err &&
    (err.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && err.status === 400 && 'body' in err))
  ) {
    return sendError(
      res,
      400,
      'INVALID_REQUEST',
      'Dữ liệu JSON không hợp lệ.'
    );
  }

  return handleUnexpectedError(res, err);
});

app.listen(PORT, () => {
  console.log(`[academic-api] Running on http://localhost:${PORT}`);
});