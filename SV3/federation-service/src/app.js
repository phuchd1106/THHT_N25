const express = require('express');
const cors = require('cors');
const { getConfig } = require('./config');
const { checkSourceHealth } = require('./sourceClient');
const {
  isValidStudentId,
  isValidSemester,
  queryFederatedStudent,
  createBasePayload,
} = require('./aggregator');

function createApp(overrides = {}) {
  const config = getConfig(overrides);
  const app = express();

  app.use(cors());
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/health', async (req, res) => {
    const [academicHealth, financeHealth] = await Promise.all([
      checkSourceHealth(config.academicApiUrl, config.sourceTimeoutMs),
      checkSourceHealth(config.financeApiUrl, config.sourceTimeoutMs),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        service: 'federation-service',
        status: 'UP',
        strategy: 'FEDERATION',
        cache_enabled: false,
        replica_storage: false,
        source_timeout_ms: config.sourceTimeoutMs,
        sources: {
          academic: academicHealth.status,
          finance: financeHealth.status,
        },
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.get('/api/federation/students/:studentId', async (req, res) => {
    const queriedAt = new Date().toISOString();
    const { studentId } = req.params;

    const unknownKeys = Object.keys(req.query).filter((key) => key !== 'semester');
    if (unknownKeys.length > 0) {
      return res.status(400).json(
        createBasePayload({
          studentId,
          semester: config.defaultSemester,
          queriedAt,
          responseTimeMs: 0,
          student: null,
          tuition: null,
          sourceStatus: { academic: 'SKIPPED', finance: 'SKIPPED' },
          sourceLatencyMs: { academic: null, finance: null },
          isPartial: false,
          warnings: [],
          errors: [`Tham số truy vấn không được hỗ trợ: ${unknownKeys.join(', ')}.`],
        })
      );
    }

    const semester = req.query.semester === undefined ? config.defaultSemester : req.query.semester;
    if (!isValidStudentId(studentId)) {
      return res.status(400).json(
        createBasePayload({
          studentId,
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
        })
      );
    }

    if (!isValidSemester(semester)) {
      return res.status(400).json(
        createBasePayload({
          studentId,
          semester: String(semester),
          queriedAt,
          responseTimeMs: 0,
          student: null,
          tuition: null,
          sourceStatus: { academic: 'SKIPPED', finance: 'SKIPPED' },
          sourceLatencyMs: { academic: null, finance: null },
          isPartial: false,
          warnings: [],
          errors: ['Tham số semester phải đúng định dạng YYYY-[1-3] (ví dụ: 2026-1).'],
        })
      );
    }

    try {
      const result = await queryFederatedStudent(config, studentId, semester);
      return res.status(result.httpStatus).json(result.body);
    } catch (err) {
      return res.status(500).json(
        createBasePayload({
          studentId,
          semester,
          queriedAt,
          responseTimeMs: 0,
          student: null,
          tuition: null,
          sourceStatus: { academic: 'DOWN', finance: 'DOWN' },
          sourceLatencyMs: { academic: null, finance: null },
          isPartial: false,
          warnings: [],
          errors: ['Đã xảy ra lỗi nội bộ tại Federation Service.'],
        })
      );
    }
  });

  app.use((req, res) => {
    return res.status(404).json({
      strategy: 'FEDERATION',
      errors: [`Không tìm thấy endpoint ${req.method} ${req.originalUrl}.`],
    });
  });

  return app;
}

module.exports = {
  createApp,
};
