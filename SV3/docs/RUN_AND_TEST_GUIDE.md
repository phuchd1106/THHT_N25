# Hướng dẫn cài đặt, chạy hệ thống & kiểm thử phần SV3

Tài liệu hướng dẫn từng bước khởi tạo cơ sở dữ liệu SV1, chạy toàn bộ hệ thống (SV1 + SV3 + Giao diện so sánh) bằng một lệnh, và thực hiện các bài kiểm thử tự động cũng như kịch bản gián đoạn nguồn.

## 1. Yêu cầu môi trường

- **Node.js**: v20+ (đã kiểm chứng trên Node `v20.20.2`).
- **MySQL Server 8.0.16+** hoặc **MariaDB 10.4+** (XAMPP trên Windows) chạy trên `127.0.0.1:3306`.
- Các thư mục của SV1 (`academic-service/`, `finance-service/`, `database/`, `postman/`) được giữ nguyên hoàn toàn không chỉnh sửa.

---

## 2. Khởi chạy nhanh bằng 1 lệnh (Khuyến nghị)

Tại thư mục gốc `thht_n25`, chạy một trong hai lệnh sau:

```powershell
.\SV3\start.ps1
```

hoặc:

```powershell
node SV3/scripts/start-all.js
```

Script `SV3/scripts/start-all.js` sẽ tự động thực hiện tuần tự:
1. Kiểm tra `.env` và `node_modules` cho `academic-service`, `finance-service`, `SV3/federation-service` (tự sao chép `.env.example` và cài đặt gói nếu thiếu).
2. Kiểm tra kết nối MySQL theo `.env` của SV1 (chỉ tự bật XAMPP khi cấu hình dùng `localhost/127.0.0.1:3306`); nếu lỗi kết nối, sai mật khẩu hoặc thiếu quyền trên `academic_db`/`finance_db`, script sẽ **dừng ngay và báo lỗi** chứ không tự chạy lại script nạp DB để tránh ghi đè dữ liệu hiện có. (Nếu là máy mới chưa khởi tạo schema, chạy thủ công `node SV3/scripts/init-db.js --init`).
3. Khởi động 4 dịch vụ của SV1 + SV3 (và nếu phát hiện có thư mục `integration-service/` cùng `reporting_db` sẵn sàng, tự khởi động luôn **Replication API của SV2** trên port `3003`):
   - Academic API (SV1): `http://localhost:3001`
   - Finance API (SV1): `http://localhost:3002`
   - Replication API (SV2, nếu có): `http://127.0.0.1:3003`
   - Federation API (SV3): `http://localhost:3004`
   - Comparison UI (SV3): `http://localhost:3005`

Mở trình duyệt tại **`http://localhost:3005`** để sử dụng giao diện so sánh (UI tự chọn chế độ **API thật SV2** nếu port `3003` đang bật, hoặc dùng **Mock Snapshot** nếu chưa chạy SV2).

---

## 3. Khởi chạy thủ công từng thành phần (Khi cần demo ngắt từng service)

Nếu cần dừng riêng `finance-service` trong lúc thuyết trình, mở 5 cửa sổ terminal tại thư mục gốc `thht_n25`:

```powershell
# Terminal 1: Nạp DB nếu chưa nạp
node SV3/scripts/init-db.js --init

# Terminal 2: Academic API (SV1)
cd academic-service; npm start

# Terminal 3: Finance API (SV1)
cd finance-service; npm start

# Terminal 4: Federation API (SV3)
cd SV3/federation-service; npm install; npm start

# Terminal 5: Comparison UI (SV3)
node SV3/comparison-ui/server.js
```

---

## 4. Tiện ích quản lý CSDL & dữ liệu demo (`SV3/scripts/init-db.js`)

| Lệnh | Tác dụng |
|---|---|
| `node SV3/scripts/init-db.js --check` | Kiểm tra kết nối `academic_user` / `finance_user` và đếm số bản ghi |
| `node SV3/scripts/init-db.js --init` | Nạp mới `database/01_academic_db.sql` và `database/02_finance_db.sql` |
| `node SV3/scripts/init-db.js --reset` | Đưa dữ liệu `finance_db` về baseline `2026-11-30T01:00:00.000Z` và khôi phục quyền |
| `node SV3/scripts/init-db.js --revoke-finance` | Tạm thu hồi quyền `finance_user` để Finance API trả `503 DATABASE_UNAVAILABLE` |
| `node SV3/scripts/init-db.js --restore-finance` | Cấp lại quyền `SELECT, UPDATE` cho `finance_user` |

---

## 5. Chạy bộ kiểm thử tự động & thu thập bằng chứng (F05)

Đảm bảo các dịch vụ (`3001`, `3002`, `3004`) đang chạy, sau đó chạy:

```powershell
node SV3/tests/run-all-tests.js
```

Bộ kiểm thử sẽ thực thi tự động 12 ca kiểm thử (`T0`, `T1-A`, `T1-B`, `T2-A`, `T2-B`, `T2-C`, `T3`, `T4-LIVE`, `T4-FINANCE-STOPPED`, `T4-TIMEOUT`, `T4-ACADEMIC-DOWN`, `T5-MISMATCH-GUARD`), khôi phục dữ liệu baseline sau khi kiểm thử xong, và xuất báo cáo kèm timestamp UTC ra 2 file:
- `SV3/tests/reports/test-evidence.json`
- `SV3/tests/reports/test-evidence.md`

Nếu hệ thống đang bật cả **SV2 (`3003`)**, chạy thêm kịch bản đo đối chiếu trực tiếp giữa SV2 và SV3:

```powershell
node SV3/tests/run-comparison-evidence.js
```

Kết quả đo chênh lệch IT-01, dung lượng `tuition_replica`, thời gian sync và trạng thái khi Finance gián đoạn sẽ được xuất ra:
- `SV3/tests/reports/comparison-evidence.json`
- `SV3/tests/reports/comparison-evidence.md`

> Lưu ý: Nếu chạy `run-all-tests.js` khi muốn bỏ qua bước thu hồi quyền DB thật (`T4-LIVE`), thêm cờ `--skip-db-outage`.

---

## 6. Hướng dẫn kiểm thử kịch bản gián đoạn Finance thủ công

Có 2 cách dừng Finance API để kiểm chứng trực quan trên giao diện `http://localhost:3005` hoặc qua script:

### Cách 1: Dừng hẳn tiến trình `finance-service` (`ECONNREFUSED`)
1. Ở terminal đang chạy `finance-service`, nhấn `Ctrl + C`.
2. Trên giao diện `http://localhost:3005`, chọn `SV230002` và bấm **Truy vấn so sánh** (hoặc chạy `node SV3/tests/run-outage-manual.js --phase=during`).
3. Quan sát cột **Data Federation (SV3)**: xuất hiện thẻ cảnh báo *"Không thể lấy thông tin học phí do Finance API không khả dụng"*, `is_partial: true`, `tuition: null`, thông tin sinh viên `Trần Thị Bình` từ Academic vẫn hiển thị đầy đủ; trong khi cột **Data Replication** vẫn phục vụ được bản sao.
4. Bật lại `finance-service` (`npm start` trong `finance-service`), bấm **Truy vấn so sánh** lại (hoặc chạy `node SV3/tests/run-outage-manual.js --phase=recovered`) để xác nhận phục hồi.

### Cách 2: Mô phỏng lỗi DB Finance (`503 DATABASE_UNAVAILABLE`) mà giữ nguyên tiến trình Node
1. Chạy `node SV3/scripts/init-db.js --revoke-finance`.
2. Kiểm tra trên UI `http://localhost:3005` hoặc `GET http://localhost:3004/api/federation/students/SV230002` -> quan sát `is_partial: true`, `source_status.finance: "DOWN"`.
3. Chạy `node SV3/scripts/init-db.js --restore-finance` (hoặc `--reset`) để phục hồi bình thường.
