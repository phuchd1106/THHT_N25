CREATE DATABASE IF NOT EXISTS reporting_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE reporting_db;

CREATE TABLE IF NOT EXISTS tuition_replica (
  student_id CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  semester_code CHAR(6) NOT NULL,
  total_amount BIGINT UNSIGNED NOT NULL,
  paid_amount BIGINT UNSIGNED NOT NULL,
  remaining_amount BIGINT UNSIGNED NOT NULL,
  payment_status ENUM('UNPAID', 'PARTIAL', 'PAID') NOT NULL,
  currency CHAR(3) NOT NULL,
  source_updated_at DATETIME(3) NOT NULL,
  replicated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (semester_code, student_id),
  CHECK (total_amount BETWEEN 1 AND 1000000000000),
  CHECK (paid_amount <= total_amount AND remaining_amount = total_amount - paid_amount)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS replication_state (
  semester_code CHAR(6) PRIMARY KEY,
  checkpoint_at DATETIME(3),
  last_success_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sync_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  semester_code CHAR(6) NOT NULL,
  mode ENUM('full', 'incremental') NOT NULL,
  status ENUM('success', 'failed') NOT NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NOT NULL,
  duration_ms DOUBLE NOT NULL,
  pages INT UNSIGNED NOT NULL,
  received INT UNSIGNED NOT NULL,
  inserted INT UNSIGNED NOT NULL,
  updated INT UNSIGNED NOT NULL,
  unchanged INT UNSIGNED NOT NULL,
  deleted INT UNSIGNED NOT NULL,
  error_code VARCHAR(80),
  INDEX idx_sync_log_semester (semester_code, id)
) ENGINE=InnoDB;
