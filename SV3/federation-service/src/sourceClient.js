async function fetchJsonWithTimeout(url, timeoutMs) {
  const startedAt = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-store',
      },
    });
    const latencyMs = Math.round(performance.now() - startedAt);
    const rawText = await response.text();

    let payload = null;
    try {
      payload = rawText ? JSON.parse(rawText) : null;
    } catch (_) {
      return {
        status: 'DOWN',
        data: null,
        httpStatus: response.status,
        errorCode: 'INVALID_JSON',
        errorMessage: 'Phản hồi từ nguồn không đúng định dạng JSON.',
        latencyMs,
      };
    }

    if (response.ok && payload && payload.success === true && payload.data !== undefined) {
      return {
        status: 'UP',
        data: payload.data,
        httpStatus: response.status,
        errorCode: null,
        errorMessage: null,
        latencyMs,
      };
    }

    const apiErrorCode = payload?.error?.code || null;
    const apiErrorMessage = payload?.error?.message || null;

    if (
      response.status === 404 &&
      (apiErrorCode === 'STUDENT_NOT_FOUND' || apiErrorCode === 'TUITION_NOT_FOUND')
    ) {
      return {
        status: 'NOT_FOUND',
        data: null,
        httpStatus: 404,
        errorCode: apiErrorCode,
        errorMessage: apiErrorMessage,
        latencyMs,
      };
    }

    return {
      status: 'DOWN',
      data: null,
      httpStatus: response.status,
      errorCode: apiErrorCode || 'SOURCE_HTTP_ERROR',
      errorMessage: apiErrorMessage || `Nguồn trả về HTTP ${response.status}.`,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - startedAt);
    if (err && err.name === 'AbortError') {
      return {
        status: 'TIMEOUT',
        data: null,
        httpStatus: null,
        errorCode: 'SOURCE_TIMEOUT',
        errorMessage: `Quá thời gian chờ ${timeoutMs}ms.`,
        latencyMs,
      };
    }

    return {
      status: 'DOWN',
      data: null,
      httpStatus: null,
      errorCode: err?.cause?.code || err?.code || 'SOURCE_UNREACHABLE',
      errorMessage: err?.message || 'Không thể kết nối tới dịch vụ nguồn.',
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

function fetchStudentFromAcademic(config, studentId) {
  const url = `${config.academicApiUrl}/api/academic/students/${encodeURIComponent(studentId)}`;
  return fetchJsonWithTimeout(url, config.sourceTimeoutMs);
}

function fetchTuitionFromFinance(config, studentId, semester) {
  const query = new URLSearchParams({ semester });
  const url = `${config.financeApiUrl}/api/finance/students/${encodeURIComponent(studentId)}/tuition?${query}`;
  return fetchJsonWithTimeout(url, config.sourceTimeoutMs);
}

function checkSourceHealth(baseUrl, timeoutMs) {
  return fetchJsonWithTimeout(`${baseUrl}/health`, Math.min(timeoutMs, 1500));
}

module.exports = {
  fetchStudentFromAcademic,
  fetchTuitionFromFinance,
  checkSourceHealth,
};
