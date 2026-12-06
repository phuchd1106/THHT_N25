# THHT_N25

Bài tập lớn môn Nhập môn tích hợp hệ thống — **So sánh Data Replication và Data Federation trong tích hợp thông tin**.

## Mục tiêu

Hệ thống kết hợp hồ sơ sinh viên từ Academic với học phí từ Finance để so sánh hai phương án:

- **Data Replication:** sao chép học phí Finance sang cơ sở dữ liệu báo cáo, sau đó đọc bản sao khi tra cứu.
- **Data Federation mô phỏng:** gọi trực tiếp Academic API và Finance API tại thời điểm yêu cầu, rồi tổng hợp kết quả theo mã sinh viên và học kỳ.

Federation trong dự án là mô hình minh họa liên hợp dữ liệu ở mức dịch vụ API. Nhóm quan sát độ mới dữ liệu, độ trễ cập nhật, dung lượng lưu bản sao, sự phụ thuộc nguồn và khả năng truy vấn khi Finance tạm ngừng.

## Kiến trúc

```mermaid
flowchart LR
    F[Finance API :3002] -->|Đồng bộ học phí| R[Replication API :3003]
    R --> DB[(reporting_db)]
    A[Academic API :3001] --> R
    A --> FED[Federation API :3004]
    F --> FED
    R --> UI[Giao diện so sánh :3005]
    FED --> UI
```

| Thành phần | Vai trò | Địa chỉ mặc định |
| --- | --- | --- |
| Academic API | Cung cấp hồ sơ sinh viên từ `academic_db` | http://localhost:3001 |
| Finance API | Đọc và cập nhật học phí trong `finance_db` | http://localhost:3002 |
| Replication API | Đồng bộ học phí vào `reporting_db` và tra cứu bản sao | http://127.0.0.1:3003 |
| Federation API | Gọi hai API nguồn và tổng hợp dữ liệu | http://localhost:3004 |
| Giao diện | Tra cứu, hiển thị hai phương án | http://localhost:3005 |

Dữ liệu trong dự án là dữ liệu giả lập. Mã sinh viên `student_id` và mã học kỳ `semester_code` được dùng để đối chiếu. Ví dụ minh họa dùng `SV230002` và học kỳ `2026-1`.

## Công nghệ và cấu trúc

Dự án sử dụng Node.js 24, Express, MySQL, HTML/CSS/JavaScript và Postman.

| Thư mục | Nội dung |
| --- | --- |
| `academic-service/`, `finance-service/` | Hai API nguồn và cấu hình mẫu |
| `integration-service/` | Replication API, đồng bộ, nhật ký và chỉ số |
| `database/` | Script tạo CSDL, dữ liệu mẫu và bảng báo cáo |
| `SV3/federation-service/` | API Federation mô phỏng |
| `SV3/comparison-ui/` | Giao diện so sánh |
| `SV3/scripts/`, `SV3/tests/` | Script khởi động, khởi tạo CSDL và kiểm thử |
| `docs/`, `SV3/docs/` | Hợp đồng API và hướng dẫn từng phần |
| `postman/` | Collection và môi trường Postman cho API nguồn |

## Chuẩn bị môi trường

Cần Git, Node.js 24 kèm npm và MySQL Server đang chạy. Dùng PowerShell trên Windows cho các lệnh dưới đây. Cổng mặc định của MySQL là `3306` và các cổng `3001`–`3005` cần sẵn sàng.

```powershell
git clone https://github.com/phuchd1106/THHT_N25.git
cd THHT_N25
node --version
npm --version
```

Nếu đã clone, cập nhật bằng `git switch main` và `git pull origin main` sau khi xử lý các thay đổi đang làm dở.

### 1. Cài gói và tạo cấu hình

Tại thư mục gốc dự án:

```powershell
Copy-Item academic-service/.env.example academic-service/.env
Copy-Item finance-service/.env.example finance-service/.env
Copy-Item integration-service/.env.example integration-service/.env
Copy-Item SV3/federation-service/.env.example SV3/federation-service/.env

npm install --prefix academic-service
npm install --prefix finance-service
npm ci --prefix integration-service
npm ci --prefix SV3/federation-service
```

Chỉ tạo file `.env` từ mẫu khi chưa có cấu hình riêng. Sửa `DB_HOST`, `DB_PORT`, tài khoản và mật khẩu theo MySQL của máy. Ba dịch vụ cần trỏ tới đúng máy chủ và cổng MySQL. Mẫu của Replication đang đặt cổng **3310** và mật khẩu trống, vì vậy cần sửa cho khớp môi trường của nhóm. Khi dùng tài khoản demo do script bên dưới tạo, đặt `DB_USER=reporting_user` và `DB_PASSWORD=reporting_pass_123`.

Các file `.env` chứa cấu hình riêng và được Git bỏ qua.

### 2. Khởi tạo cơ sở dữ liệu cho máy mới

Bật MySQL, sau đó cấu hình thông tin quản trị cho phiên PowerShell hiện tại. Thay giá trị bên dưới bằng thông tin của máy:

```powershell
$env:DB_ROOT_USER = 'root'
$env:DB_ROOT_PASSWORD = 'mat-khau-mysql'
node SV3/scripts/init-db.js --init
node SV3/scripts/init-db.js --init-reporting
node SV3/scripts/init-db.js --check
```

Lệnh `--init` tạo dữ liệu Academic và Finance mẫu, bao gồm tài khoản nguồn mặc định. Lệnh `--init-reporting` tạo bảng báo cáo và tài khoản `reporting_user`. Nếu sử dụng mật khẩu báo cáo khác, đặt `$env:REPORTING_DB_PASSWORD` trước khi khởi tạo và cấu hình cùng mật khẩu trong `integration-service/.env`.

**Chỉ chạy `--init` khi muốn tạo lại dữ liệu nguồn**, vì các script nguồn có lệnh xóa bảng. Với các tài khoản MySQL đã tồn tại, `CREATE USER IF NOT EXISTS` giữ nguyên mật khẩu hiện tại. Nếu chạy MySQL trong Docker, cần cấu hình tài khoản và quyền phù hợp host kết nối từ máy; các tài khoản `localhost` trong script có thể chưa đủ.

### 3. Khởi động hệ thống

```powershell
node SV3/scripts/start-all.js
```

Script kiểm tra hai CSDL nguồn và khởi động các dịch vụ. Replication được khởi động khi kết nối `reporting_db` sẵn sàng. Script có thể thực hiện đồng bộ toàn bộ ban đầu cho kỳ `2026-1` khi chưa có lần đồng bộ thành công. Giữ terminal mở và nhấn `Ctrl+C` để dừng các tiến trình do script khởi động.

Mở **http://localhost:3005**. Kiểm tra thông báo khởi động và chế độ trên giao diện để xác nhận đang dùng Replication API thật. Khi API này chưa sẵn sàng, giao diện có thể dùng Mock Snapshot; cần bật API thật để thu thập kết quả so sánh của dự án.

Nếu muốn chạy riêng từng dịch vụ, mở các terminal tại thư mục gốc:

```powershell
npm start --prefix academic-service
npm start --prefix finance-service
npm start --prefix integration-service
npm start --prefix SV3/federation-service
node SV3/comparison-ui/server.js
```

## Sử dụng và kiểm tra

Kiểm tra các dịch vụ bằng trình duyệt hoặc PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:3001/health
Invoke-RestMethod http://127.0.0.1:3002/health
Invoke-RestMethod http://127.0.0.1:3003/health
Invoke-RestMethod http://127.0.0.1:3004/health
```

Đồng bộ toàn bộ lần đầu và tra cứu qua Replication:

```powershell
$base = 'http://127.0.0.1:3003/api/replication'
Invoke-RestMethod -Method Post -Uri "$base/sync" -ContentType 'application/json' -Body '{"semester":"2026-1","mode":"full"}'
Invoke-RestMethod "$base/students/SV230002/tuition?semester=2026-1"
Invoke-RestMethod "$base/sync-log?semester=2026-1"
Invoke-RestMethod "$base/metrics?semester=2026-1"
```

Tra cứu Federation và thay đổi học phí nguồn:

```powershell
Invoke-RestMethod 'http://127.0.0.1:3004/api/federation/students/SV230002?semester=2026-1'
$finance = 'http://127.0.0.1:3002/api/finance/students/SV230002/tuition?semester=2026-1'
Invoke-RestMethod -Method Patch -Uri $finance -ContentType 'application/json' -Body '{"total_amount":18000000}'
```

Tra cứu lại cả hai phương án trước khi đồng bộ để quan sát chênh lệch. Sau đó gửi `{"semester":"2026-1","mode":"incremental"}` tới endpoint đồng bộ và tra cứu lại. Đồng bộ tăng dần cần một lần đồng bộ toàn bộ trước đó. Khi Finance tạm dừng, ghi lại trạng thái truy vấn của từng phương án và thời điểm quan sát, sau đó khởi động lại dịch vụ.

Lưu `updated_at` từ Finance, `replicated_at`, thời gian truy vấn, nhật ký và số dòng/dung lượng từ metrics để phục vụ báo cáo. Thời gian từ cập nhật tới sao chép bao gồm thời gian chờ kích hoạt đồng bộ. Dung lượng MySQL báo là ước tính cho toàn bảng, không tách riêng theo học kỳ.

Chạy kiểm thử đơn vị hiện có của Replication:

```powershell
npm test --prefix integration-service
```

Các script kiểm thử tích hợp của SV3 có thể thay đổi dữ liệu, quyền Finance và ghi đè tệp kết quả. Xem điều kiện và các bước khôi phục trong [hướng dẫn SV3](SV3/docs/RUN_AND_TEST_GUIDE.md) trước khi chạy.

## Tài liệu chi tiết

- [Hợp đồng Academic và Finance API](docs/API_CONTRACT_SV1.md)
- [Thiết kế và API Replication](docs/REPLICATION_SV2.md)
- [Hợp đồng Federation API](SV3/docs/FEDERATION_CONTRACT.md)
- [Hướng dẫn chạy và kiểm thử SV3](SV3/docs/RUN_AND_TEST_GUIDE.md)
- [Hướng dẫn môi trường demo SV2](docs/LOCAL_SETUP_SV2.md) — ghi lại cấu hình và đường dẫn của một máy cụ thể.

## Phân công

- Thành viên 1 thực hiện các nguồn Academic, Finance và API.
- Thành viên 2 thực hiện cơ sở dữ liệu báo cáo và Replication.
- Thành viên 3 thực hiện Federation mô phỏng và giao diện so sánh.
- Cả nhóm phối hợp tích hợp, kiểm thử, hoàn thiện báo cáo và bảo vệ.
