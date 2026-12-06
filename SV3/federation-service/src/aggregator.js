const { fetchStudentFromAcademic, fetchTuitionFromFinance } = require('./sourceClient');

const STUDENT_ID_REGEX = /^SV\d{6}$/;
const SEMESTER_REGEX = /^\d{4}-[1-3]$/;
const FEE_SOURCE_LABEL = 'Finance API (Truy vấn trực tiếp)';

function isValidStudentId(studentId) {
  return typeof studentId === 'string' && STUDENT_ID_REGEX.test(studentId);
}

function isValidSemester(semester) {
  return typeof semester === 'string' && SEMESTER_REGEX.test(semester);
}

function isValidAcademicStudent(data, expectedStudentId) {
  return Boolean(
    data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      data.student_id === expectedStudentId &&
      typeof data.full_name === 'string' &&
      data.full_name.length > 0 &&
      typeof data.class_name === 'string' &&
      data.class_name.length > 0
  );
}

function isValidFinanceTuition(data, expectedStudentId, expectedSemester) {
  return Boolean(
    data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      data.student_id === expectedStudentId &&
      data.semester_code === expectedSemester &&
      Number.isSafeInteger(data.total_amount) &&
      data.total_amount > 0 &&
      Number.isSafeInteger(data.paid_amount) &&
      data.paid_amount >= 0 &&
      data.paid_amount <= data.total_amount
  );
}

function mapTuition(financeData) {
  if (!financeData) return null;
  return {
    student_id: financeData.student_id,
    semester_code: financeData.semester_code,
    total_amount: financeData.total_amount,
    paid_amount: financeData.paid_amount,
    remaining_amount: financeData.remaining_amount,
    payment_status: financeData.payment_status,
    currency: financeData.currency || 'VND',
    updated_at: financeData.updated_at,
    source_updated_at: financeData.updated_at,
  };
}

function createBasePayload({
  studentId,
  semester,
  queriedAt,
  responseTimeMs,
  student,
  tuition,
  sourceStatus,
  sourceLatencyMs,
  isPartial,
  warnings,
  errors,
}) {
  return {
    strategy: 'FEDERATION',
    student_id: studentId,
    semester_code: semester,
    student,
    tuition,
    fee_source: FEE_SOURCE_LABEL,
    queried_at: queriedAt,
    last_synced_at: null,
    response_time_ms: responseTimeMs,
    source_status: sourceStatus,
    source_latency_ms: sourceLatencyMs,
    is_partial: isPartial,
    warnings,
    errors,
  };
}

function formatAcademicFailure(status, timeoutMs) {
  if (status === 'TIMEOUT') {
    return `Không thể lấy hồ sơ sinh viên do Academic API quá thời gian chờ (${timeoutMs}ms).`;
  }
  return 'Không thể lấy hồ sơ sinh viên do Academic API không khả dụng.';
}

function formatFinanceFailure(status, timeoutMs) {
  if (status === 'TIMEOUT') {
    return `Không thể lấy thông tin học phí do Finance API không khả dụng (quá thời gian chờ ${timeoutMs}ms).`;
  }
  return 'Không thể lấy thông tin học phí do Finance API không khả dụng.';
}

async function queryFederatedStudent(config, studentId, semester) {
  const queriedAt = new Date().toISOString();

  if (!isValidStudentId(studentId)) {
    return {
      httpStatus: 400,
      body: createBasePayload({
        studentId: String(studentId || ''),
        semester: typeof semester === 'string' ? semester : config.defaultSemester,
        queriedAt,
        responseTimeMs: 0,
        student: null,
        tuition: null,
        sourceStatus: { academic: 'SKIPPED', finance: 'SKIPPED' },
        sourceLatencyMs: { academic: null, finance: null },
        isPartial: false,
        warnings: [],
        errors: ['Mã sinh viên không hợp lệ. Định dạng bắt buộc: SV kèm 6 chữ số (ví dụ: SV230002).'],
      }),
    };
  }

  if (!isValidSemester(semester)) {
    return {
      httpStatus: 400,
      body: createBasePayload({
        studentId,
        semester: String(semester || ''),
        queriedAt,
        responseTimeMs: 0,
        student: null,
        tuition: null,
        sourceStatus: { academic: 'SKIPPED', finance: 'SKIPPED' },
        sourceLatencyMs: { academic: null, finance: null },
        isPartial: false,
        warnings: [],
        errors: ['Tham số semester phải đúng định dạng YYYY-[1-3] (ví dụ: 2026-1).'],
      }),
    };
  }

  const startedAt = performance.now();
  const [academicResult, financeResult] = await Promise.all([
    fetchStudentFromAcademic(config, studentId),
    fetchTuitionFromFinance(config, studentId, semester),
  ]);

  const responseTimeMs = Math.round(performance.now() - startedAt);
  const sourceStatus = {
    academic: academicResult.status,
    finance: financeResult.status,
  };
  const sourceLatencyMs = {
    academic: academicResult.latencyMs,
    finance: financeResult.latencyMs,
  };

  if (academicResult.status === 'DOWN' || academicResult.status === 'TIMEOUT') {
    const errors = [formatAcademicFailure(academicResult.status, config.sourceTimeoutMs)];
    if (financeResult.status === 'DOWN' || financeResult.status === 'TIMEOUT') {
      errors.push(formatFinanceFailure(financeResult.status, config.sourceTimeoutMs));
    }

    return {
      httpStatus: academicResult.status === 'TIMEOUT' ? 504 : 503,
      body: createBasePayload({
        studentId,
        semester,
        queriedAt,
        responseTimeMs,
        student: null,
        tuition: null,
        sourceStatus,
        sourceLatencyMs,
        isPartial: false,
        warnings: [],
        errors,
      }),
    };
  }

  if (academicResult.status === 'NOT_FOUND') {
    const warnings = [];
    if (financeResult.status === 'DOWN' || financeResult.status === 'TIMEOUT') {
      warnings.push(formatFinanceFailure(financeResult.status, config.sourceTimeoutMs));
    }

    return {
      httpStatus: 404,
      body: createBasePayload({
        studentId,
        semester,
        queriedAt,
        responseTimeMs,
        student: null,
        tuition: null,
        sourceStatus,
        sourceLatencyMs,
        isPartial: false,
        warnings,
        errors: [`Không tìm thấy sinh viên có mã ${studentId} trong Academic API.`],
      }),
    };
  }

  if (!isValidAcademicStudent(academicResult.data, studentId)) {
    return {
      httpStatus: 502,
      body: createBasePayload({
        studentId,
        semester,
        queriedAt,
        responseTimeMs,
        student: null,
        tuition: null,
        sourceStatus: { ...sourceStatus, academic: 'DOWN' },
        sourceLatencyMs,
        isPartial: false,
        warnings: [],
        errors: ['Dữ liệu hồ sơ từ Academic API không hợp lệ hoặc không khớp mã sinh viên yêu cầu.'],
      }),
    };
  }

  const student = academicResult.data;

  if (financeResult.status === 'UP') {
    if (!isValidFinanceTuition(financeResult.data, studentId, semester)) {
      return {
        httpStatus: 200,
        body: createBasePayload({
          studentId,
          semester,
          queriedAt,
          responseTimeMs,
          student,
          tuition: null,
          sourceStatus: { ...sourceStatus, finance: 'DOWN' },
          sourceLatencyMs,
          isPartial: true,
          warnings: [
            'Chỉ hiển thị thông tin sinh viên từ Academic API; bỏ qua dữ liệu học phí không khớp từ Finance API.',
          ],
          errors: [
            `Dữ liệu học phí trả về từ Finance API không khớp mã sinh viên ${studentId} hoặc học kỳ ${semester}.`,
          ],
        }),
      };
    }

    return {
      httpStatus: 200,
      body: createBasePayload({
        studentId,
        semester,
        queriedAt,
        responseTimeMs,
        student,
        tuition: mapTuition(financeResult.data),
        sourceStatus,
        sourceLatencyMs,
        isPartial: false,
        warnings: [],
        errors: [],
      }),
    };
  }

  if (financeResult.status === 'NOT_FOUND') {
    return {
      httpStatus: 200,
      body: createBasePayload({
        studentId,
        semester,
        queriedAt,
        responseTimeMs,
        student,
        tuition: null,
        sourceStatus,
        sourceLatencyMs,
        isPartial: false,
        warnings: [
          `Không tìm thấy khoản học phí của sinh viên ${studentId} cho học kỳ ${semester} ở Finance API.`,
        ],
        errors: [],
      }),
    };
  }

  return {
    httpStatus: 200,
    body: createBasePayload({
      studentId,
      semester,
      queriedAt,
      responseTimeMs,
      student,
      tuition: null,
      sourceStatus,
      sourceLatencyMs,
      isPartial: true,
      warnings: [
        'Chỉ hiển thị thông tin sinh viên từ Academic API; dữ liệu học phí không có sẵn do Finance API gián đoạn.',
      ],
      errors: [formatFinanceFailure(financeResult.status, config.sourceTimeoutMs)],
    }),
  };
}

module.exports = {
  isValidStudentId,
  isValidSemester,
  isValidAcademicStudent,
  isValidFinanceTuition,
  queryFederatedStudent,
  createBasePayload,
};
