const { performance } = require('node:perf_hooks');
const { IntegrationError } = require('./sources');

const overlapMs = 60_000;
const columns = [
  'total_amount', 'paid_amount', 'remaining_amount', 'payment_status', 'currency'
];
const dbUnavailable = () => new IntegrationError(503, 'REPORTING_UNAVAILABLE', 'Không truy cập được CSDL báo cáo.', 'reporting');
const iso = (date) => date?.toISOString() ?? null;

function tuitionFromRow(row) {
  if (!row) return null;
  return {
    student_id: row.student_id,
    semester_code: row.semester_code,
    total_amount: Number(row.total_amount),
    paid_amount: Number(row.paid_amount),
    remaining_amount: Number(row.remaining_amount),
    payment_status: row.payment_status,
    currency: row.currency,
    updated_at: iso(row.source_updated_at),
    replicated_at: iso(row.replicated_at),
    update_to_replication_ms: row.replicated_at - row.source_updated_at
  };
}

function createReporting(pool, sources, logger = console) {
  async function state(conn, semester) {
    const [rows] = await conn.execute('SELECT checkpoint_at, last_success_at FROM replication_state WHERE semester_code = ?', [semester]);
    return rows[0];
  }

  async function saveLog(conn, run, errorCode = null) {
    await conn.execute(
      `INSERT INTO sync_log (semester_code, mode, status, started_at, finished_at, duration_ms,
         pages, received, inserted, updated, unchanged, deleted, error_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [run.semester_code, run.mode, errorCode ? 'failed' : 'success', new Date(run.started_at),
        new Date(run.finished_at), run.duration_ms, run.pages, run.received, run.inserted, run.updated,
        run.unchanged, run.deleted, errorCode]
    );
  }

  async function sync(semester, mode) {
    const lockName = `thht_n25_reporting_${semester}`;
    const started = performance.now();
    const run = { semester_code: semester, mode, started_at: new Date().toISOString(),
      pages: 0, received: 0, inserted: 0, updated: 0, unchanged: 0, deleted: 0 };
    let conn;
    let locked = false;
    let transaction = false;
    let disposable = false;
    const finish = () => {
      run.finished_at = new Date().toISOString();
      run.duration_ms = Number((performance.now() - started).toFixed(2));
    };
    try {
      conn = await pool.getConnection();
      const [[result]] = await conn.execute('SELECT GET_LOCK(?, 0) AS acquired', [lockName]);
      if (result.acquired === 0) throw new IntegrationError(409, 'SYNC_BUSY', 'Học kỳ này đang được đồng bộ.', 'reporting');
      if (result.acquired !== 1) throw dbUnavailable();
      locked = true;
      const previous = await state(conn, semester);
      if (mode === 'incremental' && !previous) {
        throw new IntegrationError(409, 'FULL_SYNC_REQUIRED', 'Hãy đồng bộ toàn bộ học kỳ trước.', 'reporting');
      }
      const previousCheckpoint = mode === 'incremental' ? previous.checkpoint_at : null;
      const since = previousCheckpoint ? new Date(+previousCheckpoint - overlapMs).toISOString() : null;
      run.updated_since = since;
      const rows = await sources.tuitionPages(semester, since, run);

      await conn.beginTransaction();
      transaction = true;
      const [existing] = await conn.execute('SELECT * FROM tuition_replica WHERE semester_code = ?', [semester]);
      const known = new Map(existing.map((row) => [row.student_id, tuitionFromRow(row)]));
      const copiedAt = new Date();
      let checkpoint = iso(previousCheckpoint);
      for (const row of rows) {
        const old = known.get(row.student_id);
        known.delete(row.student_id);
        if (!checkpoint || row.updated_at > checkpoint) checkpoint = row.updated_at;
        if (old && ((mode === 'incremental' && old.updated_at > row.updated_at)
            || (old.updated_at === row.updated_at && columns.every((key) => old[key] === row[key])))) {
          run.unchanged++;
          continue;
        }
        const values = [...columns.map((key) => row[key]), new Date(row.updated_at), copiedAt];
        if (old) {
          await conn.execute(
            `UPDATE tuition_replica SET total_amount=?, paid_amount=?, remaining_amount=?,
             payment_status=?, currency=?, source_updated_at=?, replicated_at=?
             WHERE semester_code=? AND student_id=?`,
            [...values, semester, row.student_id]
          );
          run.updated++;
        } else {
          await conn.execute(
            `INSERT INTO tuition_replica (total_amount, paid_amount, remaining_amount, payment_status,
             currency, source_updated_at, replicated_at, semester_code, student_id) VALUES (?,?,?,?,?,?,?,?,?)`,
            [...values, semester, row.student_id]
          );
          run.inserted++;
        }
      }
      if (mode === 'full') {
        for (const id of known.keys()) {
          await conn.execute('DELETE FROM tuition_replica WHERE semester_code=? AND student_id=?', [semester, id]);
          run.deleted++;
        }
      }
      finish();
      await conn.execute(
        `INSERT INTO replication_state (semester_code, checkpoint_at, last_success_at) VALUES (?,?,?)
         ON DUPLICATE KEY UPDATE checkpoint_at=?, last_success_at=?`,
        [semester, checkpoint ? new Date(checkpoint) : null, new Date(run.finished_at),
          checkpoint ? new Date(checkpoint) : null, new Date(run.finished_at)]
      );
      await saveLog(conn, run);
      await conn.commit();
      transaction = false;
      return { ...run, checkpoint_at: checkpoint, status: 'success' };
    } catch (cause) {
      if (transaction) {
        try {
          await conn.rollback();
        } catch (rollbackError) {
          disposable = true;
          logger.error('Rollback failed:', rollbackError.code);
        }
      }
      const error = cause instanceof IntegrationError ? cause : dbUnavailable();
      if (!(cause instanceof IntegrationError)) logger.error('Sync database error:', cause.code);
      if (locked && !disposable) {
        finish();
        Object.assign(run, { inserted: 0, updated: 0, unchanged: 0, deleted: 0 });
        try {
          await saveLog(conn, run, error.code);
        } catch (logError) {
          logger.error('Sync log failed:', logError.code);
        }
      }
      throw error;
    } finally {
      if (conn) {
        if (locked && !disposable) {
          try {
            await conn.execute('SELECT RELEASE_LOCK(?)', [lockName]);
          } catch {
            disposable = true;
          }
        }
        if (disposable) conn.destroy();
        else conn.release();
      }
    }
  }

  async function report(id, semester) {
    const student = await sources.student(id);
    const [[row]] = await pool.execute(
      `SELECT r.*, s.last_success_at FROM replication_state s
       LEFT JOIN tuition_replica r ON r.semester_code=s.semester_code AND r.student_id=?
       WHERE s.semester_code=?`, [id, semester]
    );
    if (!row) throw new IntegrationError(409, 'FULL_SYNC_REQUIRED', 'Học kỳ này chưa được đồng bộ.', 'reporting');
    return {
      method: 'replication', student, semester_code: semester,
      tuition_source: 'reporting_db', tuition_status: row.student_id ? 'available' : 'no_tuition',
      tuition: row.student_id ? tuitionFromRow(row) : null,
      queried_at: new Date().toISOString(), last_sync_at: iso(row.last_success_at)
    };
  }

  async function logs(semester) {
    const [items] = await pool.execute('SELECT * FROM sync_log WHERE semester_code=? ORDER BY id DESC LIMIT 20', [semester]);
    return items;
  }

  async function metrics(semester) {
    const [[rowCount]] = await pool.execute(
      'SELECT COUNT(*) AS replica_records FROM tuition_replica WHERE semester_code=?', [semester]
    );
    const [[size]] = await pool.query(
      `SELECT DATA_LENGTH AS data_bytes, INDEX_LENGTH AS index_bytes FROM information_schema.TABLES
       WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tuition_replica'`
    );
    const syncState = await state(pool, semester);
    return {
      semester_code: semester, replica_records: Number(rowCount.replica_records),
      measured_at: new Date().toISOString(), last_sync_at: iso(syncState?.last_success_at),
      checkpoint_at: iso(syncState?.checkpoint_at), storage_scope: 'tuition_replica_all_semesters',
      estimated_data_bytes: size ? Number(size.data_bytes) : null,
      estimated_index_bytes: size ? Number(size.index_bytes) : null
    };
  }

  return { sync, report, logs, metrics };
}

module.exports = { createReporting };
