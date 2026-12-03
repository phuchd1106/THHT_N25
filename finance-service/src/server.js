require('dotenv').config();
// Nạp cấu hình trước khi db.js tạo Connection Pool.

const express = require('express');
const cors = require('cors');
const db = require('./db');
const {
  isValidStudentId,
  isValidSemester,
  parsePagination,
  validateAmount,
  validateTuitionAmounts,
  parseUpdatedSince,
  serializeTuition,
  sendSuccess,
  sendError,
  handleUnexpectedError,
} = require('./utils');

const app = express();
const PORT = Number(process.env.PORT) || 3002;
const TUITION_COLUMNS = `
  fee_id,
  student_id,
  semester_code,
  total_amount,
  paid_amount,
  remaining_amount,
  payment_status,
  updated_at
`;

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.apiCode = code;
  }
}

// Thứ tự middleware theo hợp đồng: CORS, JSON parser, routes.
app.use(cors());
app.use(express.json());

app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1 FROM tuition_fees LIMIT 1');
    return sendSuccess(res, {
      service: 'finance-api',
      status: 'UP',
      database: 'CONNECTED',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return handleUnexpectedError(res, err);
  }
});

app.get('/api/finance/students/:student_id/tuition', async (req, res) => {
  const { student_id: studentId } = req.params;
  if (!isValidStudentId(studentId)) {
    return sendError(res, 400, 'INVALID_STUDENT_ID', 'Mã sinh viên phải đúng định dạng SV kèm 6 chữ số.');
  }

  const unknownKeys = Object.keys(req.query).filter((key) => key !== 'semester');
  if (unknownKeys.length > 0) {
    return sendError(res, 400, 'INVALID_REQUEST', `Tham số truy vấn không được hỗ trợ: ${unknownKeys.join(', ')}.`);
  }
  const semester = req.query.semester === undefined ? '2026-1' : req.query.semester;
  if (!isValidSemester(semester)) {
    return sendError(res, 400, 'INVALID_REQUEST', 'semester phải đúng định dạng YYYY-[1-3].');
  }

  try {
    const [rows] = await db.execute(
      `SELECT ${TUITION_COLUMNS}
       FROM tuition_fees
       WHERE student_id = ? AND semester_code = ?`,
      [studentId, semester]
    );
    if (rows.length === 0) {
      return sendError(res, 404, 'TUITION_NOT_FOUND', `Không tìm thấy học phí của ${studentId} kỳ ${semester}.`);
    }
    return sendSuccess(res, serializeTuition(rows[0]));
  } catch (err) {
    return handleUnexpectedError(res, err);
  }
});

app.get('/api/finance/tuitions', async (req, res) => {
  const allowedKeys = new Set(['page', 'page_size', 'semester', 'updated_since']);
  const unknownKeys = Object.keys(req.query).filter((key) => !allowedKeys.has(key));
  if (unknownKeys.length > 0) {
    return sendError(res, 400, 'INVALID_REQUEST', `Tham số truy vấn không được hỗ trợ: ${unknownKeys.join(', ')}.`);
  }

  const pagination = parsePagination(req.query);
  if (!pagination.valid) {
    return sendError(res, 400, 'INVALID_REQUEST', pagination.message);
  }
  const semester = req.query.semester === undefined ? '2026-1' : req.query.semester;
  if (!isValidSemester(semester)) {
    return sendError(res, 400, 'INVALID_REQUEST', 'semester phải đúng định dạng YYYY-[1-3].');
  }

  let updatedSince;
  if (req.query.updated_since !== undefined) {
    try {
      updatedSince = parseUpdatedSince(req.query.updated_since);
    } catch (err) {
      return sendError(res, 400, 'INVALID_REQUEST', err.message);
    }
  }

  const filterSql = updatedSince === undefined
    ? 'WHERE semester_code = ?'
    : 'WHERE semester_code = ? AND updated_at > ?';
  const filterParams = updatedSince === undefined ? [semester] : [semester, updatedSince];

  try {
    const [countRows] = await db.query(
      `SELECT COUNT(*) AS total_items FROM tuition_fees ${filterSql}`,
      filterParams
    );
    const totalItems = Number(countRows[0].total_items);
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pagination.pageSize);
    // query() bind LIMIT/OFFSET an toàn theo mẫu academic-service.
    const [rows] = await db.query(
      `SELECT ${TUITION_COLUMNS}
       FROM tuition_fees
       ${filterSql}
       ORDER BY student_id ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, pagination.pageSize, pagination.offset]
    );

    return sendSuccess(res, {
      items: rows.map(serializeTuition),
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

app.patch('/api/finance/students/:student_id/tuition', async (req, res) => {
  const { student_id: studentId } = req.params;
  if (!isValidStudentId(studentId)) {
    return sendError(res, 400, 'INVALID_STUDENT_ID', 'Mã sinh viên phải đúng định dạng SV kèm 6 chữ số.');
  }

  const unknownQueryKeys = Object.keys(req.query).filter((key) => key !== 'semester');
  if (unknownQueryKeys.length > 0) {
    return sendError(res, 400, 'INVALID_REQUEST', `Tham số truy vấn không được hỗ trợ: ${unknownQueryKeys.join(', ')}.`);
  }
  const semester = req.query.semester === undefined ? '2026-1' : req.query.semester;
  if (!isValidSemester(semester)) {
    return sendError(res, 400, 'INVALID_REQUEST', 'semester phải đúng định dạng YYYY-[1-3].');
  }

  const body = req.body;
  if (
    body === null ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length === 0
  ) {
    return sendError(res, 400, 'INVALID_REQUEST', 'Body phải là object không rỗng chỉ gồm total_amount và/hoặc paid_amount.');
  }
  const allowedBodyKeys = new Set(['total_amount', 'paid_amount']);
  const unknownBodyKeys = Object.keys(body).filter((key) => !allowedBodyKeys.has(key));
  if (unknownBodyKeys.length > 0) {
    return sendError(res, 400, 'INVALID_REQUEST', `Trường body không được hỗ trợ: ${unknownBodyKeys.join(', ')}.`);
  }

  let requestedAmounts;
  try {
    requestedAmounts = {};
    for (const key of Object.keys(body)) {
      requestedAmounts[key] = validateAmount(body[key], key);
    }
  } catch (err) {
    return sendError(res, 400, 'INVALID_REQUEST', err.message);
  }

  try {
    const row = await db.withTransaction(async (conn) => {
      // Khóa dòng để ghép giá trị mới với dữ liệu hiện tại một cách nhất quán.
      const [rows] = await conn.execute(
        `SELECT ${TUITION_COLUMNS}
         FROM tuition_fees
         WHERE student_id = ? AND semester_code = ?
         FOR UPDATE`,
        [studentId, semester]
      );
      if (rows.length === 0) {
        throw new ApiError(404, 'TUITION_NOT_FOUND', `Không tìm thấy học phí của ${studentId} kỳ ${semester}.`);
      }

      const current = rows[0];
      const oldTotal = Number(current.total_amount);
      const oldPaid = Number(current.paid_amount);
      const totalAmount = requestedAmounts.total_amount === undefined
        ? oldTotal
        : requestedAmounts.total_amount;
      const paidAmount = requestedAmounts.paid_amount === undefined
        ? oldPaid
        : requestedAmounts.paid_amount;

      try {
        validateTuitionAmounts(totalAmount, paidAmount);
      } catch (err) {
        throw new ApiError(400, 'INVALID_REQUEST', err.message);
      }

      // Không UPDATE khi dữ liệu không đổi để giữ nguyên updated_at.
      if (totalAmount !== oldTotal || paidAmount !== oldPaid) {
        await conn.execute(
          `UPDATE tuition_fees
           SET total_amount = ?, paid_amount = ?, updated_at = UTC_TIMESTAMP(3)
           WHERE fee_id = ?`,
          [totalAmount, paidAmount, current.fee_id]
        );
      }

      const [updatedRows] = await conn.execute(
        `SELECT ${TUITION_COLUMNS}
         FROM tuition_fees
         WHERE fee_id = ?`,
        [current.fee_id]
      );
      return updatedRows[0];
    });
    return sendSuccess(res, serializeTuition(row));
  } catch (err) {
    if (err instanceof ApiError) {
      return sendError(res, err.status, err.apiCode, err.message);
    }
    return handleUnexpectedError(res, err);
  }
});

// 404 route đặt sau tất cả endpoint và trước middleware lỗi.
app.use((req, res) => {
  return sendError(res, 404, 'INVALID_REQUEST', `Không tìm thấy endpoint ${req.method} ${req.originalUrl}.`);
});

// Middleware bốn tham số bắt cả JSON sai cú pháp từ express.json().
app.use((err, req, res, next) => {
  if (
    err &&
    (err.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && err.status === 400 && 'body' in err))
  ) {
    return sendError(res, 400, 'INVALID_REQUEST', 'Dữ liệu JSON không hợp lệ.');
  }
  return handleUnexpectedError(res, err);
});

app.listen(PORT, () => {
  console.log(`[finance-api] Running on http://localhost:${PORT}`);
});
