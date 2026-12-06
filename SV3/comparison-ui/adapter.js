(function () {
  const REPLICA_STORAGE_KEY = 'thht_sv3_mock_replica_v1';
  const BASELINE_SYNCED_AT = '2026-11-30T01:00:00.000Z';

  const FACULTY_MAP = {
    1: { faculty_code: 'HTTT', faculty_name: 'Khoa Hệ thống thông tin' },
    2: { faculty_code: 'CNTT', faculty_name: 'Khoa Công nghệ thông tin' },
    3: { faculty_code: 'KHMT', faculty_name: 'Khoa Khoa học máy tính' },
  };

  const BASELINE_STUDENTS = [
    ['SV230001', 'Nguyễn Văn An', 1, 'HTTT-K68A', 'STUDYING'],
    ['SV230002', 'Trần Thị Bình', 1, 'HTTT-K68A', 'STUDYING'],
    ['SV230003', 'Lê Minh Cường', 1, 'HTTT-K68A', 'STUDYING'],
    ['SV230004', 'Phạm Thu Dung', 1, 'HTTT-K68B', 'STUDYING'],
    ['SV230005', 'Hoàng Quốc Đạt', 1, 'HTTT-K68B', 'STUDYING'],
    ['SV230006', 'Vũ Hải Yến', 1, 'HTTT-K68B', 'STUDYING'],
    ['SV230007', 'Đặng Tuấn Kiệt', 1, 'HTTT-K68A', 'STUDYING'],
    ['SV230008', 'Bùi Ngọc Lan', 2, 'CNTT-K68A', 'STUDYING'],
    ['SV230009', 'Đỗ Quang Minh', 2, 'CNTT-K68A', 'STUDYING'],
    ['SV230010', 'Ngô Thanh Nga', 2, 'CNTT-K68A', 'STUDYING'],
    ['SV230011', 'Lý Gia Phúc', 2, 'CNTT-K68B', 'STUDYING'],
    ['SV230012', 'Trương Mỹ Quyên', 2, 'CNTT-K68B', 'STUDYING'],
    ['SV230013', 'Phan Anh Quân', 2, 'CNTT-K68B', 'STUDYING'],
    ['SV230014', 'Võ Bảo Trâm', 2, 'CNTT-K68A', 'STUDYING'],
    ['SV230015', 'Dương Thành Trung', 3, 'KHMT-K68A', 'STUDYING'],
    ['SV230016', 'Nguyễn Khánh Vy', 3, 'KHMT-K68A', 'STUDYING'],
    ['SV230017', 'Tạ Hữu Hoàng', 3, 'KHMT-K68B', 'STUDYING'],
    ['SV230018', 'Lâm Thảo Nhi', 3, 'KHMT-K68B', 'STUDYING'],
    ['SV230019', 'Chu Đức Thịnh', 3, 'KHMT-K68B', 'SUSPENDED'],
    ['SV230020', 'Đinh Hải Đăng', 3, 'KHMT-K67A', 'GRADUATED'],
  ].map(([student_id, full_name, faculty_id, class_name, academic_status]) => ({
    student_id,
    full_name,
    faculty_id,
    faculty_code: FACULTY_MAP[faculty_id].faculty_code,
    faculty_name: FACULTY_MAP[faculty_id].faculty_name,
    class_name,
    academic_status,
    updated_at: BASELINE_SYNCED_AT,
  }));

  const BASELINE_TUITIONS = [
    ['SV230001', '2026-1', 14000000, 14000000, BASELINE_SYNCED_AT],
    ['SV230002', '2026-1', 15000000, 7500000, BASELINE_SYNCED_AT],
    ['SV230003', '2026-1', 15000000, 0, BASELINE_SYNCED_AT],
    ['SV230004', '2026-1', 14500000, 14500000, BASELINE_SYNCED_AT],
    ['SV230005', '2026-1', 14500000, 5000000, BASELINE_SYNCED_AT],
    ['SV230006', '2026-1', 13500000, 0, BASELINE_SYNCED_AT],
    ['SV230007', '2026-1', 13500000, 13500000, BASELINE_SYNCED_AT],
    ['SV230008', '2026-1', 16000000, 8000000, BASELINE_SYNCED_AT],
    ['SV230009', '2026-1', 16000000, 0, BASELINE_SYNCED_AT],
    ['SV230010', '2026-1', 15500000, 15500000, BASELINE_SYNCED_AT],
    ['SV230011', '2026-1', 15500000, 10000000, BASELINE_SYNCED_AT],
    ['SV230012', '2026-1', 14000000, 0, BASELINE_SYNCED_AT],
    ['SV230013', '2026-1', 14000000, 14000000, BASELINE_SYNCED_AT],
    ['SV230014', '2026-1', 15000000, 6000000, BASELINE_SYNCED_AT],
    ['SV230015', '2026-1', 16500000, 0, BASELINE_SYNCED_AT],
    ['SV230016', '2026-1', 16500000, 16500000, BASELINE_SYNCED_AT],
    ['SV230017', '2026-1', 14500000, 4500000, BASELINE_SYNCED_AT],
    ['SV230018', '2026-1', 14500000, 14500000, BASELINE_SYNCED_AT],
    ['SV230019', '2026-1', 12000000, 3000000, BASELINE_SYNCED_AT],
    ['SV230001', '2025-2', 13000000, 13000000, '2026-06-15T01:00:00.000Z'],
  ].map(([student_id, semester_code, total_amount, paid_amount, updated_at]) => ({
    student_id,
    semester_code,
    total_amount,
    paid_amount,
    remaining_amount: total_amount - paid_amount,
    payment_status:
      paid_amount === 0 ? 'UNPAID' : paid_amount < total_amount ? 'PARTIAL' : 'PAID',
    currency: 'VND',
    updated_at,
    source_updated_at: updated_at,
    replicated_at: BASELINE_SYNCED_AT,
  }));

  function createBaselineSnapshot() {
    return {
      last_synced_at: BASELINE_SYNCED_AT,
      students: BASELINE_STUDENTS,
      tuitions: BASELINE_TUITIONS,
    };
  }

  function loadSnapshot() {
    try {
      const raw = localStorage.getItem(REPLICA_STORAGE_KEY);
      if (!raw) return createBaselineSnapshot();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.students) || !Array.isArray(parsed.tuitions)) {
        return createBaselineSnapshot();
      }
      return parsed;
    } catch (_) {
      return createBaselineSnapshot();
    }
  }

  function saveSnapshot(snapshot) {
    try {
      localStorage.setItem(REPLICA_STORAGE_KEY, JSON.stringify(snapshot));
    } catch (_) {
    }
  }

  const MockReplicationStore = {
    getSnapshotMeta() {
      const snap = loadSnapshot();
      return {
        last_synced_at: snap.last_synced_at,
        student_count: snap.students.length,
        tuition_count: snap.tuitions.length,
      };
    },

    resetSnapshot() {
      const fresh = createBaselineSnapshot();
      saveSnapshot(fresh);
      return fresh;
    },

    query(studentId, semester) {
      const started = performance.now();
      const snap = loadSnapshot();
      const queriedAt = new Date().toISOString();

      if (!/^SV\d{6}$/.test(studentId)) {
        return {
          httpStatus: 400,
          data: {
            strategy: 'REPLICATION',
            student_id: studentId,
            semester_code: semester,
            student: null,
            tuition: null,
            fee_source: 'reporting_db (Bản sao mô phỏng)',
            queried_at: queriedAt,
            last_synced_at: snap.last_synced_at,
            response_time_ms: Math.max(1, Math.round(performance.now() - started)),
            source_status: { academic: 'SKIPPED', finance: 'SKIPPED' },
            is_partial: false,
            warnings: [],
            errors: ['Mã sinh viên không hợp lệ (SV + 6 chữ số).'],
          },
        };
      }

      const student = snap.students.find((item) => item.student_id === studentId) || null;
      if (!student) {
        return {
          httpStatus: 404,
          data: {
            strategy: 'REPLICATION',
            student_id: studentId,
            semester_code: semester,
            student: null,
            tuition: null,
            fee_source: 'reporting_db (Bản sao mô phỏng)',
            queried_at: queriedAt,
            last_synced_at: snap.last_synced_at,
            response_time_ms: Math.max(1, Math.round(performance.now() - started)),
            source_status: { academic: 'NOT_FOUND', finance: 'NOT_FOUND' },
            is_partial: false,
            warnings: [],
            errors: [`Không tìm thấy sinh viên ${studentId} trong bản sao reporting_db.`],
          },
        };
      }

      const tuition =
        snap.tuitions.find(
          (item) => item.student_id === studentId && item.semester_code === semester
        ) || null;

      return {
        httpStatus: 200,
        data: {
          strategy: 'REPLICATION',
          student_id: studentId,
          semester_code: semester,
          student,
          tuition,
          fee_source: 'reporting_db (Bản sao mô phỏng)',
          queried_at: queriedAt,
          last_synced_at: snap.last_synced_at,
          response_time_ms: Math.max(1, Math.round(performance.now() - started)),
          source_status: {
            academic: 'UP',
            finance: tuition ? 'UP' : 'NOT_FOUND',
          },
          is_partial: false,
          warnings: tuition
            ? []
            : [`Không có bản ghi học phí của ${studentId} kỳ ${semester} trong bản sao.`],
          errors: [],
        },
      };
    },

    async syncFromSources(academicApiUrl, financeApiUrl, semester) {
      const snap = loadSnapshot();
      const baseFinance = String(financeApiUrl || '').replace(/\/+$/, '');
      const baseAcademic = String(academicApiUrl || '').replace(/\/+$/, '');

      const tuitionRes = await fetch(
        `${baseFinance}/api/finance/tuitions?semester=${encodeURIComponent(semester)}&page=1&page_size=100`,
        { cache: 'no-store' }
      );
      if (!tuitionRes.ok) {
        throw new Error(`Finance API trả về HTTP ${tuitionRes.status} khi đồng bộ.`);
      }
      const tuitionJson = await tuitionRes.json();
      if (!tuitionJson.success || !Array.isArray(tuitionJson.data?.items)) {
        throw new Error('Phản hồi từ Finance API không đúng định dạng.');
      }

      let updatedStudents = snap.students;
      try {
        const academicRes = await fetch(
          `${baseAcademic}/api/academic/students?page=1&page_size=100`,
          { cache: 'no-store' }
        );
        if (academicRes.ok) {
          const academicJson = await academicRes.json();
          if (academicJson.success && Array.isArray(academicJson.data?.items)) {
            updatedStudents = academicJson.data.items;
          }
        }
      } catch (_) {
      }

      const syncedAt = new Date().toISOString();
      const incomingMap = new Map();
      for (const t of snap.tuitions) {
        incomingMap.set(`${t.student_id}::${t.semester_code}`, t);
      }
      for (const item of tuitionJson.data.items) {
        incomingMap.set(`${item.student_id}::${item.semester_code}`, {
          ...item,
          source_updated_at: item.updated_at,
          replicated_at: syncedAt,
          update_to_replication_ms: Date.parse(syncedAt) - Date.parse(item.updated_at),
        });
      }

      const nextSnap = {
        last_synced_at: syncedAt,
        students: updatedStudents,
        tuitions: Array.from(incomingMap.values()),
      };
      saveSnapshot(nextSnap);
      return {
        last_synced_at: syncedAt,
        synced_tuitions: tuitionJson.data.items.length,
      };
    },
  };

  function normalizeTuitionObject(rawTuition, rootPayload) {
    if (
      !rawTuition &&
      rootPayload &&
      rootPayload.total_amount === undefined &&
      rootPayload.amount === undefined
    ) {
      return null;
    }
    const src = rawTuition || rootPayload;
    if (!src) return null;

    const total = src.total_amount ?? src.amount ?? null;
    const paid = src.paid_amount ?? null;
    const remaining =
      src.remaining_amount ??
      (typeof total === 'number' && typeof paid === 'number' ? total - paid : null);

    if (total === null && paid === null && remaining === null) {
      return null;
    }

    return {
      student_id: src.student_id || rootPayload?.student_id || null,
      semester_code: src.semester_code || rootPayload?.semester_code || '2026-1',
      total_amount: total,
      paid_amount: paid,
      remaining_amount: remaining,
      payment_status: src.payment_status || null,
      currency: src.currency || 'VND',
      updated_at: src.updated_at || src.source_updated_at || null,
      source_updated_at: src.source_updated_at || src.updated_at || null,
      replicated_at: src.replicated_at || null,
      update_to_replication_ms:
        typeof src.update_to_replication_ms === 'number' ? src.update_to_replication_ms : null,
    };
  }

  function normalizeSourceStatus(rawPayload, payload, httpStatus, student, tuition) {
    if (payload.source_status) return payload.source_status;

    const err = rawPayload?.error;
    if (err) {
      if (err.code === 'STUDENT_NOT_FOUND') {
        return { academic: 'NOT_FOUND', finance: 'SKIPPED' };
      }
      if (err.code === 'FULL_SYNC_REQUIRED') {
        return { academic: 'UP', finance: 'DOWN' };
      }
      if (err.source === 'academic') {
        return {
          academic: err.code === 'SOURCE_TIMEOUT' ? 'TIMEOUT' : 'DOWN',
          finance: 'SKIPPED',
        };
      }
      if (err.source === 'reporting') {
        return { academic: student ? 'UP' : 'UNKNOWN', finance: 'DOWN' };
      }
      return { academic: 'DOWN', finance: 'DOWN' };
    }

    const financeState =
      tuition
        ? 'UP'
        : payload.tuition_status === 'no_tuition' || student
        ? 'NOT_FOUND'
        : 'DOWN';

    return {
      academic: student ? 'UP' : httpStatus === 404 ? 'NOT_FOUND' : 'DOWN',
      finance: financeState,
    };
  }

  function normalizeReplicationResponse(
    rawPayload,
    httpStatus,
    responseTimeMs,
    queriedAtFallback,
    requestedStudentId,
    requestedSemester
  ) {
    const isErrorEnvelope = rawPayload && rawPayload.success === false && rawPayload.error;
    const payload =
      rawPayload && typeof rawPayload === 'object' && rawPayload.data && !rawPayload.strategy
        ? rawPayload.data
        : isErrorEnvelope
        ? {}
        : rawPayload || {};

    const student =
      payload.student ||
      (payload.student_id || payload.full_name
        ? {
            student_id: payload.student_id || null,
            full_name: payload.full_name || null,
            class_name: payload.class_name || null,
            faculty_name: payload.faculty_name || null,
            faculty_code: payload.faculty_code || null,
            academic_status: payload.academic_status || null,
          }
        : null);

    const tuition = normalizeTuitionObject(payload.tuition, payload);
    const errors = Array.isArray(payload.errors) ? [...payload.errors] : [];
    const warnings = Array.isArray(payload.warnings) ? [...payload.warnings] : [];

    if (isErrorEnvelope) {
      const err = rawPayload.error;
      if (err.code === 'FULL_SYNC_REQUIRED') {
        errors.push(
          `${err.message} Nhấn nút "Full Sync SV2" ở thanh trên để nạp bản sao kỳ ${requestedSemester}.`
        );
      } else {
        errors.push(err.message || `Replication API lỗi (${err.code}).`);
      }
    } else if (!errors.length && httpStatus >= 400) {
      errors.push(`Replication API trả về HTTP ${httpStatus}.`);
    }

    if (!warnings.length && payload.tuition_status === 'no_tuition' && !tuition) {
      warnings.push(
        `Sinh viên ${student?.student_id || requestedStudentId} chưa có bản ghi học phí kỳ ${
          payload.semester_code || requestedSemester
        } trong reporting_db (tuition_status: no_tuition).`
      );
    }

    const feeSource =
      payload.fee_source ||
      (payload.tuition_source === 'reporting_db'
        ? 'reporting_db (Bản sao SV2)'
        : payload.tuition_source) ||
      'reporting_db (Bản sao SV2)';

    return {
      strategy: payload.strategy || 'REPLICATION',
      student_id: payload.student_id || student?.student_id || requestedStudentId || null,
      semester_code: payload.semester_code || tuition?.semester_code || requestedSemester || null,
      student,
      tuition,
      fee_source: feeSource,
      queried_at: payload.queried_at || queriedAtFallback,
      last_synced_at: payload.last_synced_at ?? payload.last_sync_at ?? payload.synced_at ?? null,
      response_time_ms: payload.response_time_ms ?? responseTimeMs,
      source_status: normalizeSourceStatus(rawPayload, payload, httpStatus, student, tuition),
      is_partial: Boolean(payload.is_partial),
      warnings,
      errors,
    };
  }

  window.MockReplicationStore = MockReplicationStore;
  window.normalizeReplicationResponse = normalizeReplicationResponse;
})();
