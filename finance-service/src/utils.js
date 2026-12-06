const STUDENT_ID_REGEX = /^SV\d{6}$/;
const SEMESTER_REGEX = /^\d{4}-[1-3]$/;
const POSITIVE_INT_REGEX = /^[1-9]\d*$/;
const ISO_8601_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;
const DB_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})\.(\d{3})$/;

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;
const MAX_AMOUNT = 10 ** 12;

// Chỉ các lỗi kết nối/quyền truy cập được phân loại là Database không khả dụng.
const DB_UNAVAILABLE_CODES = new Set([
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
  'ER_ACCESS_DENIED_ERROR',
  'ER_ACCESS_DENIED_NO_PASSWORD_ERROR',
  'ER_DBACCESS_DENIED_ERROR',
  'ER_TABLEACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_ACCOUNT_HAS_BEEN_LOCKED',
]);

function isValidStudentId(studentId) {
  return typeof studentId === 'string' && STUDENT_ID_REGEX.test(studentId);
}

function isValidSemester(semester) {
  return typeof semester === 'string' && SEMESTER_REGEX.test(semester);
}

function parsePagination(query) {
  let page = DEFAULT_PAGE;
  let pageSize = DEFAULT_PAGE_SIZE;

  if (query.page !== undefined) {
    if (
      Array.isArray(query.page) ||
      typeof query.page !== 'string' ||
      !POSITIVE_INT_REGEX.test(query.page)
    ) {
      return { valid: false, message: 'page phải là một số nguyên dương duy nhất.' };
    }
    page = Number(query.page);
    if (!Number.isSafeInteger(page)) {
      return { valid: false, message: 'page vượt quá giới hạn số nguyên an toàn.' };
    }
  }

  if (query.page_size !== undefined) {
    if (
      Array.isArray(query.page_size) ||
      typeof query.page_size !== 'string' ||
      !POSITIVE_INT_REGEX.test(query.page_size)
    ) {
      return { valid: false, message: 'page_size phải là một số nguyên dương duy nhất.' };
    }
    pageSize = Number(query.page_size);
    if (!Number.isSafeInteger(pageSize) || pageSize > MAX_PAGE_SIZE) {
      return { valid: false, message: `page_size phải nằm trong khoảng 1 đến ${MAX_PAGE_SIZE}.` };
    }
  }

  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) {
    return { valid: false, message: 'offset vượt quá giới hạn số nguyên an toàn.' };
  }

  return { valid: true, page, pageSize, offset };
}

function validateAmount(value, fieldName) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`${fieldName} phải là số nguyên JSON an toàn.`);
  }
  if (value < 0 || value > MAX_AMOUNT) {
    throw new Error(`${fieldName} nằm ngoài phạm vi cho phép.`);
  }
  return value;
}

function validateTuitionAmounts(totalAmount, paidAmount) {
  if (
    typeof totalAmount !== 'number' ||
    !Number.isSafeInteger(totalAmount) ||
    totalAmount <= 0 ||
    totalAmount > MAX_AMOUNT
  ) {
    throw new Error('total_amount phải là số nguyên dương không vượt quá 10^12.');
  }
  if (
    typeof paidAmount !== 'number' ||
    !Number.isSafeInteger(paidAmount) ||
    paidAmount < 0 ||
    paidAmount > totalAmount
  ) {
    throw new Error('paid_amount phải là số nguyên từ 0 đến total_amount.');
  }
}

// mysql2 trả DECIMAL dưới dạng chuỗi; chỉ chuyển chuỗi số nguyên DB sang JSON number an toàn.
function serializeAmount(value, fieldName) {
  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    !/^(0|[1-9]\d*)$/.test(String(value))
  ) {
    throw new Error(`${fieldName} đọc từ database không hợp lệ.`);
  }
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) {
    throw new Error(`${fieldName} vượt quá giới hạn số nguyên an toàn.`);
  }
  return amount;
}

function assertCalendarDate(year, month, day) {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

function toIsoUtc(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error('updated_at từ database không hợp lệ.');
    }
    return value.toISOString();
  }

  if (typeof value !== 'string') {
    throw new Error('updated_at từ database không hợp lệ.');
  }

  // DATETIME(3) được mysql2 diễn giải UTC nhờ timezone: 'Z'.
  const match = DB_DATETIME_REGEX.exec(value);
  if (!match) {
    throw new Error('updated_at không đúng định dạng DATETIME(3).');
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, msText] = match;
  const parts = [yearText, monthText, dayText, hourText, minuteText, secondText].map(Number);
  const [year, month, day, hour, minute, second] = parts;
  if (
    !assertCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new Error('updated_at có ngày hoặc giờ không hợp lệ.');
  }
  return `${yearText}-${monthText}-${dayText}T${hourText}:${minuteText}:${secondText}.${msText}Z`;
}

function parseUpdatedSince(value) {
  if (typeof value !== 'string') {
    throw new Error('updated_since phải là một thời điểm ISO 8601 có múi giờ.');
  }
  const match = ISO_8601_WITH_TZ_REGEX.exec(value);
  if (!match) {
    throw new Error('updated_since phải có múi giờ Z hoặc ±HH:MM.');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    !assertCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new Error('updated_since chứa ngày hoặc giờ không hợp lệ.');
  }

  if (match[8] !== 'Z') {
    const offsetHour = Number(match[10]);
    const offsetMinute = Number(match[11]);
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new Error('Múi giờ trong updated_since không hợp lệ.');
    }
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new Error('Không thể chuyển updated_since sang UTC.');
  }
  return new Date(timestamp).toISOString().replace('T', ' ').replace('Z', '');
}

function serializeTuition(row) {
  const totalAmount = serializeAmount(row.total_amount, 'total_amount');
  const paidAmount = serializeAmount(row.paid_amount, 'paid_amount');
  const remainingAmount = serializeAmount(row.remaining_amount, 'remaining_amount');
  validateTuitionAmounts(totalAmount, paidAmount);

  return {
    student_id: row.student_id,
    semester_code: row.semester_code,
    total_amount: totalAmount,
    paid_amount: paidAmount,
    remaining_amount: remainingAmount,
    payment_status: row.payment_status,
    currency: 'VND',
    updated_at: toIsoUtc(row.updated_at),
  };
}

function sendSuccess(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

function sendError(res, status, code, message) {
  return res.status(status).json({
    success: false,
    error: { code, message },
  });
}

function handleUnexpectedError(res, err) {
  const isObject = typeof err === 'object' && err !== null;
  const code = isObject && typeof err.code === 'string' ? err.code : null;
  const name = isObject && typeof err.name === 'string' ? err.name : 'Error';
  const message = isObject && typeof err.message === 'string' ? err.message : String(err);

  console.error('[finance-api] Error:', { code, name, message });
  if (code && DB_UNAVAILABLE_CODES.has(code)) {
    return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Finance Database hiện không khả dụng.');
  }
  return sendError(res, 500, 'INTERNAL_ERROR', 'Đã xảy ra lỗi hệ thống nội bộ tại Finance API.');
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MAX_AMOUNT,
  DB_UNAVAILABLE_CODES,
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
};
