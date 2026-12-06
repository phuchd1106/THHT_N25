-- ============================================================================
-- File: database/01_academic_db.sql
-- Mục đích: Khởi tạo Academic Database, bảng faculties, bảng students,
--           tài khoản phân quyền academic_user và dữ liệu giả lập (3 khoa, 20 SV).
-- Yêu cầu: MySQL 8.0.16 trở lên (để thực thi CHECK constraint).
-- Quy ước: Charset utf8mb4, múi giờ UTC (+00:00), không dùng dữ liệu thật.
-- ============================================================================

-- Đồng bộ phiên làm việc sang UTC để mọi giá trị DATETIME(3) đều nhất quán
SET time_zone = '+00:00';
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS academic_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE academic_db;

-- Xóa bảng con (students) trước bảng cha (faculties) để chạy lại script không lỗi FK
DROP TABLE IF EXISTS students;
DROP TABLE IF EXISTS faculties;

-- ----------------------------------------------------------------------------
-- Bảng 1: faculties (Danh mục khoa)
-- ----------------------------------------------------------------------------
CREATE TABLE faculties (
  faculty_id INT NOT NULL AUTO_INCREMENT,
  faculty_code VARCHAR(20) NOT NULL,
  faculty_name VARCHAR(100) NOT NULL,
  PRIMARY KEY (faculty_id),
  UNIQUE KEY uq_faculties_code (faculty_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Bảng 2: students (Hồ sơ sinh viên - Nguồn có thẩm quyền về thông tin học vụ)
-- ----------------------------------------------------------------------------
CREATE TABLE students (
  -- Khóa chính đồng thời là khóa liên kết logic với finance_db (không có FK chéo DB)
  student_id CHAR(8) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  -- Kiểu DATE lưu thuần ngày sinh YYYY-MM-DD, tránh sai lệch múi giờ
  date_of_birth DATE NOT NULL,
  gender ENUM('M', 'F', 'O') NOT NULL,
  email VARCHAR(100) NOT NULL,
  faculty_id INT NOT NULL,
  class_name VARCHAR(30) NOT NULL,
  enrollment_year SMALLINT UNSIGNED NOT NULL,
  academic_status ENUM('STUDYING', 'SUSPENDED', 'GRADUATED') NOT NULL DEFAULT 'STUDYING',
  -- Lưu mốc cập nhật theo UTC độ chính xác mili-giây
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (student_id),
  UNIQUE KEY uq_students_email (email),
  INDEX idx_students_faculty_id (faculty_id),

  CONSTRAINT fk_students_faculty
    FOREIGN KEY (faculty_id) REFERENCES faculties (faculty_id)
    ON UPDATE RESTRICT
    ON DELETE RESTRICT,

  -- Tham số 'c' trong REGEXP_LIKE ép so khớp phân biệt chữ HOA/thường (chỉ nhận SV + 6 số)
  CONSTRAINT chk_students_student_id_format
    CHECK (REGEXP_LIKE(student_id, '^SV[0-9]{6}$', 'c')),

  CONSTRAINT chk_students_enrollment_year
    CHECK (enrollment_year BETWEEN 2000 AND 2100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Phân quyền tài khoản riêng cho Academic API
-- Tạo cho cả 'localhost' và '127.0.0.1' để tương thích tốt trên Windows 11
-- ----------------------------------------------------------------------------
CREATE USER IF NOT EXISTS 'academic_user'@'localhost' IDENTIFIED BY 'academic_pass_123';
CREATE USER IF NOT EXISTS 'academic_user'@'127.0.0.1' IDENTIFIED BY 'academic_pass_123';

-- Academic API chỉ cần quyền đọc trên đúng 2 bảng thuộc academic_db
GRANT SELECT ON academic_db.faculties TO 'academic_user'@'localhost';
GRANT SELECT ON academic_db.students  TO 'academic_user'@'localhost';
GRANT SELECT ON academic_db.faculties TO 'academic_user'@'127.0.0.1';
GRANT SELECT ON academic_db.students  TO 'academic_user'@'127.0.0.1';
FLUSH PRIVILEGES;

-- ----------------------------------------------------------------------------
-- Nạp dữ liệu mẫu: 3 khoa
-- ----------------------------------------------------------------------------
INSERT INTO faculties (faculty_id, faculty_code, faculty_name) VALUES
(1, 'HTTT', 'Khoa Hệ thống thông tin'),
(2, 'CNTT', 'Khoa Công nghệ thông tin'),
(3, 'KHMT', 'Khoa Khoa học máy tính');

-- ----------------------------------------------------------------------------
-- Nạp dữ liệu mẫu: 20 sinh viên giả lập (SV230001 - SV230020)
-- Lưu ý: SV230020 (GRADUATED) cố ý không có bản ghi học phí trong finance_db
-- ----------------------------------------------------------------------------
INSERT INTO students (
  student_id, full_name, date_of_birth, gender, email,
  faculty_id, class_name, enrollment_year, academic_status, updated_at
) VALUES
('SV230001', 'Nguyễn Văn An',     '2005-01-15', 'M', 'sv230001@demo.edu.vn', 1, 'HTTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230002', 'Trần Thị Bình',     '2005-03-22', 'F', 'sv230002@demo.edu.vn', 1, 'HTTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230003', 'Lê Minh Cường',     '2005-05-10', 'M', 'sv230003@demo.edu.vn', 1, 'HTTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230004', 'Phạm Thu Dung',     '2005-07-04', 'F', 'sv230004@demo.edu.vn', 1, 'HTTT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230005', 'Hoàng Quốc Đạt',    '2005-08-19', 'M', 'sv230005@demo.edu.vn', 1, 'HTTT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230006', 'Vũ Hải Yến',        '2005-02-28', 'F', 'sv230006@demo.edu.vn', 1, 'HTTT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230007', 'Đặng Tuấn Kiệt',    '2005-09-12', 'M', 'sv230007@demo.edu.vn', 1, 'HTTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230008', 'Bùi Ngọc Lan',      '2005-04-08', 'F', 'sv230008@demo.edu.vn', 2, 'CNTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230009', 'Đỗ Quang Minh',     '2005-11-25', 'M', 'sv230009@demo.edu.vn', 2, 'CNTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230010', 'Ngô Thanh Nga',     '2005-06-17', 'F', 'sv230010@demo.edu.vn', 2, 'CNTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230011', 'Lý Gia Phúc',       '2005-10-03', 'M', 'sv230011@demo.edu.vn', 2, 'CNTT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230012', 'Trương Mỹ Quyên',   '2005-12-09', 'F', 'sv230012@demo.edu.vn', 2, 'CNTT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230013', 'Phan Anh Quân',     '2005-03-30', 'M', 'sv230013@demo.edu.vn', 2, 'CNTT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230014', 'Võ Bảo Trâm',       '2005-07-21', 'O', 'sv230014@demo.edu.vn', 2, 'CNTT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230015', 'Dương Thành Trung', '2005-01-29', 'M', 'sv230015@demo.edu.vn', 3, 'KHMT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230016', 'Nguyễn Khánh Vy',   '2005-05-14', 'F', 'sv230016@demo.edu.vn', 3, 'KHMT-K68A', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230017', 'Tạ Hữu Hoàng',      '2005-08-06', 'M', 'sv230017@demo.edu.vn', 3, 'KHMT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230018', 'Lâm Thảo Nhi',      '2005-09-27', 'F', 'sv230018@demo.edu.vn', 3, 'KHMT-K68B', 2023, 'STUDYING',  '2026-11-30 01:00:00.000'),
('SV230019', 'Chu Đức Thịnh',     '2005-11-11', 'M', 'sv230019@demo.edu.vn', 3, 'KHMT-K68B', 2023, 'SUSPENDED', '2026-11-30 01:00:00.000'),
('SV230020', 'Đinh Hải Đăng',     '2004-06-18', 'O', 'sv230020@demo.edu.vn', 3, 'KHMT-K67A', 2023, 'GRADUATED', '2026-11-30 01:00:00.000');