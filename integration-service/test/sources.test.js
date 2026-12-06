const assert = require('node:assert/strict');
const test = require('node:test');
const { createSources } = require('../src/sources');

const stamp = '2026-11-30T01:00:00.000Z';
const fee = (student_id) => ({
  student_id, semester_code: '2026-1', total_amount: 15000000, paid_amount: 7500000,
  remaining_amount: 7500000, payment_status: 'PARTIAL', currency: 'VND', updated_at: stamp
});
const paginated = (page, total_items, items) => Response.json({
  success: true, data: { items, pagination: { page, page_size: 1, total_items, total_pages: total_items } }
});
const makeSources = (fetcher) => createSources({
  academicUrl: 'http://localhost:3001', financeUrl: 'http://localhost:3002',
  timeoutMs: 3000, pageSize: 1, fetcher
});

test('reads every page when source versions share a timestamp', async () => {
  const requests = [];
  const since = '2026-11-30T00:59:00.000Z';
  const sources = makeSources((url) => {
    assert.equal(url.pathname, '/api/finance/tuitions');
    assert.equal(url.searchParams.get('semester'), '2026-1');
    assert.equal(url.searchParams.get('updated_since'), since);
    const page = Number(url.searchParams.get('page'));
    requests.push(page);
    return paginated(page, 2, [fee(page === 1 ? 'SV230001' : 'SV230002')]);
  });
  const progress = { pages: 0, received: 0 };
  const rows = await sources.tuitionPages('2026-1', since, progress);
  assert.deepEqual(requests, [1, 2]);
  assert.deepEqual(progress, { pages: 2, received: 2 });
  assert.deepEqual(rows.map(row => row.student_id), ['SV230001', 'SV230002']);
});

test('rejects duplicate keys and changing pagination', async () => {
  for (const [secondTotal, secondId] of [[2, 'SV230001'], [3, 'SV230002']]) {
    const sources = makeSources((url) => Number(url.searchParams.get('page')) === 1
      ? paginated(1, 2, [fee('SV230001')])
      : paginated(2, secondTotal, [fee(secondId)]));
    await assert.rejects(sources.tuitionPages('2026-1', null, { pages: 0 }), {
      status: 502, code: 'INVALID_SOURCE_RESPONSE'
    });
  }
});
