// Định dạng mã sinh viên theo API Contract: SV + đúng 6 chữ số (phân biệt HOA/thường)
const STUDENT_ID_REGEX = /^SV\d{6}$/;

// Chuỗi số nguyên dương hợp lệ (chặn 0, số âm, số thập phân, chữ cái, chuỗi rỗng, khoảng trắng)
const POSITIVE_INT_REGEX = /^[1-9]\d*$/;

// Định dạng thuần ngày sinh YYYY-MM-DD trả về từ DATE_FORMAT trong SQL
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Định dạng chuỗi ISO 8601 bắt buộc có ngày, giờ và múi giờ tường minh (Z hoặc ±HH:MM)
const ISO_8601_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;

/**
 * Danh sách mã lỗi thực sự thể hiện Database không khả dụng hoặc tài khoản
 * không thể truy cập Database/bảng -> trả HTTP 503 (DATABASE_UNAVAILABLE).
 *
 * Lưu ý:
 * - Không gom lỗi cú pháp SQL, sai cấu trúc bảng hay lỗi lập trình vào nhóm này (những lỗi đó trả 500).
 * - Không kiểm tra err.fatal === true một cách máy móc.
 */
const DB_UNAVAILABLE_CODES = new Set([
  // Lỗi mạng / kết nối / timeout / quá tải hoặc MySQL Server dừng
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'EPIPE',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'ER_CON_COUNT_ERROR',
  'ER_TOO_MANY_USER_CONNECTIONS',
  'ER_SERVER_SHUTDOWN',
  'ER_ABORTING_CONNECTION',
  // Lỗi mất quyền truy cập DB/bảng, tài khoản bị khóa hoặc DB không tồn tại
  'ER_ACCESS_DENIED_ERROR',
  'ER_ACCESS_DENIED_NO_PASSWORD_ERROR',
  'ER_DBACCESS_DENIED_ERROR',
  'ER_TABLEACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_ACCOUNT_HAS_BEEN_LOCKED',
]);

/**
 * Kiểm tra mã sinh viên theo regex ^SV\d{6}$.
 */
function isValidStudentId(studentId) {
  return typeof studentId === 'string' && STUDENT_ID_REGEX.test(studentId);
}

/**
 * Kiểm tra và chuẩn hóa tham số phân trang (page, page_size).
 * - Mặc định: page = 1, page_size = 10, tối đa page_size = 100.
 * - Từ chối: tham số lặp (Array), không phải chuỗi số nguyên dương, 0, số âm,
 *   số thập phân, chữ cái, hoặc page / page_size / offset vượt Number.MAX_SAFE_INTEGER.
 */
function parsePagination(query) {
  let page = DEFAULT_PAGE;
  let pageSize = DEFAULT_PAGE_SIZE;

  if (query.page !== undefined) {
    if (Array.isArray(query.page) || typeof query.page !== 'string') {
      return {
        valid: false,
        message: 'Tham số page phải là một chuỗi số nguyên dương duy nhất.',
      };
    }
    if (!POSITIVE_INT_REGEX.test(query.page)) {
      return {
        valid: false,
        message: 'Tham số page phải là số nguyên dương lớn hơn hoặc bằng 1.',
      };
    }
    page = Number(query.page);
    if (!Number.isSafeInteger(page)) {
      return {
        valid: false,
        message: 'Tham số page vượt quá giới hạn số nguyên an toàn.',
      };
    }
  }

  if (query.page_size !== undefined) {
    if (Array.isArray(query.page_size) || typeof query.page_size !== 'string') {
      return {
        valid: false,
        message: 'Tham số page_size phải là một chuỗi số nguyên dương duy nhất.',
      };
    }
    if (!POSITIVE_INT_REGEX.test(query.page_size)) {
      return {
        valid: false,
        message: `Tham số page_size phải là số nguyên dương từ 1 đến ${MAX_PAGE_SIZE}.`,
      };
    }
    pageSize = Number(query.page_size);
    if (!Number.isSafeInteger(pageSize) || pageSize > MAX_PAGE_SIZE) {
      return {
        valid: false,
        message: `Tham số page_size phải nằm trong khoảng từ 1 đến ${MAX_PAGE_SIZE}.`,
      };
    }
  }

  // Kiểm tra an toàn cho offset để tránh tràn số khi truyền xuống MySQL LIMIT ? OFFSET ?
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return {
      valid: false,
      message: 'Giá trị phân trang vượt quá giới hạn offset an toàn.',
    };
  }

  return {
    valid: true,
    page,
    pageSize,
    offset,
  };
}

/**
 * Trả về thời điểm hiện tại theo chuẩn ISO 8601 UTC (hậu tố Z, 3 chữ số mili-giây).
 */
function nowIsoUtc() {
  return new Date().toISOString();
}

/**
 * Chuyển đổi giá trị thời gian (DATETIME(3) UTC) sang chuỗi ISO 8601 UTC (có Z và 3 chữ số ms).
 *
 * Nguyên tắc chặt chẽ:
 * 1. mysql2 với timezone: 'Z' trả cột DATETIME(3) về dạng JavaScript Date theo UTC -> kiểm tra hợp lệ rồi toISOString().
 * 2. Nếu đầu vào là string: chỉ chấp nhận ISO 8601 có múi giờ tường minh (Z hoặc ±HH:MM) và ngày lịch hợp lệ.
 * 3. Từ chối null, undefined, Invalid Date và mọi chuỗi ngày giờ không có múi giờ
 *    (tránh JavaScript tự hiểu theo múi giờ Windows UTC+7 hoặc biến null thành 1970-01-01).
 */
function toIsoUtc(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error('Đối tượng Date không hợp lệ.');
    }
    return value.toISOString();
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = ISO_8601_WITH_TZ_REGEX.exec(trimmed);
    if (!match) {
      throw new Error('Chuỗi thời gian phải đúng chuẩn ISO 8601 và có múi giờ tường minh.');
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);

    // Kiểm tra giờ/phút/giây và ngày lịch thật (chặn các ngày ảo như 2026-02-31)
    if (hour > 23 || minute > 59 || second > 59) {
      throw new Error('Thành phần giờ/phút/giây của chuỗi thời gian không hợp lệ.');
    }
    const calendarCheck = new Date(Date.UTC(year, month - 1, day));
    if (
      calendarCheck.getUTCFullYear() !== year ||
      calendarCheck.getUTCMonth() + 1 !== month ||
      calendarCheck.getUTCDate() !== day
    ) {
      throw new Error('Ngày lịch trong chuỗi thời gian không tồn tại.');
    }

    if (match[8] !== 'Z') {
      const tzHour = Number(match[10]);
      const tzMinute = Number(match[11]);
      if (tzHour > 23 || tzMinute > 59) {
        throw new Error('Múi giờ (timezone offset) trong chuỗi thời gian không hợp lệ.');
      }
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error('Không thể chuyển đổi chuỗi thời gian sang UTC.');
    }
    return parsed.toISOString();
  }

  throw new Error('Giá trị thời gian không hợp lệ hoặc bị thiếu (null/undefined).');
}

/**
 * Chuẩn hóa bản ghi sinh viên (kèm thông tin khoa) trả ra JSON đúng API Contract.
 * Giữ nguyên chuỗi date_of_birth dạng YYYY-MM-DD từ DATE_FORMAT trong SQL,
 * tuyệt đối không chuyển sang JavaScript Date để tránh lệch ngày do timezone.
 */
function serializeStudent(row) {
  if (typeof row.date_of_birth !== 'string' || !DATE_ONLY_REGEX.test(row.date_of_birth)) {
    throw new Error('Định dạng date_of_birth đọc từ database không hợp lệ.');
  }

  return {
    student_id: row.student_id,
    full_name: row.full_name,
    date_of_birth: row.date_of_birth,
    gender: row.gender,
    email: row.email,
    faculty_id: Number(row.faculty_id),
    faculty_code: row.faculty_code,
    faculty_name: row.faculty_name,
    class_name: row.class_name,
    enrollment_year: Number(row.enrollment_year),
    academic_status: row.academic_status,
    updated_at: toIsoUtc(row.updated_at),
  };
}

/**
 * Phản hồi thành công theo envelope chuẩn: { success: true, data }
 */
function sendSuccess(res, data, status = 200) {
  return res.status(status).json({
    success: true,
    data,
  });
}

/**
 * Phản hồi lỗi theo envelope chuẩn: { success: false, error: { code, message } }
 */
function sendError(res, status, code, message) {
  return res.status(status).json({
    success: false,
    error: {
      code,
      message,
    },
  });
}

/**
 * Phân loại và phản hồi lỗi hệ thống tập trung:
 * - Mã lỗi thuộc DB_UNAVAILABLE_CODES -> HTTP 503 (DATABASE_UNAVAILABLE).
 * - Các lỗi còn lại (lỗi SQL, lỗi cấu trúc bảng, lỗi logic/runtime) -> HTTP 500 (INTERNAL_ERROR).
 *
 * Chỉ ghi log thông tin tối thiểu (err.code, err.name, err.message),
 * xử lý an toàn cả khi đối tượng lỗi là null/undefined/primitive,
 * không bao giờ lộ raw SQL, mật khẩu hay stack trace cho client.
 */
function handleUnexpectedError(res, err) {
  const isObj = typeof err === 'object' && err !== null;
  const errCode = isObj && typeof err.code === 'string' ? err.code : null;
  const errName = isObj && typeof err.name === 'string' ? err.name : 'Error';
  const errMessage = isObj && typeof err.message === 'string'
    ? err.message
    : String(err || 'Unknown error');

  console.error('[academic-api] Error:', {
    code: errCode,
    name: errName,
    message: errMessage,
  });

  if (errCode && DB_UNAVAILABLE_CODES.has(errCode)) {
    return sendError(
      res,
      503,
      'DATABASE_UNAVAILABLE',
      'Academic Database hiện không khả dụng.'
    );
  }

  return sendError(
    res,
    500,
    'INTERNAL_ERROR',
    'Đã xảy ra lỗi hệ thống nội bộ tại Academic API.'
  );
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  DB_UNAVAILABLE_CODES,
  isValidStudentId,
  parsePagination,
  nowIsoUtc,
  toIsoUtc,
  serializeStudent,
  sendSuccess,
  sendError,
  handleUnexpectedError,
};