(function () {
  const CONFIG_STORAGE_KEY = 'thht_sv3_ui_config_v2';

  const els = {
    healthStrip: document.getElementById('healthStrip'),
    toggleConfigBtn: document.getElementById('toggleConfigBtn'),
    configPanel: document.getElementById('configPanel'),
    cfgFederationUrl: document.getElementById('cfgFederationUrl'),
    cfgReplicationUrl: document.getElementById('cfgReplicationUrl'),
    cfgReplicationTemplate: document.getElementById('cfgReplicationTemplate'),
    cfgFinanceUrl: document.getElementById('cfgFinanceUrl'),
    saveConfigBtn: document.getElementById('saveConfigBtn'),
    resetConfigBtn: document.getElementById('resetConfigBtn'),
    queryForm: document.getElementById('queryForm'),
    studentIdInput: document.getElementById('studentIdInput'),
    semesterSelect: document.getElementById('semesterSelect'),
    queryBtn: document.getElementById('queryBtn'),
    modeMockBtn: document.getElementById('modeMockBtn'),
    modeLiveBtn: document.getElementById('modeLiveBtn'),
    mockControls: document.getElementById('mockControls'),
    mockMetaText: document.getElementById('mockMetaText'),
    mockSyncBtn: document.getElementById('mockSyncBtn'),
    mockResetBtn: document.getElementById('mockResetBtn'),
    liveControls: document.getElementById('liveControls'),
    liveMetaText: document.getElementById('liveMetaText'),
    liveFullSyncBtn: document.getElementById('liveFullSyncBtn'),
    liveIncSyncBtn: document.getElementById('liveIncSyncBtn'),
    repModeTag: document.getElementById('repModeTag'),
    repHttpBadge: document.getElementById('repHttpBadge'),
    fedHttpBadge: document.getElementById('fedHttpBadge'),
    replicationBody: document.getElementById('replicationBody'),
    federationBody: document.getElementById('federationBody'),
    insightBanner: document.getElementById('insightBanner'),
    presetIt01Btn: document.getElementById('presetIt01Btn'),
    presetRestoreBtn: document.getElementById('presetRestoreBtn'),
    patchForm: document.getElementById('patchForm'),
    patchStudentId: document.getElementById('patchStudentId'),
    patchSemester: document.getElementById('patchSemester'),
    patchTotalAmount: document.getElementById('patchTotalAmount'),
    patchPaidAmount: document.getElementById('patchPaidAmount'),
    patchSubmitBtn: document.getElementById('patchSubmitBtn'),
    autoRequeryCheck: document.getElementById('autoRequeryCheck'),
    patchResult: document.getElementById('patchResult'),
  };

  let appConfig = loadConfig();
  let replicationMode = 'mock';
  let lastResults = { replication: null, federation: null };

  function loadConfig() {
    const defaults = { ...window.APP_DEFAULT_CONFIG };
    try {
      const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!saved) return defaults;
      return { ...defaults, ...JSON.parse(saved) };
    } catch (_) {
      return defaults;
    }
  }

  function saveConfig(next) {
    appConfig = next;
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch (_) {
    }
  }

  function syncConfigInputs() {
    els.cfgFederationUrl.value = appConfig.FEDERATION_API_URL;
    els.cfgReplicationUrl.value = appConfig.REPLICATION_API_URL;
    els.cfgReplicationTemplate.value = appConfig.REPLICATION_ENDPOINT_TEMPLATE;
    els.cfgFinanceUrl.value = appConfig.FINANCE_API_URL;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMoney(amount) {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return '—';
    return `${amount.toLocaleString('vi-VN')} ₫`;
  }

  function formatTimestamp(isoString) {
    if (!isoString) return 'null (Không đồng bộ bản sao)';
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return escapeHtml(isoString);
    const vnTime = parsed.toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour12: false,
    });
    return `${isoString} (${vnTime} VN)`;
  }

  function statusBadge(status) {
    const raw = String(status || 'UNKNOWN');
    const cls = `badge-${raw.toLowerCase()}`;
    return `<span class="status-badge ${cls}">${escapeHtml(raw)}</span>`;
  }

  function proxyReplicationUrl(targetUrl) {
    return `/api/proxy/replication?target=${encodeURIComponent(targetUrl)}`;
  }

  function updateMockMeta() {
    const meta = window.MockReplicationStore.getSnapshotMeta();
    els.mockMetaText.textContent = `Đồng bộ gần nhất: ${meta.last_synced_at} (${meta.tuition_count} học phí)`;
  }

  async function refreshLiveMetrics() {
    if (replicationMode !== 'live') return;
    const base = appConfig.REPLICATION_API_URL.replace(/\/+$/, '');
    const semester = els.semesterSelect.value;
    const url = `${base}/api/replication/metrics?semester=${encodeURIComponent(semester)}`;

    try {
      const res = await fetch(proxyReplicationUrl(url), { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const d = json.data;
        const totalBytes = (d.estimated_data_bytes || 0) + (d.estimated_index_bytes || 0);
        const kb = (totalBytes / 1024).toFixed(1);
        const lastSync = d.last_sync_at || 'Chưa sync';
        els.liveMetaText.textContent = `Kỳ ${d.semester_code}: ${d.replica_records} bản ghi · InnoDB ~${kb} KB · Sync: ${lastSync}`;
      } else {
        els.liveMetaText.textContent = 'SV2 Metrics: Chưa có dữ liệu sync';
      }
    } catch (_) {
      els.liveMetaText.textContent = 'SV2 Metrics: Không kết nối được :3003';
    }
  }

  function setReplicationMode(mode) {
    replicationMode = mode;
    els.modeMockBtn.classList.toggle('active', mode === 'mock');
    els.modeLiveBtn.classList.toggle('active', mode === 'live');
    els.mockControls.classList.toggle('hidden', mode !== 'mock');
    els.liveControls.classList.toggle('hidden', mode !== 'live');
    els.repModeTag.textContent =
      mode === 'mock' ? 'DATA REPLICATION · MÔ PHỎNG (MOCK)' : 'DATA REPLICATION · API THẬT (SV2)';

    if (mode === 'mock') {
      updateMockMeta();
    } else {
      refreshLiveMetrics();
    }
    refreshHealthStrip();
  }

  async function probeUrlHealth(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) return 'DOWN';
      const json = await res.json().catch(() => null);
      if (json && json.data && json.data.status) return json.data.status;
      return 'UP';
    } catch (_) {
      return 'DOWN';
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshHealthStrip() {
    const fedBase = appConfig.FEDERATION_API_URL.replace(/\/+$/, '');
    const finBase = appConfig.FINANCE_API_URL.replace(/\/+$/, '');
    const acaBase = appConfig.ACADEMIC_API_URL.replace(/\/+$/, '');
    const repBase = appConfig.REPLICATION_API_URL.replace(/\/+$/, '');

    const [aca, fin, fed, repLive] = await Promise.all([
      probeUrlHealth(`${acaBase}/health`),
      probeUrlHealth(`${finBase}/health`),
      probeUrlHealth(`${fedBase}/health`),
      probeUrlHealth(proxyReplicationUrl(`${repBase}/health`)),
    ]);

    const pill = (label, state) => {
      const cls =
        state === 'UP'
          ? 'pill-up'
          : state === 'MOCK'
          ? 'pill-warn'
          : 'pill-down';
      return `<span class="pill ${cls}">${label}: ${state}</span>`;
    };

    const repLabel = replicationMode === 'mock' ? 'Replication (Mock)' : 'Replication (3003)';
    const repState = replicationMode === 'mock' && repLive !== 'UP' ? 'MOCK' : repLive;

    els.healthStrip.innerHTML = [
      pill('Academic (3001)', aca),
      pill('Finance (3002)', fin),
      pill('Federation (3004)', fed),
      pill(repLabel, repState),
    ].join('');

    return { aca, fin, fed, repLive };
  }

  async function queryFederation(studentId, semester) {
    const base = appConfig.FEDERATION_API_URL.replace(/\/+$/, '');
    const url = `${base}/api/federation/students/${encodeURIComponent(studentId)}?semester=${encodeURIComponent(semester)}`;
    const queriedAt = new Date().toISOString();
    const started = performance.now();

    try {
      const res = await fetch(url, { cache: 'no-store' });
      const elapsed = Math.round(performance.now() - started);
      const data = await res.json();
      return { httpStatus: res.status, data, networkError: false, elapsed };
    } catch (err) {
      const elapsed = Math.round(performance.now() - started);
      return {
        httpStatus: 0,
        networkError: true,
        elapsed,
        data: {
          strategy: 'FEDERATION',
          student_id: studentId,
          semester_code: semester,
          student: null,
          tuition: null,
          fee_source: 'Finance API (Truy vấn trực tiếp)',
          queried_at: queriedAt,
          last_synced_at: null,
          response_time_ms: elapsed,
          source_status: { academic: 'DOWN', finance: 'DOWN' },
          is_partial: false,
          warnings: [],
          errors: [`Không kết nối được tới Federation Service (${base}): ${err.message}`],
        },
      };
    }
  }

  async function queryReplication(studentId, semester) {
    if (replicationMode === 'mock') {
      return window.MockReplicationStore.query(studentId, semester);
    }

    const base = appConfig.REPLICATION_API_URL.replace(/\/+$/, '');
    const tpl =
      appConfig.REPLICATION_ENDPOINT_TEMPLATE ||
      '/api/replication/students/{studentId}/tuition?semester={semester}';
    const path = tpl
      .replace('{studentId}', encodeURIComponent(studentId))
      .replace('{semester}', encodeURIComponent(semester));
    const targetUrl = `${base}${path.startsWith('/') ? '' : '/'}${path}`;
    const queriedAt = new Date().toISOString();
    const started = performance.now();

    try {
      const res = await fetch(proxyReplicationUrl(targetUrl), { cache: 'no-store' });
      const elapsed = Math.round(performance.now() - started);
      const raw = await res.json();
      return {
        httpStatus: res.status,
        data: window.normalizeReplicationResponse(
          raw,
          res.status,
          elapsed,
          queriedAt,
          studentId,
          semester
        ),
      };
    } catch (err) {
      const elapsed = Math.round(performance.now() - started);
      return {
        httpStatus: 0,
        data: {
          strategy: 'REPLICATION',
          student_id: studentId,
          semester_code: semester,
          student: null,
          tuition: null,
          fee_source: 'reporting_db (Bản sao SV2)',
          queried_at: queriedAt,
          last_synced_at: null,
          response_time_ms: elapsed,
          source_status: { academic: 'DOWN', finance: 'DOWN' },
          is_partial: false,
          warnings: [],
          errors: [
            `Không kết nối được tới Replication Service (${base}): ${err.message}. ` +
              'Bạn có thể bật chế độ "Mô phỏng (Mock Snapshot)" khi chưa chạy SV2.',
          ],
        },
      };
    }
  }

  function computeDiffFlags(repData, fedData) {
    const rt = repData?.tuition;
    const ft = fedData?.tuition;
    if (!rt || !ft) {
      return {
        hasTuitionDiff: false,
        totalDiff: false,
        paidDiff: false,
        remainingDiff: false,
        statusDiff: false,
        updatedDiff: false,
      };
    }

    return {
      hasTuitionDiff:
        rt.total_amount !== ft.total_amount ||
        rt.paid_amount !== ft.paid_amount ||
        rt.remaining_amount !== ft.remaining_amount ||
        rt.payment_status !== ft.payment_status,
      totalDiff: rt.total_amount !== ft.total_amount,
      paidDiff: rt.paid_amount !== ft.paid_amount,
      remainingDiff: rt.remaining_amount !== ft.remaining_amount,
      statusDiff: rt.payment_status !== ft.payment_status,
      updatedDiff: (rt.source_updated_at || rt.updated_at) !== (ft.source_updated_at || ft.updated_at),
    };
  }

  function renderColumn(container, badgeEl, result, diffFlags, isFederation) {
    const data = result.data;
    badgeEl.textContent = result.httpStatus ? `HTTP ${result.httpStatus}` : 'OFFLINE';

    const blocks = [];

    if (data.is_partial) {
      blocks.push(`
        <div class="alert-box alert-partial">
          <strong>Cảnh báo dữ liệu không đầy đủ (is_partial = true)</strong>
          <div>${escapeHtml((data.errors || []).join(' ') || 'Nguồn Finance tạm thời không khả dụng. Vẫn giữ nguyên thông tin sinh viên từ Academic.')}</div>
        </div>
      `);
    } else if (data.errors && data.errors.length > 0) {
      blocks.push(`
        <div class="alert-box alert-error">
          <strong>Thông báo lỗi</strong>
          <div>${data.errors.map(escapeHtml).join('<br/>')}</div>
        </div>
      `);
    }

    if (data.warnings && data.warnings.length > 0 && !data.is_partial) {
      blocks.push(`
        <div class="alert-box alert-info">
          <strong>Lưu ý dữ liệu</strong>
          <div>${data.warnings.map(escapeHtml).join('<br/>')}</div>
        </div>
      `);
    }

    const s = data.student;
    blocks.push(`
      <div class="section-block">
        <div class="section-title">1. Hồ sơ sinh viên (Academic)</div>
        <table class="kv-table">
          <tr><th>Mã sinh viên</th><td class="kv-mono">${s ? escapeHtml(s.student_id) : '—'}</td></tr>
          <tr><th>Họ tên</th><td>${s ? escapeHtml(s.full_name) : '—'}</td></tr>
          <tr><th>Lớp</th><td>${s ? escapeHtml(s.class_name) : '—'}</td></tr>
          <tr><th>Khoa</th><td>${s ? escapeHtml(s.faculty_name || s.faculty_code || '—') : '—'}</td></tr>
          <tr><th>Trạng thái học vụ</th><td>${s ? statusBadge(s.academic_status) : '—'}</td></tr>
        </table>
      </div>
    `);

    const t = data.tuition;
    const diffBadge = '<span class="diff-pill">CHÊNH LỆCH</span>';
    const tuitionUnavailableText = data.is_partial
      ? '<span class="status-badge badge-down">Không khả dụng (Finance gián đoạn)</span>'
      : data.source_status?.finance === 'NOT_FOUND'
      ? '<span class="status-badge badge-not_found">Chưa có khoản học phí</span>'
      : '—';

    blocks.push(`
      <div class="section-block">
        <div class="section-title">2. Học phí kỳ ${escapeHtml(data.semester_code || '2026-1')}</div>
        <table class="kv-table">
          <tr class="${diffFlags.totalDiff ? 'row-diff' : ''}">
            <th>Tổng học phí</th>
            <td class="amount-highlight">
              ${t ? formatMoney(t.total_amount) : tuitionUnavailableText}
              ${diffFlags.totalDiff ? diffBadge : ''}
            </td>
          </tr>
          <tr class="${diffFlags.paidDiff ? 'row-diff' : ''}">
            <th>Đã đóng</th>
            <td>
              ${t ? formatMoney(t.paid_amount) : '—'}
              ${diffFlags.paidDiff ? diffBadge : ''}
            </td>
          </tr>
          <tr class="${diffFlags.remainingDiff ? 'row-diff' : ''}">
            <th>Còn nợ</th>
            <td>
              ${t ? formatMoney(t.remaining_amount) : '—'}
              ${diffFlags.remainingDiff ? diffBadge : ''}
            </td>
          </tr>
          <tr class="${diffFlags.statusDiff ? 'row-diff' : ''}">
            <th>Trạng thái thanh toán</th>
            <td>${t && t.payment_status ? statusBadge(t.payment_status) : '—'}</td>
          </tr>
          <tr>
            <th>Nguồn lấy học phí</th>
            <td>${escapeHtml(data.fee_source || '—')}</td>
          </tr>
        </table>
      </div>
    `);

    const srcUpdatedAt = t ? (t.source_updated_at || t.updated_at) : null;
    const extraReplicaRows =
      !isFederation && t && t.replicated_at
        ? `
          <tr>
            <th>Thời điểm sao chép (replicated_at)</th>
            <td class="kv-mono">${formatTimestamp(t.replicated_at)}</td>
          </tr>
          <tr>
            <th>Độ trễ cập nhật -&gt; bản sao</th>
            <td class="kv-mono">${
              typeof t.update_to_replication_ms === 'number'
                ? `${t.update_to_replication_ms.toLocaleString('vi-VN')} ms`
                : '—'
            }</td>
          </tr>
        `
        : '';

    blocks.push(`
      <div class="section-block">
        <div class="section-title">3. Dấu thời gian &amp; Trạng thái nguồn</div>
        <table class="kv-table">
          <tr>
            <th>Thời điểm truy vấn (queried_at)</th>
            <td class="kv-mono">${formatTimestamp(data.queried_at)}</td>
          </tr>
          <tr class="${diffFlags.updatedDiff ? 'row-diff' : ''}">
            <th>Cập nhật tại nguồn (source_updated_at)</th>
            <td class="kv-mono">
              ${srcUpdatedAt ? formatTimestamp(srcUpdatedAt) : '—'}
              ${diffFlags.updatedDiff ? diffBadge : ''}
            </td>
          </tr>
          <tr>
            <th>Đồng bộ gần nhất (${isFederation ? 'last_synced_at' : 'last_sync_at'})</th>
            <td class="kv-mono">${
              isFederation && data.last_synced_at === null
                ? 'null (Không đồng bộ bản sao)'
                : formatTimestamp(data.last_synced_at)
            }</td>
          </tr>
          ${extraReplicaRows}
          <tr>
            <th>Thời gian phản hồi</th>
            <td class="kv-mono">${data.response_time_ms ?? '—'} ms</td>
          </tr>
          <tr>
            <th>Trạng thái nguồn</th>
            <td>
              Academic: ${statusBadge(data.source_status?.academic)}
              &nbsp; Finance: ${statusBadge(data.source_status?.finance)}
            </td>
          </tr>
        </table>
      </div>
    `);

    container.innerHTML = blocks.join('');
  }

  function renderInsight(repResult, fedResult, diffFlags) {
    const rep = repResult.data;
    const fed = fedResult.data;

    els.insightBanner.className = 'insight-banner';

    if (fed.is_partial) {
      els.insightBanner.classList.add('insight-warn');
      els.insightBanner.innerHTML = `
        <div class="insight-title">Phát hiện gián đoạn nguồn Finance API — Minh họa độ sẵn sàng vs phụ thuộc nguồn</div>
        <div class="insight-desc">
          <strong>Federation (SV3):</strong> Phụ thuộc trực tiếp Finance API nên không lấy được học phí (<code>is_partial: true</code>, giữ nguyên thông tin sinh viên từ Academic, tuyệt đối không điền 0).
          <br/>
          <strong>Replication (SV2):</strong> Độc lập khỏi Finance API tại thời điểm đọc nên vẫn phục vụ được dữ liệu bản sao gần nhất.
        </div>
      `;
      return;
    }

    if (diffFlags.hasTuitionDiff || diffFlags.updatedDiff) {
      const repTotal = rep.tuition?.total_amount;
      const fedTotal = fed.tuition?.total_amount;
      const delta =
        typeof repTotal === 'number' && typeof fedTotal === 'number'
          ? fedTotal - repTotal
          : null;
      const deltaText =
        delta !== null && delta !== 0
          ? ` (Chênh lệch tổng học phí: ${delta > 0 ? '+' : ''}${formatMoney(delta)})`
          : '';

      els.insightBanner.classList.add('insight-diff');
      els.insightBanner.innerHTML = `
        <div class="insight-title">Phát hiện chênh lệch dữ liệu giữa Replication và Federation${escapeHtml(deltaText)}</div>
        <div class="insight-desc">
          <strong>Federation</strong> truy vấn trực tiếp Finance API nên nhận ngay dữ liệu mới nhất (độ trễ = 0).
          <strong>Replication</strong> vẫn đang trả bản sao từ lần đồng bộ <code>${escapeHtml(rep.last_synced_at || 'N/A')}</code>.
        </div>
      `;
      return;
    }

    if (fed.errors?.length || rep.errors?.length) {
      els.insightBanner.classList.add('insight-err');
      els.insightBanner.innerHTML = `
        <div class="insight-title">Kết quả truy vấn có thông báo lỗi từ một hoặc hai phương án</div>
        <div class="insight-desc">Kiểm tra chi tiết thông báo lỗi và <code>source_status</code> ở hai cột bên dưới.</div>
      `;
      return;
    }

    els.insightBanner.classList.add('insight-ok');
    els.insightBanner.innerHTML = `
      <div class="insight-title">Dữ liệu học phí giữa Replication và Federation hiện đang khớp nhau</div>
      <div class="insight-desc">
        Để kiểm chứng độ mới/độ trễ: thử cập nhật học phí của <code>${escapeHtml(fed.student_id)}</code>
        ở bảng Demo bên dưới rồi truy vấn lại ngay lập tức.
      </div>
    `;
  }

  async function runComparison() {
    const studentId = els.studentIdInput.value.trim();
    const semester = els.semesterSelect.value;

    if (!studentId) return;

    els.patchStudentId.value = studentId;
    els.patchSemester.value = semester;

    document.querySelectorAll('.chip').forEach((chip) => {
      const match =
        chip.dataset.student === studentId && chip.dataset.semester === semester;
      chip.classList.toggle('active', match);
    });

    els.queryBtn.disabled = true;
    els.queryBtn.textContent = 'Đang truy vấn...';

    const [repResult, fedResult] = await Promise.all([
      queryReplication(studentId, semester),
      queryFederation(studentId, semester),
    ]);

    lastResults = { replication: repResult, federation: fedResult };
    const diffFlags = computeDiffFlags(repResult.data, fedResult.data);

    renderColumn(els.replicationBody, els.repHttpBadge, repResult, diffFlags, false);
    renderColumn(els.federationBody, els.fedHttpBadge, fedResult, diffFlags, true);
    renderInsight(repResult, fedResult, diffFlags);
    refreshHealthStrip();
    if (replicationMode === 'live') {
      refreshLiveMetrics();
    }

    els.queryBtn.disabled = false;
    els.queryBtn.textContent = 'Truy vấn so sánh';
  }

  async function triggerLiveSv2Sync(mode) {
    const base = appConfig.REPLICATION_API_URL.replace(/\/+$/, '');
    const semester = els.semesterSelect.value;
    const syncUrl = `${base}/api/replication/sync`;

    els.liveFullSyncBtn.disabled = true;
    els.liveIncSyncBtn.disabled = true;

    try {
      const res = await fetch(proxyReplicationUrl(syncUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ semester, mode }),
      });
      const json = await res.json();
      els.patchResult.classList.remove('hidden', 'ok', 'err');

      if (!res.ok || !json.success) {
        els.patchResult.classList.add('err');
        els.patchResult.textContent = `SV2 Sync (${mode}) thất bại (HTTP ${res.status}): ${JSON.stringify(json)}`;
        return;
      }

      const d = json.data;
      els.patchResult.classList.add('ok');
      els.patchResult.textContent =
        `SV2 Sync (${d.mode}, kỳ ${d.semester_code}) thành công: ` +
        `received=${d.received}, inserted=${d.inserted}, updated=${d.updated}, unchanged=${d.unchanged}, ` +
        `duration=${d.duration_ms}ms, checkpoint=${d.checkpoint_at}`;

      await refreshLiveMetrics();
      await runComparison();
    } catch (err) {
      els.patchResult.classList.remove('hidden', 'ok');
      els.patchResult.classList.add('err');
      els.patchResult.textContent = `Không thể gọi SV2 Sync (${base}): ${err.message}`;
    } finally {
      els.liveFullSyncBtn.disabled = false;
      els.liveIncSyncBtn.disabled = false;
    }
  }

  async function sendFinancePatch(studentId, semester, body) {
    const finBase = appConfig.FINANCE_API_URL.replace(/\/+$/, '');
    const url = `${finBase}/api/finance/students/${encodeURIComponent(studentId)}/tuition?semester=${encodeURIComponent(semester)}`;

    els.patchSubmitBtn.disabled = true;
    els.presetIt01Btn.disabled = true;
    els.presetRestoreBtn.disabled = true;

    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      els.patchResult.classList.remove('hidden', 'ok', 'err');

      if (!res.ok || !json.success) {
        els.patchResult.classList.add('err');
        els.patchResult.textContent = `PATCH thất bại (HTTP ${res.status}): ${JSON.stringify(json)}`;
        return;
      }

      els.patchResult.classList.add('ok');
      els.patchResult.textContent =
        `PATCH thành công (${studentId}, kỳ ${semester}): ` +
        `total=${formatMoney(json.data.total_amount)}, paid=${formatMoney(json.data.paid_amount)}, ` +
        `remaining=${formatMoney(json.data.remaining_amount)}, status=${json.data.payment_status}, ` +
        `updated_at=${json.data.updated_at}`;

      if (els.autoRequeryCheck.checked) {
        els.studentIdInput.value = studentId;
        els.semesterSelect.value = semester;
        await runComparison();
      }
    } catch (err) {
      els.patchResult.classList.remove('hidden', 'ok');
      els.patchResult.classList.add('err');
      els.patchResult.textContent = `Không thể gọi Finance PATCH (${finBase}): ${err.message}`;
    } finally {
      els.patchSubmitBtn.disabled = false;
      els.presetIt01Btn.disabled = false;
      els.presetRestoreBtn.disabled = false;
    }
  }

  els.toggleConfigBtn.addEventListener('click', () => {
    els.configPanel.classList.toggle('hidden');
  });

  els.saveConfigBtn.addEventListener('click', () => {
    saveConfig({
      ...appConfig,
      FEDERATION_API_URL: els.cfgFederationUrl.value.trim() || window.APP_DEFAULT_CONFIG.FEDERATION_API_URL,
      REPLICATION_API_URL: els.cfgReplicationUrl.value.trim() || window.APP_DEFAULT_CONFIG.REPLICATION_API_URL,
      REPLICATION_ENDPOINT_TEMPLATE:
        els.cfgReplicationTemplate.value.trim() || window.APP_DEFAULT_CONFIG.REPLICATION_ENDPOINT_TEMPLATE,
      FINANCE_API_URL: els.cfgFinanceUrl.value.trim() || window.APP_DEFAULT_CONFIG.FINANCE_API_URL,
    });
    els.configPanel.classList.add('hidden');
    refreshHealthStrip();
    if (replicationMode === 'live') refreshLiveMetrics();
  });

  els.resetConfigBtn.addEventListener('click', () => {
    saveConfig({ ...window.APP_DEFAULT_CONFIG });
    syncConfigInputs();
    refreshHealthStrip();
    if (replicationMode === 'live') refreshLiveMetrics();
  });

  els.queryForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runComparison();
  });

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      els.studentIdInput.value = chip.dataset.student;
      els.semesterSelect.value = chip.dataset.semester;
      runComparison();
    });
  });

  els.modeMockBtn.addEventListener('click', () => {
    setReplicationMode('mock');
    if (lastResults.federation) runComparison();
  });

  els.modeLiveBtn.addEventListener('click', () => {
    setReplicationMode('live');
    if (lastResults.federation) runComparison();
  });

  els.mockSyncBtn.addEventListener('click', async () => {
    els.mockSyncBtn.disabled = true;
    els.mockSyncBtn.textContent = 'Đang đồng bộ...';
    try {
      const info = await window.MockReplicationStore.syncFromSources(
        appConfig.ACADEMIC_API_URL,
        appConfig.FINANCE_API_URL,
        els.semesterSelect.value
      );
      updateMockMeta();
      els.patchResult.classList.remove('hidden', 'err');
      els.patchResult.classList.add('ok');
      els.patchResult.textContent = `Đã đồng bộ Mock Snapshot (${info.synced_tuitions} bản ghi học phí) lúc ${info.last_synced_at}`;
      await runComparison();
    } catch (err) {
      els.patchResult.classList.remove('hidden', 'ok');
      els.patchResult.classList.add('err');
      els.patchResult.textContent = `Đồng bộ Mock Replication thất bại: ${err.message}`;
    } finally {
      els.mockSyncBtn.disabled = false;
      els.mockSyncBtn.textContent = 'Đồng bộ Replication ngay (Sync)';
    }
  });

  els.mockResetBtn.addEventListener('click', () => {
    window.MockReplicationStore.resetSnapshot();
    updateMockMeta();
    runComparison();
  });

  els.liveFullSyncBtn.addEventListener('click', () => triggerLiveSv2Sync('full'));
  els.liveIncSyncBtn.addEventListener('click', () => triggerLiveSv2Sync('incremental'));

  els.presetIt01Btn.addEventListener('click', () => {
    els.patchStudentId.value = 'SV230002';
    els.patchSemester.value = '2026-1';
    els.patchTotalAmount.value = '18000000';
    els.patchPaidAmount.value = '';
    sendFinancePatch('SV230002', '2026-1', { total_amount: 18000000 });
  });

  els.presetRestoreBtn.addEventListener('click', () => {
    els.patchStudentId.value = 'SV230002';
    els.patchSemester.value = '2026-1';
    els.patchTotalAmount.value = '15000000';
    els.patchPaidAmount.value = '';
    sendFinancePatch('SV230002', '2026-1', { total_amount: 15000000 });
  });

  els.patchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const studentId = els.patchStudentId.value.trim();
    const semester = els.patchSemester.value;
    const body = {};

    if (els.patchTotalAmount.value.trim() !== '') {
      body.total_amount = Number(els.patchTotalAmount.value.trim());
    }
    if (els.patchPaidAmount.value.trim() !== '') {
      body.paid_amount = Number(els.patchPaidAmount.value.trim());
    }

    if (Object.keys(body).length === 0) {
      els.patchResult.classList.remove('hidden', 'ok');
      els.patchResult.classList.add('err');
      els.patchResult.textContent = 'Vui lòng nhập ít nhất total_amount hoặc paid_amount.';
      return;
    }

    sendFinancePatch(studentId, semester, body);
  });

  async function init() {
    syncConfigInputs();
    const health = await refreshHealthStrip();
    const initialMode =
      appConfig.DEFAULT_REPLICATION_MODE === 'auto'
        ? health.repLive === 'UP'
          ? 'live'
          : 'mock'
        : appConfig.DEFAULT_REPLICATION_MODE;

    setReplicationMode(initialMode);
    await runComparison();
  }

  init();
})();
