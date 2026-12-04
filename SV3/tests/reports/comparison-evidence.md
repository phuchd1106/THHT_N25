# Bằng chứng đo kiểm thực tế SV2 (Replication) vs SV3 (Federation)

- Thời điểm chạy (UTC): `2026-12-04T12:03:56.553Z`
- SV2 Replication API: `http://127.0.0.1:3003`
- SV3 Federation API: `http://localhost:3004`
- Trạng thái tổng hợp: **8/8 PASS**

## 1. Số liệu đo được từ SV2 (`reporting_db`) & SV3

- **Số bản ghi bản sao (kỳ 2026-1):** 19 bản ghi (từ 19 bản ghi học phí của 20 sinh viên; `SV230020` không có phí)
- **Dung lượng ước tính bảng `tuition_replica`:** `data_bytes = 16384 B`, `index_bytes = 0 B` (tổng `16384 bytes` ≈ 16.0 KB)
- **Thời gian Full Sync ban đầu:** 8.58 ms
- **Thời gian Incremental Sync (IT-01):** 5.09 ms (`updated = 1`)
- **Độ trễ cập nhật -> bản sao đo được sau Incremental Sync:** 17 ms

## 2. Kết quả từng bước đối chiếu thực nghiệm

| Bước | Kịch bản | Kết quả SV2 (Replication) | Kết quả SV3 (Federation) |
|---|---|---|---|
| 1 | Baseline SV230002 | 15.000.000 VND (5.49 ms) | 15.000.000 VND (18.47 ms) |
| 2 | Ngay sau PATCH SV230002 -> 18.000.000 | **15.000.000 VND (bản sao cũ)** (4.3 ms) | **18.000.000 VND (dữ liệu mới ngay)** (3.54 ms) |
| 3 | Sau khi SV2 chạy Incremental Sync | 18.000.000 VND (3.1 ms) | 18.000.000 VND |
| 4 | Khi Finance DB gián đoạn (503) | **HTTP 200 — vẫn trả đủ 15.000.000 VND** (4.25 ms); Sync lỗi HTTP 503 | **HTTP 200 — `is_partial: true`, giữ SV, `tuition: null`** (2.97 ms) |
| 5 | Thiếu học phí (SV230020) | HTTP 200 (`tuition_status: no_tuition`) | HTTP 200 (`finance: NOT_FOUND`, `tuition: null`) |

## 3. Dữ liệu JSON thô đối chiếu IT-01 & Outage

```json
{
  "sv2_metrics": {
    "semester_code": "2026-1",
    "replica_records": 19,
    "measured_at": "2026-12-04T12:03:56.043Z",
    "last_sync_at": "2026-12-04T12:03:56.030Z",
    "checkpoint_at": "2026-11-30T01:00:00.000Z",
    "storage_scope": "tuition_replica_all_semesters",
    "estimated_data_bytes": 16384,
    "estimated_index_bytes": 0
  },
  "it01_before_sync": {
    "sv2_replication": {
      "method": "replication",
      "student": {
        "student_id": "SV230002",
        "full_name": "Trần Thị Bình",
        "class_name": "HTTT-K68A",
        "academic_status": "STUDYING",
        "faculty_name": "Khoa Hệ thống thông tin"
      },
      "semester_code": "2026-1",
      "tuition_source": "reporting_db",
      "tuition_status": "available",
      "tuition": {
        "student_id": "SV230002",
        "semester_code": "2026-1",
        "total_amount": 15000000,
        "paid_amount": 7500000,
        "remaining_amount": 7500000,
        "payment_status": "PARTIAL",
        "currency": "VND",
        "updated_at": "2026-11-30T01:00:00.000Z",
        "replicated_at": "2026-12-04T11:43:13.821Z",
        "update_to_replication_ms": 384193821
      },
      "queried_at": "2026-12-04T12:03:56.087Z",
      "last_sync_at": "2026-12-04T12:03:56.030Z"
    },
    "sv3_federation": {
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
        "updated_at": "2026-12-04T12:03:56.081Z",
        "source_updated_at": "2026-12-04T12:03:56.081Z"
      },
      "fee_source": "Finance API (Truy vấn trực tiếp)",
      "queried_at": "2026-12-04T12:03:56.089Z",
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
  },
  "it01_after_incremental_sync": {
    "sync_summary": {
      "semester_code": "2026-1",
      "mode": "incremental",
      "started_at": "2026-12-04T12:03:56.094Z",
      "pages": 1,
      "received": 19,
      "inserted": 0,
      "updated": 1,
      "unchanged": 18,
      "deleted": 0,
      "updated_since": "2026-11-30T00:59:00.000Z",
      "finished_at": "2026-12-04T12:03:56.099Z",
      "duration_ms": 5.09,
      "checkpoint_at": "2026-12-04T12:03:56.081Z",
      "status": "success"
    },
    "sv2_replication": {
      "method": "replication",
      "student": {
        "student_id": "SV230002",
        "full_name": "Trần Thị Bình",
        "class_name": "HTTT-K68A",
        "academic_status": "STUDYING",
        "faculty_name": "Khoa Hệ thống thông tin"
      },
      "semester_code": "2026-1",
      "tuition_source": "reporting_db",
      "tuition_status": "available",
      "tuition": {
        "student_id": "SV230002",
        "semester_code": "2026-1",
        "total_amount": 18000000,
        "paid_amount": 7500000,
        "remaining_amount": 10500000,
        "payment_status": "PARTIAL",
        "currency": "VND",
        "updated_at": "2026-12-04T12:03:56.081Z",
        "replicated_at": "2026-12-04T12:03:56.098Z",
        "update_to_replication_ms": 17
      },
      "queried_at": "2026-12-04T12:03:56.104Z",
      "last_sync_at": "2026-12-04T12:03:56.099Z"
    }
  },
  "finance_outage_503": {
    "sv2_read_from_replica": {
      "method": "replication",
      "student": {
        "student_id": "SV230002",
        "full_name": "Trần Thị Bình",
        "class_name": "HTTT-K68A",
        "academic_status": "STUDYING",
        "faculty_name": "Khoa Hệ thống thông tin"
      },
      "semester_code": "2026-1",
      "tuition_source": "reporting_db",
      "tuition_status": "available",
      "tuition": {
        "student_id": "SV230002",
        "semester_code": "2026-1",
        "total_amount": 15000000,
        "paid_amount": 7500000,
        "remaining_amount": 7500000,
        "payment_status": "PARTIAL",
        "currency": "VND",
        "updated_at": "2026-11-30T01:00:00.000Z",
        "replicated_at": "2026-12-04T12:03:56.262Z",
        "update_to_replication_ms": 385436262
      },
      "queried_at": "2026-12-04T12:03:56.402Z",
      "last_sync_at": "2026-12-04T12:03:56.263Z"
    },
    "sv2_sync_attempt": {
      "status": 503,
      "body": {
        "success": false,
        "error": {
          "code": "SOURCE_UNAVAILABLE",
          "message": "Dịch vụ nguồn không khả dụng.",
          "source": "finance"
        }
      }
    },
    "sv3_federation_partial": {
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
      "queried_at": "2026-12-04T12:03:56.403Z",
      "last_synced_at": null,
      "response_time_ms": 2,
      "source_status": {
        "academic": "UP",
        "finance": "DOWN"
      },
      "source_latency_ms": {
        "academic": 1,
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
  }
}
```