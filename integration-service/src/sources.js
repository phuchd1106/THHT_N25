class IntegrationError extends Error {
  constructor(status, code, message, source) {
    super(message);
    Object.assign(this, { status, code, source });
  }
}

const studentIdPattern = /^SV[0-9]{6}$/;
const semesterPattern = /^[0-9]{4}-[1-3]$/;
const badResponse = (source) => new IntegrationError(502, 'INVALID_SOURCE_RESPONSE', 'Dữ liệu nguồn sai hợp đồng.', source);
const unavailable = (source) => new IntegrationError(503, 'SOURCE_UNAVAILABLE', 'Dịch vụ nguồn không khả dụng.', source);

function utc(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return null;
  const date = new Date(value);
  const normalized = value.includes('.') ? value : value.replace('Z', '.000Z');
  return Number.isFinite(+date) && date.toISOString() === normalized ? normalized : null;
}

function validateTuition(row, semester, studentId = row?.student_id) {
  if (!row || typeof studentId !== 'string' || !studentIdPattern.test(studentId)
      || row.student_id !== studentId || row.semester_code !== semester
      || !Number.isSafeInteger(row.total_amount) || row.total_amount < 1 || row.total_amount > 1e12
      || !Number.isSafeInteger(row.paid_amount) || row.paid_amount < 0 || row.paid_amount > row.total_amount
      || row.remaining_amount !== row.total_amount - row.paid_amount || row.currency !== 'VND'
      || row.payment_status !== (row.paid_amount === 0 ? 'UNPAID' : row.remaining_amount === 0 ? 'PAID' : 'PARTIAL')
      || !utc(row.updated_at)) throw badResponse('finance');
  const { student_id, semester_code, total_amount, paid_amount, remaining_amount, payment_status, currency } = row;
  return { student_id, semester_code, total_amount, paid_amount, remaining_amount, payment_status, currency, updated_at: utc(row.updated_at) };
}

function createSources({ academicUrl, financeUrl, timeoutMs, pageSize, fetcher = fetch }) {
  async function get(source, base, path, query) {
    const url = new URL(path, base);
    url.search = new URLSearchParams(query);
    let response;
    const signal = AbortSignal.timeout(timeoutMs);
    const transportError = () => signal.aborted
      ? new IntegrationError(504, 'SOURCE_TIMEOUT', 'Dịch vụ nguồn phản hồi quá thời gian chờ.', source)
      : unavailable(source);
    try {
      response = await fetcher(url, { signal, redirect: 'error' });
    } catch {
      throw transportError();
    }
    if (response.status === 503) throw unavailable(source);
    let body;
    try {
      body = await response.json();
    } catch (error) {
      if (signal.aborted || !(error instanceof SyntaxError)) throw transportError();
      throw badResponse(source);
    }
    if (!response.ok) {
      const missing = source === 'academic' ? 'STUDENT_NOT_FOUND' : 'TUITION_NOT_FOUND';
      if (response.status === 404 && body?.success === false && body.error?.code === missing) {
        throw new IntegrationError(404, missing, source === 'academic' ? 'Không tìm thấy sinh viên.' : 'Không có học phí cho học kỳ này.', source);
      }
      throw badResponse(source);
    }
    if (body?.success !== true || !body.data) throw badResponse(source);
    return body.data;
  }

  return {
    async student(id) {
      const row = await get('academic', academicUrl, `/api/academic/students/${id}`);
      if (row.student_id !== id || !row.full_name || typeof row.full_name !== 'string'
          || typeof row.class_name !== 'string' || typeof row.academic_status !== 'string') throw badResponse('academic');
      const { student_id, full_name, class_name, academic_status, faculty_name } = row;
      return { student_id, full_name, class_name, academic_status, faculty_name };
    },
    async tuitionPages(semester, since, progress) {
      const rows = [];
      let totalItems;
      let totalPages;
      let previousId = '';
      for (let page = 1; page === 1 || page <= totalPages; page++) {
        const query = { semester, page, page_size: pageSize };
        if (since) query.updated_since = since;
        const result = await get('finance', financeUrl, '/api/finance/tuitions', query);
        const p = result.pagination;
        if (!Array.isArray(result.items) || p?.page !== page || p.page_size !== pageSize
            || !Number.isSafeInteger(p.total_items) || p.total_items < 0 || p.total_items > 100000
            || p.total_pages !== Math.ceil(p.total_items / pageSize)) throw badResponse('finance');
        totalItems ??= p.total_items;
        totalPages ??= p.total_pages;
        if (p.total_items !== totalItems || p.total_pages !== totalPages
            || result.items.length !== Math.min(pageSize, totalItems - rows.length)) throw badResponse('finance');
        for (const item of result.items) {
          const row = validateTuition(item, semester);
          if (row.student_id <= previousId || (since && row.updated_at <= since)) throw badResponse('finance');
          previousId = row.student_id;
          rows.push(row);
        }
        progress.pages++;
        progress.received = rows.length;
      }
      return rows;
    }
  };
}

module.exports = { createSources, IntegrationError, studentIdPattern, semesterPattern, utc };
