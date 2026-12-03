-- ============================================================================
-- File: database/02_finance_db.sql
-- Mục đích: Khởi tạo Finance Database, bảng tuition_fees (Generated Stored
--           Columns), tài khoản finance_user và dữ liệu giả lập.
-- Yêu cầu: MySQL 8.0.16 trở lên (thực thi CHECK constraint & Generated Column).
-- Quy ước: Không có khóa ngoại sang academic_db, không lưu họ tên sinh viên,
--          không có trạng thái NO_FEE, lưu thời gian UTC.
-- ============================================================================

SET time_zone = '+00:00';
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS finance_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE finance_db;

DROP TABLE IF EXISTS tuition_fees;

-- ----------------------------------------------------------------------------
-- Bảng: tuition_fees (Quản lý khoản học phí theo sinh viên và học kỳ)
-- ----------------------------------------------------------------------------
CREATE TABLE tuition_fees (
  fee_id INT NOT NULL AUTO_INCREMENT,
  -- Khóa liên kết logic với academic_db.students.student_id (không tạo FK chéo DB)
  student_id CHAR(8) NOT NULL,
  semester_code VARCHAR(20) NOT NULL,

  -- Tiền tệ VND lưu số nguyên bằng DECIMAL(15,0), không dùng FLOAT/DOUBLE
  total_amount DECIMAL(15, 0) NOT NULL,
  paid_amount DECIMAL(15, 0) NOT NULL DEFAULT 0,

  -- Cột sinh tự động (GENERATED STORED): MySQL tự tính, API không được ghi trực tiếp
  remaining_amount DECIMAL(15, 0)
    GENERATED ALWAYS AS (total_amount - paid_amount) STORED NOT NULL,

  -- Trạng thái thanh toán tự động suy ra từ paid_amount và total_amount (không có NO_FEE)
  payment_status ENUM('UNPAID', 'PARTIAL', 'PAID')
    GENERATED ALWAYS AS (
      CASE
        WHEN paid_amount = 0 THEN 'UNPAID'
        WHEN paid_amount < total_amount THEN 'PARTIAL'
        ELSE 'PAID'
      END
    ) STORED NOT NULL,

  -- Mốc cập nhật gần nhất theo chuẩn UTC (mili-giây) phục vụ incremental sync (updated_since)
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (fee_id),
  -- Một sinh viên có thể có nhiều học kỳ, nhưng mỗi học kỳ chỉ có duy nhất 1 bản ghi học phí
  UNIQUE KEY uq_tuition_student_semester (student_id, semester_code),
  -- Tối ưu truy vấn lọc theo semester + updated_since và sắp xếp theo student_id
  INDEX idx_tuition_semester_updated (semester_code, updated_at),
  INDEX idx_tuition_semester_student (semester_code, student_id),

  -- Ràng buộc định dạng mã sinh viên khớp với academic_db
  CONSTRAINT chk_tuition_student_id_format
    CHECK (REGEXP_LIKE(student_id, '^SV[0-9]{6}$', 'c')),

  -- Ràng buộc nghiệp vụ tiền tệ: total_amount > 0 và <= 10^12; 0 <= paid_amount <= total_amount
  CONSTRAINT chk_tuition_total_amount_range
    CHECK (total_amount > 0 AND total_amount <= 1000000000000),

  CONSTRAINT chk_tuition_paid_amount_range
    CHECK (paid_amount >= 0 AND paid_amount <= total_amount)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Phân quyền tài khoản riêng cho Finance API
-- Quyền SELECT, UPDATE trên tuition_fees đủ để chạy transaction SELECT ... FOR UPDATE
-- ----------------------------------------------------------------------------
CREATE USER IF NOT EXISTS 'finance_user'@'localhost' IDENTIFIED BY 'finance_pass_123';
CREATE USER IF NOT EXISTS 'finance_user'@'127.0.0.1' IDENTIFIED BY 'finance_pass_123';

GRANT SELECT, UPDATE ON finance_db.tuition_fees TO 'finance_user'@'localhost';
GRANT SELECT, UPDATE ON finance_db.tuition_fees TO 'finance_user'@'127.0.0.1';
FLUSH PRIVILEGES;

-- ----------------------------------------------------------------------------
-- Nạp dữ liệu mẫu:
-- - 19 bản ghi kỳ 2026-1 (SV230001 - SV230019), đủ 3 trạng thái UNPAID/PARTIAL/PAID.
-- - SV230002 (2026-1): total_amount = 15000000, paid_amount = 7500000 (PARTIAL)
--   phục vụ kịch bản tích hợp IT-01 (PATCH lên 18000000 -> remaining = 10500000, PARTIAL).
-- - SV230020: cố ý KHÔNG có bản ghi học phí để test 404 TUITION_NOT_FOUND.
-- - 01 bản ghi kỳ 2025-2 cho SV230001 minh họa lưu nhiều học kỳ.
-- Lưu ý: KHÔNG liệt kê remaining_amount và payment_status vì đây là cột GENERATED.
-- ----------------------------------------------------------------------------
INSERT INTO tuition_fees (student_id, semester_code, total_amount, paid_amount, updated_at) VALUES
-- Học kỳ 2026-1 (19 sinh viên: 7 PAID, 7 PARTIAL, 5 UNPAID)
('SV230001', '2026-1', 14000000, 14000000, '2026-11-30 01:00:00.000'), -- PAID
('SV230002', '2026-1', 15000000,  7500000, '2026-11-30 01:00:00.000'), -- PARTIAL (Bản ghi chính IT-01)
('SV230003', '2026-1', 15000000,        0, '2026-11-30 01:00:00.000'), -- UNPAID
('SV230004', '2026-1', 14500000, 14500000, '2026-11-30 01:00:00.000'), -- PAID
('SV230005', '2026-1', 14500000,  5000000, '2026-11-30 01:00:00.000'), -- PARTIAL
('SV230006', '2026-1', 13500000,        0, '2026-11-30 01:00:00.000'), -- UNPAID
('SV230007', '2026-1', 13500000, 13500000, '2026-11-30 01:00:00.000'), -- PAID
('SV230008', '2026-1', 16000000,  8000000, '2026-11-30 01:00:00.000'), -- PARTIAL
('SV230009', '2026-1', 16000000,        0, '2026-11-30 01:00:00.000'), -- UNPAID
('SV230010', '2026-1', 15500000, 15500000, '2026-11-30 01:00:00.000'), -- PAID
('SV230011', '2026-1', 15500000, 10000000, '2026-11-30 01:00:00.000'), -- PARTIAL
('SV230012', '2026-1', 14000000,        0, '2026-11-30 01:00:00.000'), -- UNPAID
('SV230013', '2026-1', 14000000, 14000000, '2026-11-30 01:00:00.000'), -- PAID
('SV230014', '2026-1', 15000000,  6000000, '2026-11-30 01:00:00.000'), -- PARTIAL
('SV230015', '2026-1', 16500000,        0, '2026-11-30 01:00:00.000'), -- UNPAID
('SV230016', '2026-1', 16500000, 16500000, '2026-11-30 01:00:00.000'), -- PAID
('SV230017', '2026-1', 14500000,  4500000, '2026-11-30 01:00:00.000'), -- PARTIAL
('SV230018', '2026-1', 14500000, 14500000, '2026-11-30 01:00:00.000'), -- PAID
('SV230019', '2026-1', 12000000,  3000000, '2026-11-30 01:00:00.000'), -- PARTIAL

-- Học kỳ 2025-2 (01 bản ghi cho SV230001 để minh họa đa học kỳ)
('SV230001', '2025-2', 13000000, 13000000, '2026-06-15 01:00:00.000'); -- PAID