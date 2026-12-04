# Phần Thành viên 3 (SV3) — Data Federation mô phỏng & Giao diện so sánh

Thư mục độc lập chứa toàn bộ mã nguồn, giao diện đối chiếu, bộ kiểm thử tự động và tài liệu báo cáo của SV3 cho **Chủ đề 03: So sánh Data Replication và Data Federation trong tích hợp thông tin**.

## Cấu trúc thư mục

- `federation-service/`: Dịch vụ Data Federation mô phỏng ở mức API (Node.js + Express, port `3004`, không cache, không CSDL riêng) — đáp ứng **F01, F02, F03**.
- `comparison-ui/`: Giao diện web đối chiếu song song Replication (SV2 / Mock) và Federation (SV3), port `3005` — đáp ứng **F04**.
- `tests/`: Bộ kiểm thử tự động Node.js và bằng chứng kết quả JSON/Markdown — đáp ứng **F05**.
- `scripts/`: Tiện ích nạp/reset CSDL SV1 và script khởi động nhanh 1 lệnh cho toàn bộ hệ thống.
- `docs/`: Tài liệu hợp đồng API (`FEDERATION_CONTRACT.md`), hướng dẫn chạy & test (`RUN_AND_TEST_GUIDE.md`), và nội dung báo cáo (`REPORT_SV3.md`) — đáp ứng **F06**.

## Chạy nhanh bằng 1 lệnh

Từ thư mục gốc repo `thht_n25`:

```powershell
.\SV3\start.ps1
```

hoặc:

```powershell
node SV3/scripts/start-all.js
```

Sau đó mở trình duyệt tại `http://localhost:3005`.

## Chạy bộ kiểm thử tự động (khi hệ thống đang bật)

```powershell
# Kiểm thử toàn bộ Federation (F01-F03, F05)
node SV3/tests/run-all-tests.js

# Kiểm thử đối chiếu trực tiếp SV2 vs SV3 (nếu Replication API :3003 đang bật)
node SV3/tests/run-comparison-evidence.js
```

Xem chi tiết tại [RUN_AND_TEST_GUIDE.md](./docs/RUN_AND_TEST_GUIDE.md).
