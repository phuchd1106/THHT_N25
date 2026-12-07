# Báo cáo phần Thành viên 3 (SV3) — Data Federation mô phỏng & Giao diện đối chiếu

**Chủ đề 03:** *So sánh Data Replication và Data Federation trong tích hợp thông tin*  
**Phạm vi SV3:** Thiết kế lớp truy vấn tổng hợp (`federation-service`), màn hình so sánh song song (`comparison-ui`), kiểm thử thực nghiệm và phân tích đối chiếu với mô hình Data Replication (SV2).

---

## 1. Cơ sở lý thuyết Data Federation trong Information-oriented Integration

Trong phân loại tích hợp hệ thống hướng thông tin (*Information-oriented Integration*), **Data Federation** là cách tiếp cận xây dựng một lớp truy cập ảo thống nhất ở phía trên nhiều nguồn dữ liệu phân tán, độc lập, cho phép ứng dụng tiêu thụ truy vấn một khung nhìn tổng hợp mà **không cần sao chép hay lưu trữ vật lý dữ liệu từ các hệ thống nguồn về một cơ sở dữ liệu trung tâm**.

Các đặc trưng cốt lõi của Data Federation gồm:
1. **Không vật chất hóa bản sao (No Replica Storage):** Dữ liệu gốc vẫn nằm hoàn toàn tại các hệ thống nguồn có thẩm quyền (trong đề tài này là `academic_db` và `finance_db`). Lớp Federation không tạo bảng sao và không chạy job đồng bộ định kỳ.
2. **Truy vấn theo thời điểm yêu cầu (On-demand / Just-in-time Querying):** Mỗi khi nhận được yêu cầu từ client, tầng Federation mới thực hiện truy vấn trực tiếp tới các nguồn liên quan, sau đó tổng hợp (join/merge theo khóa logic `student_id`) và trả kết quả ngay lập tức.
3. **Độ mới dữ liệu tối đa (Real-time Freshness, Zero Update Lag):** Mọi thay đổi được ghi nhận tại hệ thống nguồn (ví dụ cập nhật học phí tại Finance) đều phản ánh ngay ở lần truy vấn tiếp theo mà không chịu độ trễ chu kỳ đồng bộ (*sync interval*).
4. **Đánh đổi về phụ thuộc và độ sẵn sàng (Availability Coupling):** Vì phải đọc trực tiếp từ các nguồn tại thời điểm phục vụ người dùng, hiệu năng và khả năng đáp ứng đầy đủ của kết quả Federation phụ thuộc trực tiếp vào trạng thái mạng và độ sẵn sàng của từng hệ thống nguồn.

---

## 2. Kiến trúc & Luồng xử lý của `federation-service` mô phỏng

Hệ thống của nhóm tách biệt rõ hai nguồn dữ liệu nguồn (SV1):
- **Academic API** (`http://localhost:3001`, kết nối `academic_db` với quyền chỉ đọc `SELECT`): quản lý khoa và hồ sơ học vụ của 20 sinh viên (`SV230001`–`SV230020`).
- **Finance API** (`http://localhost:3002`, kết nối `finance_db`): quản lý khoản học phí theo `(student_id, semester_code)`, không lưu họ tên sinh viên.

Lớp **Federation Service** (`http://localhost:3004`) đóng vai trò trung gian liên hợp ở mức dịch vụ/API, hoàn toàn phi trạng thái (*stateless*), không kết nối trực tiếp tới MySQL, không dùng cache (`Cache-Control: no-store`).

### 2.1 Sơ đồ kiến trúc thành phần

```mermaid
flowchart LR
    UI["Comparison UI (SV3 :3005)"] -->|"GET /api/federation/students/:id"| FED["Federation Service (SV3 :3004)"]
    UI -->|"Proxy GET/POST /api/proxy/replication"| REP["Replication Service (SV2 :3003)"]
    UI -.->|"PATCH Demo cập nhật học phí"| FIN["Finance API (SV1 :3002)"]

    FED -->|"HTTP GET (Timeout 2500ms, no-store)"| ACA["Academic API (SV1 :3001)"]
    FED -->|"HTTP GET (Timeout 2500ms, no-store)"| FIN

    REP -->|"GET /api/academic/students/:id"| ACA
    REP <-->|"Sync / Đọc bản sao"| RDB[("reporting_db (SV2)")]
    FIN -->|"Sync danh sách học phí"| REP

    ACA -->|"SELECT only"| ADB[("academic_db (MySQL/MariaDB)")]
    FIN -->|"SELECT / UPDATE"| FDB[("finance_db (MySQL/MariaDB)")]
```

### 2.2 Sơ đồ tuần tự luồng gọi API của Federation

```mermaid
sequenceDiagram
    autonumber
    participant Client as Comparison UI / Client
    participant Fed as Federation Service (:3004)
    participant Aca as Academic API (:3001)
    participant Fin as Finance API (:3002)

    Client->>Fed: GET /api/federation/students/SV230002?semester=2026-1
    Fed->>Fed: Kiểm tra cú pháp student_id & semester, ghi nhận queried_at

    par Truy vấn song song hai nguồn (timeout 2500ms)
        Fed->>Aca: GET /api/academic/students/SV230002
        Fed->>Fin: GET /api/finance/students/SV230002/tuition?semester=2026-1
    end

    alt Cả hai nguồn UP (HTTP 200)
        Aca-->>Fed: 200 { student }
        Fin-->>Fed: 200 { tuition }
        Fed->>Fed: Ghép theo student_id, last_synced_at = null, is_partial = false
        Fed-->>Client: 200 OK (đủ dữ liệu mới nhất)
    else Academic UP, Finance DOWN hoặc TIMEOUT
        Aca-->>Fed: 200 { student }
        Fin-->>Fed: 503 / ECONNREFUSED / AbortError
        Fed->>Fed: Đặt tuition = null, is_partial = true, giữ nguyên student
        Fed-->>Client: 200 OK (kết quả không đầy đủ + cảnh báo rõ)
    else Academic UP, Finance NOT_FOUND (VD: SV230020)
        Aca-->>Fed: 200 { student }
        Fin-->>Fed: 404 TUITION_NOT_FOUND
        Fed->>Fed: Đặt tuition = null, is_partial = false, warnings ghi rõ thiếu học phí
        Fed-->>Client: 200 OK (chưa có khoản học phí)
    else Academic NOT_FOUND (VD: SV999999)
        Aca-->>Fed: 404 STUDENT_NOT_FOUND
        Fed-->>Client: 404 Not Found (student = null, tuition = null)
    else Academic DOWN hoặc TIMEOUT
        Aca-->>Fed: 503 / ECONNREFUSED / AbortError
        Fed-->>Client: 503 / 504 (Academic không khả dụng)
    end
```

---

## 3. Cơ chế xử lý lỗi & kết quả không đầy đủ khi nguồn gián đoạn

Khác với truy vấn nội bộ đơn khối, mô hình Federation phân tán dễ gặp tình trạng **gián đoạn cục bộ (partial failure)** khi một dịch vụ nguồn chậm hoặc ngừng hoạt động. `federation-service` áp dụng 4 nguyên tắc thiết kế để đảm bảo tính minh bạch dữ liệu:

1. **Giới hạn thời gian chờ ngắn (Fail-fast Timeout):** Mỗi lời gọi tới `Academic API` và `Finance API` sử dụng `AbortController` độc lập với ngưỡng `SOURCE_TIMEOUT_MS = 2500` ms. Khi một nguồn bị treo, Federation không giữ kết nối vô hạn mà chủ động cắt và phân loại trạng thái `TIMEOUT`.
2. **Phân biệt rạch ròi "Không có dữ liệu" (`NOT_FOUND`) với "Nguồn hỏng" (`DOWN` / `TIMEOUT`):**
   - Với `SV230020` (`GRADUATED`), Finance trả HTTP `404 TUITION_NOT_FOUND` -> `source_status.finance = "NOT_FOUND"`, `is_partial = false`, kèm `warnings` thông báo sinh viên chưa có khoản học phí kỳ này.
   - Khi Finance dừng tiến trình (`ECONNREFUSED`) hoặc mất quyền DB (`503 DATABASE_UNAVAILABLE`) hoặc quá thời gian chờ -> `source_status.finance = "DOWN" | "TIMEOUT"`, `is_partial = true`, kèm `errors` nêu rõ *"Không thể lấy thông tin học phí do Finance API không khả dụng"*.
3. **Suy giảm duyên dáng (Graceful Degradation — Partial Result):** Khi Academic còn hoạt động nhưng Finance gián đoạn, Federation vẫn trả HTTP `200` với đầy đủ hồ sơ sinh viên từ Academic (`student`) để người dùng vẫn tra cứu được danh tính, lớp, khoa và trạng thái học vụ.
4. **Không bịa đặt dữ liệu tài chính:** Khi `tuition` không lấy được, trường `tuition` luôn nhận giá trị `null`. Hệ thống tuyệt đối không tự điền số `0` (dễ gây hiểu nhầm đã đóng hết hoặc miễn học phí) và không trả dữ liệu cũ từ cache vì mô hình không lưu bản sao.

---

## 4. Giới hạn của mô hình mô phỏng (Bắt buộc)

Hệ thống nhóm triển khai trong bài tập lớn là **mô hình minh họa Data Federation ở mức dịch vụ/API (Service-level Aggregation)** nhằm làm rõ bản chất kiến trúc so với Data Replication, **chưa phải một nền tảng Data Federation / Data Virtualization hoàn chỉnh cấp doanh nghiệp** (như Denodo, Trino/Presto, Teiid hay PostgreSQL FDW). Các giới hạn cụ thể gồm:

1. **Chưa có Virtual SQL Engine & Ngôn ngữ truy vấn thống nhất:** Client gọi REST endpoint cố định (`/api/federation/students/:studentId`) với kịch bản ghép bảng đơn giản; hệ thống không phân tích cú pháp SQL ảo để cho phép truy vấn ad-hoc tùy ý trên nhiều bảng.
2. **Chưa có bộ lập kế hoạch và tối ưu hóa truy vấn phân tán (Distributed Query Optimizer):** Không có cơ chế phân tích chi phí (cost-based optimizer), chọn chiến lược join phân tán (nested-loop, hash join, semi-join) hay tự động phân rã truy vấn phức tạp.
3. **Chưa hỗ trợ đẩy toán tử xuống nguồn (Predicate / Projection / Aggregation Push-down):** Mọi điều kiện lọc và sắp xếp phân trang phức tạp xuyên hai nguồn (ví dụ: *lọc danh sách sinh viên khoa HTTT có nợ học phí > 5 triệu, sắp xếp giảm dần theo số tiền nợ*) chưa thể đẩy xuống tối ưu ở tầng CSDL mà bị giới hạn theo các endpoint sẵn có của SV1.
4. **Chưa có tầng ánh xạ và chuẩn hóa schema đa mô hình (Canonical Schema Mapping):** Hệ thống mới ghép hai API JSON đồng nhất quy ước từ đầu của SV1; chưa xử lý hợp nhất nhiều định dạng nguồn khác nhau (RDBMS, NoSQL, SOAP, CSV), giải quyết xung đột tên/kiểu dữ liệu phức tạp hay quản lý metadata tập trung.
5. **Không có cơ chế gộp trang / cache ngắn hạn / kiểm soát tải lên nguồn:** Mỗi truy vấn đi thẳng tới cả hai API nguồn, nên nếu lưu lượng đọc lớn sẽ tạo tải trực tiếp lên hệ thống tác nghiệp (OLTP) nguồn.

---

## 5. Kết quả thực nghiệm & Bảng so sánh Data Replication vs Data Federation

### 5.1 Tóm tắt số liệu đo thực tế (SV1 + SV2 + SV3)

Số liệu lấy từ bộ minh chứng chính thức của nhóm `evidences/IT01.json … IT05.json` (chạy ngày `2026-12-06`, sinh viên `SV230002`, kỳ `2026-1`, khớp mục 3.3.5 của báo cáo PDF). Bộ kiểm thử tự động riêng của SV3 (`SV3/tests/reports/`, chạy `2026-12-04`, 11/11 và 8/8 PASS) dùng để kiểm chứng logic, không dùng làm số liệu so sánh chính.

- **Trạng thái bình thường (IT-01):**
  - **SV2 (Replication):** đọc `reporting_db` + Academic phản hồi `4.31 ms`, trả `15.000.000 VND`, `last_sync_at: 2026-12-06T12:49:21.325Z`. Full sync ban đầu nhận `19` bản ghi.
  - **SV3 (Federation):** gọi song song Academic + Finance phản hồi `4.72 ms` (tự đo `response_time_ms = 2`; Academic `2 ms`, Finance `1 ms`), `last_synced_at: null`, `is_partial: false`.
- **Độ mới sau cập nhật học phí (IT-02: `PATCH SV230002` từ `15.000.000` lên `18.000.000 VND` lúc `2026-12-06T12:49:29.922Z`):**
  - **SV2 trước khi sync:** vẫn trả **bản sao cũ `15.000.000 VND`** (`3.64 ms`).
  - **SV3 ngay sau PATCH:** trả **`18.000.000 VND`** (`3.49 ms`), `remaining_amount: 10.500.000 VND`, `source_updated_at: 2026-12-06T12:49:29.922Z` trùng mốc Finance. Giao diện đánh dấu chênh lệch `+3.000.000 VND`.
  - **SV2 sau Incremental Sync (IT-03):** `duration_ms = 8.82 ms`, `received = 19`, `updated = 1`, `unchanged = 18`; bản sao lên `18.000.000 VND`, `last_sync_at: 12:49:31.585Z`. Độ trễ từ lúc sửa đến lúc ghi bản sao khoảng `1.663 ms` (≈ 1,7 giây), **đã gồm thời gian chờ bấm sync** nên không phải tốc độ đồng bộ thuần.
- **Dung lượng bản sao (`GET /api/replication/metrics?semester=2026-1`):** SV2 có `replica_records = 19`, `estimated_data_bytes = 16.384` (16 KB, toàn bảng `tuition_replica` mọi kỳ), `estimated_index_bytes = 0`. SV3: `0 bytes`, không cache.
- **Finance gián đoạn (IT-04, dừng Finance lúc `12:49:33.256Z`, Finance trả `ECONNREFUSED`):**
  - **SV2:** truy vấn vẫn **HTTP `200`**, trả `18.000.000 VND` từ `reporting_db` (`7.11 ms`); thao tác sync khi Finance dừng báo `SOURCE_UNAVAILABLE` (ghi nhận trong `SV3/tests/reports/comparison-evidence.md`; lượt 06/12 không thử bước này).
  - **SV3:** **HTTP `200`**, `is_partial: true` (`16.15 ms`), `source_status = {academic: UP, finance: DOWN}`, giữ hồ sơ `Trần Thị Bình`, `tuition: null` kèm *"Không thể lấy thông tin học phí do Finance API không khả dụng."*
  - Kịch bản treo (bộ test SV3, ngưỡng `700 ms`; mặc định `2500 ms`): Federation tự ngắt sau `707 ms` (`SV3/tests/reports/test-evidence.md`, ca T4-TIMEOUT), `source_status.finance: "TIMEOUT"`.
- **Phục hồi (IT-05):** Finance healthy lúc `12:49:36.761Z`; truy vấn tiếp theo Federation trả lại `18.000.000 VND`, `is_partial: false` (`3.49 ms`).

> Lưu ý: số ms đo trên cùng một máy qua localhost, chỉ phản ánh một lần truy vấn, không đại diện cho mạng phân tán thật.

### 5.2 Bảng so sánh Data Replication (SV2) vs Data Federation (SV3) theo 5 tiêu chí

| Tiêu chí so sánh | Data Replication (SV2 — `integration-service`) | Data Federation mô phỏng (SV3 — `federation-service`) |
|---|---|---|
| **1. Độ mới dữ liệu** | Phụ thuộc lần đồng bộ gần nhất (`last_sync_at`). Trong bài test IT-01, sau khi Finance sửa học phí `SV230002` lên `18.000.000 VND`, truy vấn trước khi sync vẫn trả **giá trị cũ `15.000.000 VND`**. | **Mới tức thời theo nguồn gốc (Real-time).** Truy vấn ngay sau `PATCH` trả lập tức **`18.000.000 VND`**, `source_updated_at` khớp chính xác `2026-12-06T12:49:29.922Z`. |
| **2. Độ trễ cập nhật** | Có độ trễ bằng khoảng thời gian chờ kích hoạt đồng bộ + thời gian chạy sync (đo thực tế Incremental Sync mất `8.82 ms`; từ lúc sửa đến lúc ghi bản sao ≈ `1.663 ms`, đã gồm thời gian chờ bấm sync; trong thực tế sẽ bằng chu kỳ cron/thủ công). | **Bằng 0 (Zero update lag).** Không qua lịch hay hàng đợi đồng bộ (`last_synced_at: null`); mọi cập nhật ở Finance thấy ngay ở lần đọc tiếp theo. |
| **3. Lưu trữ bản sao** | Phải duy trì CSDL báo cáo riêng (`reporting_db` gồm `tuition_replica`, `replication_state`, `sync_log`). Đo thực tế kỳ `2026-1`: **`19` bản ghi**, dung lượng bảng `tuition_replica` ước tính **`16.384 bytes` (`16.0 KB`)**. | **Không lưu trữ bản sao (`0 bytes`).** Không tạo CSDL riêng, không cache (`Cache-Control: no-store`); chỉ ghép dữ liệu tạm trên RAM lúc xử lý request. |
| **4. Phụ thuộc hệ thống nguồn** | **Tách rời khỏi Finance tại thời điểm đọc:** Chỉ gọi Finance khi chạy `POST /api/replication/sync`; khi tra cứu chỉ đọc `reporting_db` + Academic API (`3.6–7.1 ms`). | **Phụ thuộc trực tiếp cả 2 nguồn tại thời điểm đọc:** Mỗi request đều gọi đồng thời Academic API và Finance API (`3.3–16.2 ms` mạng local, tối đa `SOURCE_TIMEOUT_MS = 2500 ms` khi nguồn treo). |
| **5. Độ sẵn sàng của truy vấn** | **Độ sẵn sàng cao khi Finance sự cố:** Khi Finance DB trả `503`, truy vấn báo cáo vẫn trả **HTTP `200` đủ cả học phí (`18.000.000 VND`)** trong `7.11 ms` (chỉ tiến trình sync mới thất bại `503`). Nếu Academic sập thì vẫn lỗi `503`/`504`. | **Sẵn sàng một phần khi Finance sự cố (`is_partial: true`):** Khi Finance `503` / `ECONNREFUSED` / `TIMEOUT`, vẫn trả hồ sơ sinh viên từ Academic nhưng **`tuition: null`** kèm cảnh báo rõ (không giả định `0` hay dùng dữ liệu cũ). Nếu Academic sập -> lỗi `503`/`504`. |
