# API Contract SV1 — Source Systems

Tài liệu bàn giao cho SV2 (Data Replication) và SV3 (Data Federation). Hai API là hai nguồn độc lập; SV1 không thực hiện join xuyên database.

## 1. Kiến trúc và quy ước chung

| Nguồn | Base URL | Database | Quyền / dữ liệu có thẩm quyền |
|---|---|---|---|
| Academic API | `http://localhost:3001` | `academic_db` | Khoa và hồ sơ học vụ; API chỉ đọc |
| Finance API | `http://localhost:3002` | `finance_db` | Học phí theo sinh viên, học kỳ; không lưu tên hay trạng thái học vụ |

Hai DB không có khóa ngoại chéo. `student_id` là khóa liên kết logic, định dạng phân biệt hoa/thường `SV` + đúng 6 chữ số. Dữ liệu thời gian trả về là ISO 8601 UTC, hậu tố `Z`, 3 chữ số mili giây. `date_of_birth` là ngày thuần `YYYY-MM-DD`. Tiền VND trả dưới dạng JSON number nguyên, không phải chuỗi thập phân.

Phản hồi thành công dùng envelope `{ "success": true, "data": ... }`; phản hồi lỗi dùng `{ "success": false, "error": { "code": "...", "message": "..." } }`. Tất cả endpoint hiện trả 200 khi thành công.

## 2. Academic API — 3 endpoint

### 2.1 Health

- **GET** `/health`
- Không có tham số.
- Kiểm tra truy vấn được bảng `students` trong `academic_db`.
- Ví dụ 200:

```json
{
  "success": true,
  "data": {
    "service": "academic-api",
    "status": "UP",
    "database": "CONNECTED",
    "timestamp": "2026-11-30T01:00:00.000Z"
  }
}
```

### 2.2 Danh sách sinh viên

- **GET** `/api/academic/students`
- Query tùy chọn: `page` (mặc định 1), `page_size` (mặc định 10, tối đa 100); mỗi giá trị phải là một chuỗi số nguyên dương duy nhất. Từ chối query không được hỗ trợ, tham số lặp, số 0/âm/thập phân và offset không an toàn.
- Sắp xếp `student_id` tăng dần; tổng hiện có 20 sinh viên.
- Ví dụ 200 (rút gọn một item):

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "student_id": "SV230002",
        "full_name": "Trần Thị Bình",
        "date_of_birth": "2005-03-22",
        "gender": "F",
        "email": "sv230002@demo.edu.vn",
        "faculty_id": 1,
        "faculty_code": "HTTT",
        "faculty_name": "Khoa Hệ thống thông tin",
        "class_name": "HTTT-K68A",
        "enrollment_year": 2023,
        "academic_status": "STUDYING",
        "updated_at": "2026-11-30T01:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "page_size": 10,
      "total_items": 20,
      "total_pages": 2
    }
  }
}
```

### 2.3 Chi tiết sinh viên

- **GET** `/api/academic/students/:student_id`
- Path `student_id`: phải đúng `^SV\\d{6}$`, phân biệt hoa/thường.
- Không có query được hỗ trợ.
- Ví dụ 200: `data` là một object hồ sơ cùng các trường như item trong mục 2.2. Với `SV230002`, `full_name` là `Trần Thị Bình`, `date_of_birth` là `2005-03-22`; với `SV230020`, `academic_status` là `GRADUATED`.

## 3. Finance API — 4 endpoint

### 3.1 Health

- **GET** `/health`
- Không có tham số; truy vấn bảng `tuition_fees` trong `finance_db`.
- Ví dụ 200 có cấu trúc `success` và `data` gồm `service: "finance-api"`, `status: "UP"`, `database: "CONNECTED"`, `timestamp` ISO UTC.

### 3.2 Học phí của một sinh viên

- **GET** `/api/finance/students/:student_id/tuition`
- Path `student_id`: `SV` + 6 chữ số, phân biệt hoa/thường.
- Query tùy chọn: `semester`, mặc định `2026-1`, hợp lệ theo `YYYY-[1-3]`. Query khác bị từ chối.
- Một học phí thành công có **đúng 8 trường**:
  `student_id`, `semester_code`, `total_amount`, `paid_amount`, `remaining_amount`, `payment_status`, `currency`, `updated_at`.
- Ví dụ 200 (SV230002, học kỳ mặc định):

```json
{
  "success": true,
  "data": {
    "student_id": "SV230002",
    "semester_code": "2026-1",
    "total_amount": 15000000,
    "paid_amount": 7500000,
    "remaining_amount": 7500000,
    "payment_status": "PARTIAL",
    "currency": "VND",
    "updated_at": "2026-11-30T01:00:00.000Z"
  }
}
```

`payment_status` do database sinh: `UNPAID`, `PARTIAL` hoặc `PAID`; API không trả trạng thái `NO_FEE`. Sinh viên không có bản ghi học phí nhận 404, không tạo bản ghi tổng hợp giả.

### 3.3 Danh sách học phí / đồng bộ tăng dần

- **GET** `/api/finance/tuitions`
- Query tùy chọn: `page` mặc định 1, `page_size` mặc định 10, tối đa 100; `semester` mặc định `2026-1`, đúng `YYYY-[1-3]`; `updated_since` là ISO 8601 có timezone tường minh `Z` hoặc `±HH:MM`. Từ chối query lạ, giá trị lặp/sai định dạng và thời điểm không tồn tại.
- Lọc thời gian là nghiêm ngặt: `updated_at > updated_since`. Kết quả được sắp `student_id` tăng dần và trả với pagination cùng cấu trúc như Academic.
- Ví dụ 200 (các trường của từng phần tử tương tự mục 3.2):

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "student_id": "SV230001",
        "semester_code": "2026-1",
        "total_amount": 14000000,
        "paid_amount": 14000000,
        "remaining_amount": 0,
        "payment_status": "PAID",
        "currency": "VND",
        "updated_at": "2026-11-30T01:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "page_size": 1,
      "total_items": 19,
      "total_pages": 19
    }
  }
}
```

### 3.4 Cập nhật học phí

- **PATCH** `/api/finance/students/:student_id/tuition`
- Query tùy chọn duy nhất: `semester` (mặc định `2026-1`, đúng `YYYY-[1-3]`).
- JSON body là object không rỗng chỉ gồm `total_amount` và/hoặc `paid_amount`; giá trị là JSON number nguyên an toàn, không âm, không vượt `10^12`. `total_amount` cuối cùng phải dương; `paid_amount` cuối cùng phải từ 0 đến `total_amount`. Không chấp nhận `remaining_amount`, `payment_status` hay trường khác.
- Thành công trả một object học phí theo đúng 8 trường ở mục 3.2. `remaining_amount` và `payment_status` do DB tự sinh. PATCH không đổi dữ liệu sẽ giữ nguyên `updated_at`; PATCH có thay đổi cập nhật `updated_at` theo UTC.
- Ví dụ body: `{"total_amount":18000000}`. Với dữ liệu ban đầu của SV230002 (đã đóng 7.500.000), kết quả gồm `remaining_amount: 10500000`, `payment_status: "PARTIAL"`.

## 4. Mã lỗi HTTP

| HTTP | `error.code` | Khi nào |
|---|---|---|
| 400 | `INVALID_STUDENT_ID` | `student_id` sai định dạng |
| 400 | `INVALID_REQUEST` | Query, pagination, body, giá trị học kỳ / thời gian sai hoặc JSON sai cú pháp |
| 404 | `STUDENT_NOT_FOUND` | Mã sinh viên hợp lệ nhưng không có trong Academic |
| 404 | `TUITION_NOT_FOUND` | Không có bản ghi cho sinh viên và học kỳ yêu cầu |
| 404 | `INVALID_REQUEST` | Endpoint hoặc method không tồn tại |
| 503 | `DATABASE_UNAVAILABLE` | DB, kết nối hoặc quyền truy cập DB/bảng không khả dụng |
| 500 | `INTERNAL_ERROR` | Lỗi hệ thống nội bộ khác; response không tiết lộ SQL hoặc stack trace |

Response lỗi có dạng:

```json
{
  "success": false,
  "error": {
    "code": "TUITION_NOT_FOUND",
    "message": "Không tìm thấy học phí..."
  }
}
```

## 5. Tích hợp cho SV2 — Data Replication

1. Full sync theo trang từ `GET /api/finance/tuitions?semester=2026-1&page=1&page_size=100`; lặp trang đến `pagination.total_pages`, upsert theo khóa logic `(student_id, semester_code)`. Đây là 19 khoản học phí, không phải 20 hồ sơ sinh viên.
2. Lưu checkpoint UTC thành công gần nhất. Incremental sync bằng `GET /api/finance/tuitions?semester=2026-1&updated_since=<ISO-8601-UTC>&page=1&page_size=100`; API chỉ trả bản ghi có `updated_at` **lớn hơn** mốc đó. Lặp mọi trang trước khi dịch checkpoint.
3. Có thể dùng `2026-11-30T01:00:00.000Z` làm baseline dữ liệu mẫu. Sau thay đổi học phí SV230002, incremental sync trả bản ghi này. Bản ghi no-op không đổi mốc nên không xuất hiện trong bộ lọc `>` đó.
4. Nên có chiến lược đồng bộ lặp an toàn/upsert và xử lý cửa sổ thời gian trùng ở phía đích để tránh bỏ sót khi checkpoint cùng thời điểm cập nhật.

## 6. Tích hợp cho SV3 — Data Federation

- Gọi Academic `GET /api/academic/students/:student_id` và Finance `GET /api/finance/students/:student_id/tuition?semester=2026-1` độc lập; ghép client-side theo `student_id`. Không giả định hai dịch vụ cùng transaction hay cùng trạng thái khả dụng.
- Với `SV230020`, Academic trả hồ sơ `GRADUATED`, Finance trả 404 `TUITION_NOT_FOUND`. Biểu diễn học phí không có sẵn như trạng thái thiếu dữ liệu phía ứng dụng; Finance không trả `NO_FEE`.
- Kịch bản IT-01: PATCH Finance cho `SV230002` body `{"total_amount":18000000}`. `paid_amount` giữ 7.500.000, tổng còn lại thành 10.500.000 và trạng thái `PARTIAL`; Academic vẫn trả cùng hồ sơ vì đây là nguồn riêng.
- Kịch bản Finance tạm ngừng: thiếu quyền truy cập bảng hoặc DB không khả dụng làm Finance trả 503 `DATABASE_UNAVAILABLE`. Academic vẫn có thể trả 200 do chỉ kết nối `academic_db`. Ứng dụng federation cần hiển thị rõ thành phần Finance tạm thời không khả dụng, không diễn giải 503 thành “không có học phí”.
