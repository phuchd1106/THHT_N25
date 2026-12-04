# API Contract — Federation Service (SV3) & Hợp đồng JSON thống nhất (SV2 / SV3)

Tài liệu mô tả giao diện lập trình ứng dụng của `federation-service` (port mặc định `3004`) và cấu trúc JSON đầu ra thống nhất để đặt cạnh dịch vụ Replication (SV2) trên màn hình so sánh `comparison-ui`.

## 1. Cấu hình mặc định & Quy ước chung

| Thành phần | Giá trị mặc định | Ghi chú |
|---|---|---|
| Base URL (`federation-service`) | `http://localhost:3004` | Cấu hình qua `PORT` trong `.env` |
| Academic API (SV1) | `http://localhost:3001` | Nguồn hồ sơ sinh viên (chỉ đọc) |
| Finance API (SV1) | `http://localhost:3002` | Nguồn học phí theo học kỳ |
| Timeout mỗi nguồn (`SOURCE_TIMEOUT_MS`) | `2500` ms | Ngưỡng ngắn (2000–3000 ms) để fail-fast |
| Chính sách cache & lưu trữ | Không cache, không DB riêng | Header `Cache-Control: no-store` |
| Chuẩn thời gian | ISO 8601 UTC (`...Z`, 3 chữ số ms) | Theo quy ước thống nhất từ SV1 |

---

## 2. Endpoints của `federation-service`

### 2.1 Kiểm tra tình trạng dịch vụ

- **GET** `/health`
- Luôn trả HTTP `200` khi `federation-service` đang hoạt động, kèm kết quả kiểm tra nhanh tình trạng kết nối tới hai nguồn Academic và Finance.

Ví dụ phản hồi `200 OK`:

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
    "timestamp": "2026-12-04T10:05:00.649Z"
  }
}
```

### 2.2 Truy vấn tổng hợp sinh viên & học phí (F01, F02, F03)

- **GET** `/api/federation/students/:studentId`
- Path parameter:
  - `studentId`: bắt buộc khớp `^SV\d{6}$` (phân biệt chữ HOA/thường, ví dụ `SV230002`).
- Query parameter tùy chọn:
  - `semester`: định dạng `^\d{4}-[1-3]$`, mặc định `2026-1`. Tham số khác bị từ chối với HTTP `400`.
- Cơ chế xử lý:
  - Tại thời điểm nhận request, gọi song song `GET /api/academic/students/:studentId` và `GET /api/finance/students/:studentId/tuition?semester=...` bằng `Promise.all` với timeout độc lập cho từng nguồn.
  - Ghép dữ liệu phía tầng dịch vụ theo `student_id`, tuyệt đối không lưu cache hay bản sao.

---

## 3. Hợp đồng JSON đầu ra thống nhất (SV2 & SV3)

Cấu trúc JSON dưới đây dùng chung cho cả cột **Data Replication (SV2)** và **Data Federation (SV3)** trên giao diện đối chiếu:

| Trường | Kiểu | Ý nghĩa | Giá trị bên Federation (SV3) | Giá trị bên Replication (SV2 — `integration-service`) |
|---|---|---|---|---|
| `strategy` / `method` | `string` | Chiến lược tích hợp | `strategy: "FEDERATION"` | `method: "replication"` (adapter UI ánh xạ -> `"REPLICATION"`) |
| `student_id` | `string` | Mã sinh viên truy vấn | Khớp path param | Suy ra từ `student.student_id` |
| `semester_code` | `string` | Học kỳ truy vấn | Mặc định `"2026-1"` | Mặc định `"2026-1"` |
| `student` | `object \| null` | Hồ sơ sinh viên từ Academic | Đủ 12 trường từ SV1 Academic | `student_id`, `full_name`, `class_name`, `academic_status`, `faculty_name` |
| `tuition` | `object \| null` | Khoản học phí tại học kỳ | Map từ 8 trường SV1 Finance + `source_updated_at` | Đọc từ `reporting_db.tuition_replica` + `replicated_at`, `update_to_replication_ms` |
| `fee_source` / `tuition_source` | `string` | Mô tả nguồn cung cấp học phí | `fee_source: "Finance API (Truy vấn trực tiếp)"` | `tuition_source: "reporting_db"` |
| `queried_at` | `string` | Thời điểm nhận yêu cầu truy vấn | ISO 8601 UTC | ISO 8601 UTC |
| `last_synced_at` / `last_sync_at` | `string \| null` | Thời điểm đồng bộ bản sao gần nhất | `last_synced_at: null` (không có đồng bộ) | `last_sync_at`: ISO 8601 UTC từ `replication_state` |
| `response_time_ms` | `number` | Thời gian phản hồi tổng hợp (ms) | Đo thực tế lúc gọi 2 nguồn | Đo ở tầng client/proxy trên `comparison-ui` |
| `source_status` / `tuition_status` | `object` / `string` | Trạng thái nguồn / bản sao | `{ academic, finance }` (`UP\|NOT_FOUND\|DOWN\|TIMEOUT\|SKIPPED`) | `tuition_status`: `"available"` hoặc `"no_tuition"` |
| `source_latency_ms` | `object` | `{ academic, finance }` (tùy chọn) | Thời gian gọi từng API nguồn (ms) | Tùy chọn |
| `is_partial` | `boolean` | Cờ kết quả không đầy đủ do sự cố nguồn | `true` khi Finance `DOWN/TIMEOUT` | `false` khi đọc từ bản sao |
| `warnings` | `string[]` | Cảnh báo nghiệp vụ (tiếng Việt) | Ví dụ thiếu khoản phí (`SV230020`) | Tự sinh ở adapter nếu `tuition_status: "no_tuition"` |
| `errors` | `string[]` | Thông báo lỗi rõ ràng (tiếng Việt) | Ví dụ Finance/Academic không khả dụng | Map từ envelope `{ success: false, error }` (`409 FULL_SYNC_REQUIRED`, `503`, `504`) |

> **Ghi chú tích hợp thực tế với SV2:** API của SV2 đặt tại `GET http://127.0.0.1:3003/api/replication/students/:student_id/tuition?semester=2026-1` (bọc trong `{ success: true, data }` và không bật CORS). `comparison-ui/server.js` cung cấp proxy cùng nguồn `/api/proxy/replication` và `comparison-ui/adapter.js` tự động chuẩn hóa hai định dạng này về cùng cấu trúc hiển thị.

### Lưu ý ánh xạ trường `tuition` từ SV1

Theo `docs/API_CONTRACT_SV1.md` và mã nguồn `finance-service/src/utils.js`, Finance API của SV1 trả về **đúng 8 trường**:
`student_id`, `semester_code`, `total_amount`, `paid_amount`, `remaining_amount`, `payment_status`, `currency`, `updated_at` (không trả `fee_id` nội bộ hay cột `amount` đơn lẻ). Do đó trong hợp đồng thống nhất, `tuition` giữ nguyên đủ 8 trường chuẩn của SV1 và bổ sung `source_updated_at` ánh xạ trực tiếp từ `updated_at` của Finance API.

---

## 4. Ma trận HTTP Status & Xử lý 4 kịch bản lỗi (F03)

| Tình huống | Academic Status | Finance Status | HTTP Status | `is_partial` | `student` | `tuition` | Thông báo (`warnings` / `errors`) |
|---|---|---|---|---|---|---|---|
| Hợp lệ, đủ 2 nguồn | `UP` | `UP` | `200` | `false` | Đầy đủ | Đầy đủ | `warnings: []`, `errors: []` |
| Mã SV sai định dạng / query sai | `SKIPPED` | `SKIPPED` | `400` | `false` | `null` | `null` | `errors`: mô tả định dạng hợp lệ |
| SV không tồn tại ở Academic | `NOT_FOUND` | `NOT_FOUND` / bất kỳ | `404` | `false` | `null` | `null` | `errors`: không tìm thấy SV tại Academic |
| Có SV, chưa có học phí | `UP` | `NOT_FOUND` | `200` | `false` | Đầy đủ | `null` | `warnings`: không tìm thấy khoản học phí |
| Finance dừng / 503 / lỗi mạng | `UP` | `DOWN` | `200` | `true` | Đầy đủ | `null` | `errors`: *"Không thể lấy thông tin học phí do Finance API không khả dụng."* |
| Finance quá thời gian chờ | `UP` | `TIMEOUT` | `200` | `true` | Đầy đủ | `null` | `errors`: *"Không thể lấy thông tin học phí do Finance API không khả dụng (quá thời gian chờ ...ms)."* |
| Academic dừng / 503 | `DOWN` | Bất kỳ | `503` | `false` | `null` | `null` | `errors`: Academic API không khả dụng |
| Academic quá thời gian chờ | `TIMEOUT` | Bất kỳ | `504` | `false` | `null` | `null` | `errors`: Academic API quá thời gian chờ |

> **Nguyên tắc toàn vẹn dữ liệu:** Khi Finance gián đoạn (`DOWN` hoặc `TIMEOUT`) hoặc không có bản ghi (`NOT_FOUND`), `tuition` luôn là `null`; tuyệt đối không thay thế bằng `0` hay dữ liệu cũ.
