# Báo cáo kiểm thử tự động SV3 — Data Federation

- Thời điểm chạy (UTC): `2026-12-04T17:35:10.888Z`
- Federation URL: `http://localhost:3004`
- Academic URL: `http://localhost:3001`
- Finance URL: `http://localhost:3002`
- Kết quả tổng hợp: **12/12 PASSED** (0 FAILED)

## Bảng tóm tắt kịch bản

| ID | Nhóm | Kịch bản kiểm thử | HTTP | Response (ms) | Kết quả |
|---|---|---|---|---|---|
| T0 | Health | Kiểm tra /health của Academic, Finance, Federation | 200 | 16 | PASS |
| T1-A | Normal | Hai nguồn bình thường — SV230002 (kỳ 2026-1) | 200 | 2 | PASS |
| T1-B | Normal | Hai nguồn bình thường — SV230001 (kỳ 2025-2) | 200 | 2 | PASS |
| T2-A | Missing/Invalid | Mã SV không tồn tại ở Academic (SV999999 -> HTTP 404) | 404 | 2 | PASS |
| T2-B | Missing/Invalid | Mã SV sai định dạng (sv230002 -> HTTP 400) | 400 | 0 | PASS |
| T2-C | Missing/Invalid | Có SV ở Academic nhưng thiếu khoản phí ở Finance (SV230020) | 200 | 2 | PASS |
| T3 | Freshness (0-Lag) | PATCH Finance SV230002 lên 18.000.000 và truy vấn lại Federation ngay lập tức | 200 | 2 | PASS |
| T4-LIVE | Outage & Recovery | Gián đoạn Finance DB thật (503) -> is_partial=true -> Khôi phục bình thường | 200 | 2 | PASS |
| T4-FINANCE-STOPPED | Outage (Simulated) | Finance tắt tiến trình (ECONNREFUSED) -> HTTP 200, is_partial=true, vẫn giữ thông tin SV | 200 | 3 | PASS |
| T4-TIMEOUT | Outage (Simulated) | Finance vượt ngưỡng timeout (2500ms) -> HTTP 200, is_partial=true, finance=TIMEOUT | 200 | 707 | PASS |
| T4-ACADEMIC-DOWN | Outage (Simulated) | Academic không phản hồi / DOWN -> HTTP 503, thông báo rõ Academic không khả dụng | 503 | 2 | PASS |
| T5-MISMATCH-GUARD | Validation | Chặn ghép dữ liệu khi Finance trả sai mã SV hoặc sai học kỳ | 200 | 2 | PASS |

## Chi tiết bằng chứng từng ca kiểm thử

### T0: Kiểm tra /health của Academic, Finance, Federation
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.651Z`
- HTTP Status: `200`
- Ghi chú: Cả 3 service đang UP, Federation không dùng cache hay bản sao.

```json
{
  "success": true,
  "data": {
    "service": "federation-service",
    "status": "UP",
    "strategy": "FEDERATION",
    "cache_enabled": false,
    "replica_storage": false,
    "source_timeout_ms": 2500,
    "sources": {
      "academic": "UP",
      "finance": "UP"
    },
    "timestamp": "2026-12-04T17:35:09.690Z"
  }
}
```

### T1-A: Hai nguồn bình thường — SV230002 (kỳ 2026-1)
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.696Z`
- HTTP Status: `200`

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230002",
  "semester_code": "2026-1",
  "student": {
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
  },
  "tuition": {
    "student_id": "SV230002",
    "semester_code": "2026-1",
    "total_amount": 15000000,
    "paid_amount": 7500000,
    "remaining_amount": 7500000,
    "payment_status": "PARTIAL",
    "currency": "VND",
    "updated_at": "2026-11-30T01:00:00.000Z",
    "source_updated_at": "2026-11-30T01:00:00.000Z"
  },
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:09.698Z",
  "last_synced_at": null,
  "response_time_ms": 2,
  "source_status": {
    "academic": "UP",
    "finance": "UP"
  },
  "source_latency_ms": {
    "academic": 2,
    "finance": 2
  },
  "is_partial": false,
  "warnings": [],
  "errors": []
}
```

### T1-B: Hai nguồn bình thường — SV230001 (kỳ 2025-2)
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.701Z`
- HTTP Status: `200`

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230001",
  "semester_code": "2025-2",
  "student": {
    "student_id": "SV230001",
    "full_name": "Nguyễn Văn An",
    "date_of_birth": "2005-01-15",
    "gender": "M",
    "email": "sv230001@demo.edu.vn",
    "faculty_id": 1,
    "faculty_code": "HTTT",
    "faculty_name": "Khoa Hệ thống thông tin",
    "class_name": "HTTT-K68A",
    "enrollment_year": 2023,
    "academic_status": "STUDYING",
    "updated_at": "2026-11-30T01:00:00.000Z"
  },
  "tuition": {
    "student_id": "SV230001",
    "semester_code": "2025-2",
    "total_amount": 13000000,
    "paid_amount": 13000000,
    "remaining_amount": 0,
    "payment_status": "PAID",
    "currency": "VND",
    "updated_at": "2026-06-15T01:00:00.000Z",
    "source_updated_at": "2026-06-15T01:00:00.000Z"
  },
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:09.702Z",
  "last_synced_at": null,
  "response_time_ms": 2,
  "source_status": {
    "academic": "UP",
    "finance": "UP"
  },
  "source_latency_ms": {
    "academic": 1,
    "finance": 1
  },
  "is_partial": false,
  "warnings": [],
  "errors": []
}
```

### T2-A: Mã SV không tồn tại ở Academic (SV999999 -> HTTP 404)
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.705Z`
- HTTP Status: `404`

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV999999",
  "semester_code": "2026-1",
  "student": null,
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:09.706Z",
  "last_synced_at": null,
  "response_time_ms": 2,
  "source_status": {
    "academic": "NOT_FOUND",
    "finance": "NOT_FOUND"
  },
  "source_latency_ms": {
    "academic": 2,
    "finance": 1
  },
  "is_partial": false,
  "warnings": [],
  "errors": [
    "Không tìm thấy sinh viên có mã SV999999 trong Academic API."
  ]
}
```

### T2-B: Mã SV sai định dạng (sv230002 -> HTTP 400)
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.709Z`
- HTTP Status: `400`

```json
{
  "strategy": "FEDERATION",
  "student_id": "sv230002",
  "semester_code": "2026-1",
  "student": null,
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:09.709Z",
  "last_synced_at": null,
  "response_time_ms": 0,
  "source_status": {
    "academic": "SKIPPED",
    "finance": "SKIPPED"
  },
  "source_latency_ms": {
    "academic": null,
    "finance": null
  },
  "is_partial": false,
  "warnings": [],
  "errors": [
    "Mã sinh viên không hợp lệ. Định dạng bắt buộc: SV kèm 6 chữ số (ví dụ: SV230002)."
  ]
}
```

### T2-C: Có SV ở Academic nhưng thiếu khoản phí ở Finance (SV230020)
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.710Z`
- HTTP Status: `200`

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230020",
  "semester_code": "2026-1",
  "student": {
    "student_id": "SV230020",
    "full_name": "Đinh Hải Đăng",
    "date_of_birth": "2004-06-18",
    "gender": "O",
    "email": "sv230020@demo.edu.vn",
    "faculty_id": 3,
    "faculty_code": "KHMT",
    "faculty_name": "Khoa Khoa học máy tính",
    "class_name": "KHMT-K67A",
    "enrollment_year": 2023,
    "academic_status": "GRADUATED",
    "updated_at": "2026-11-30T01:00:00.000Z"
  },
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:09.710Z",
  "last_synced_at": null,
  "response_time_ms": 2,
  "source_status": {
    "academic": "UP",
    "finance": "NOT_FOUND"
  },
  "source_latency_ms": {
    "academic": 1,
    "finance": 1
  },
  "is_partial": false,
  "warnings": [
    "Không tìm thấy khoản học phí của sinh viên SV230020 cho học kỳ 2026-1 ở Finance API."
  ],
  "errors": []
}
```

### T3: PATCH Finance SV230002 lên 18.000.000 và truy vấn lại Federation ngay lập tức
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.713Z`
- HTTP Status: `200`
- Ghi chú: source_updated_at khớp ngay với PATCH (2026-12-04T17:35:09.720Z), sau đó đã khôi phục 15.000.000 VND.

```json
{
  "patch_response": {
    "student_id": "SV230002",
    "semester_code": "2026-1",
    "total_amount": 18000000,
    "paid_amount": 7500000,
    "remaining_amount": 10500000,
    "payment_status": "PARTIAL",
    "currency": "VND",
    "updated_at": "2026-12-04T17:35:09.720Z"
  },
  "federation_immediately_after_patch": {
    "strategy": "FEDERATION",
    "student_id": "SV230002",
    "semester_code": "2026-1",
    "student": {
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
    },
    "tuition": {
      "student_id": "SV230002",
      "semester_code": "2026-1",
      "total_amount": 18000000,
      "paid_amount": 7500000,
      "remaining_amount": 10500000,
      "payment_status": "PARTIAL",
      "currency": "VND",
      "updated_at": "2026-12-04T17:35:09.720Z",
      "source_updated_at": "2026-12-04T17:35:09.720Z"
    },
    "fee_source": "Finance API (Truy vấn trực tiếp)",
    "queried_at": "2026-12-04T17:35:09.722Z",
    "last_synced_at": null,
    "response_time_ms": 2,
    "source_status": {
      "academic": "UP",
      "finance": "UP"
    },
    "source_latency_ms": {
      "academic": 1,
      "finance": 1
    },
    "is_partial": false,
    "warnings": [],
    "errors": []
  }
}
```

### T4-LIVE: Gián đoạn Finance DB thật (503) -> is_partial=true -> Khôi phục bình thường
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:09.728Z`
- HTTP Status: `200`
- Ghi chú: Đã test ngắt quyền finance_user (Finance trả 503), Federation trả is_partial=true và giữ nguyên SV230002; sau đó khôi phục và reset baseline.

```json
{
  "finance_health_during_outage": {
    "status": 503,
    "elapsedMs": 3,
    "body": {
      "success": false,
      "error": {
        "code": "DATABASE_UNAVAILABLE",
        "message": "Finance Database hiện không khả dụng."
      }
    }
  },
  "federation_during_outage": {
    "strategy": "FEDERATION",
    "student_id": "SV230002",
    "semester_code": "2026-1",
    "student": {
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
    },
    "tuition": null,
    "fee_source": "Finance API (Truy vấn trực tiếp)",
    "queried_at": "2026-12-04T17:35:09.858Z",
    "last_synced_at": null,
    "response_time_ms": 2,
    "source_status": {
      "academic": "UP",
      "finance": "DOWN"
    },
    "source_latency_ms": {
      "academic": 2,
      "finance": 2
    },
    "is_partial": true,
    "warnings": [
      "Chỉ hiển thị thông tin sinh viên từ Academic API; dữ liệu học phí không có sẵn do Finance API gián đoạn."
    ],
    "errors": [
      "Không thể lấy thông tin học phí do Finance API không khả dụng."
    ]
  },
  "federation_after_recovery": {
    "strategy": "FEDERATION",
    "student_id": "SV230002",
    "semester_code": "2026-1",
    "student": {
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
    },
    "tuition": {
      "student_id": "SV230002",
      "semester_code": "2026-1",
      "total_amount": 15000000,
      "paid_amount": 7500000,
      "remaining_amount": 7500000,
      "payment_status": "PARTIAL",
      "currency": "VND",
      "updated_at": "2026-11-30T01:00:00.000Z",
      "source_updated_at": "2026-11-30T01:00:00.000Z"
    },
    "fee_source": "Finance API (Truy vấn trực tiếp)",
    "queried_at": "2026-12-04T17:35:10.006Z",
    "last_synced_at": null,
    "response_time_ms": 2,
    "source_status": {
      "academic": "UP",
      "finance": "UP"
    },
    "source_latency_ms": {
      "academic": 1,
      "finance": 1
    },
    "is_partial": false,
    "warnings": [],
    "errors": []
  }
}
```

### T4-FINANCE-STOPPED: Finance tắt tiến trình (ECONNREFUSED) -> HTTP 200, is_partial=true, vẫn giữ thông tin SV
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:10.145Z`
- HTTP Status: `200`
- Ghi chú: Academic thật (3001) + cổng Finance đã đóng (ECONNREFUSED).

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230002",
  "semester_code": "2026-1",
  "student": {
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
  },
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:10.153Z",
  "last_synced_at": null,
  "response_time_ms": 3,
  "source_status": {
    "academic": "UP",
    "finance": "DOWN"
  },
  "source_latency_ms": {
    "academic": 3,
    "finance": 2
  },
  "is_partial": true,
  "warnings": [
    "Chỉ hiển thị thông tin sinh viên từ Academic API; dữ liệu học phí không có sẵn do Finance API gián đoạn."
  ],
  "errors": [
    "Không thể lấy thông tin học phí do Finance API không khả dụng."
  ]
}
```

### T4-TIMEOUT: Finance vượt ngưỡng timeout (2500ms) -> HTTP 200, is_partial=true, finance=TIMEOUT
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:10.159Z`
- HTTP Status: `200`
- Ghi chú: Academic thật (3001) + Finance giả lập treo; Federation ngắt sau 700ms và trả kết quả không đầy đủ.

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230002",
  "semester_code": "2026-1",
  "student": {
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
  },
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:10.164Z",
  "last_synced_at": null,
  "response_time_ms": 707,
  "source_status": {
    "academic": "UP",
    "finance": "TIMEOUT"
  },
  "source_latency_ms": {
    "academic": 2,
    "finance": 707
  },
  "is_partial": true,
  "warnings": [
    "Chỉ hiển thị thông tin sinh viên từ Academic API; dữ liệu học phí không có sẵn do Finance API gián đoạn."
  ],
  "errors": [
    "Không thể lấy thông tin học phí do Finance API không khả dụng (quá thời gian chờ 700ms)."
  ]
}
```

### T4-ACADEMIC-DOWN: Academic không phản hồi / DOWN -> HTTP 503, thông báo rõ Academic không khả dụng
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:10.874Z`
- HTTP Status: `503`

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230002",
  "semester_code": "2026-1",
  "student": null,
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:10.878Z",
  "last_synced_at": null,
  "response_time_ms": 2,
  "source_status": {
    "academic": "DOWN",
    "finance": "UP"
  },
  "source_latency_ms": {
    "academic": 1,
    "finance": 2
  },
  "is_partial": false,
  "warnings": [],
  "errors": [
    "Không thể lấy hồ sơ sinh viên do Academic API không khả dụng."
  ]
}
```

### T5-MISMATCH-GUARD: Chặn ghép dữ liệu khi Finance trả sai mã SV hoặc sai học kỳ
- Trạng thái: **PASS**
- Thời điểm ghi nhận: `2026-12-04T17:35:10.881Z`
- HTTP Status: `200`
- Ghi chú: Academic thật (SV230002) + Finance giả lập trả nhầm SV230001/2025-2; Federation từ chối ghép.

```json
{
  "strategy": "FEDERATION",
  "student_id": "SV230002",
  "semester_code": "2026-1",
  "student": {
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
  },
  "tuition": null,
  "fee_source": "Finance API (Truy vấn trực tiếp)",
  "queried_at": "2026-12-04T17:35:10.885Z",
  "last_synced_at": null,
  "response_time_ms": 2,
  "source_status": {
    "academic": "UP",
    "finance": "DOWN"
  },
  "source_latency_ms": {
    "academic": 2,
    "finance": 2
  },
  "is_partial": true,
  "warnings": [
    "Chỉ hiển thị thông tin sinh viên từ Academic API; bỏ qua dữ liệu học phí không khớp từ Finance API."
  ],
  "errors": [
    "Dữ liệu học phí trả về từ Finance API không khớp mã sinh viên SV230002 hoặc học kỳ 2026-1."
  ]
}
```
