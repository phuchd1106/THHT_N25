# Chạy Academic và Finance trên máy hiện tại

Môi trường demo sử dụng nhánh `feature/sv2`, Node 24.12.0 và container MySQL riêng tên `thht-n25-mysql-demo`, ánh xạ `127.0.0.1:3310` tới cổng 3306 trong container. Dữ liệu là dữ liệu giả lập. Container đã được khởi tạo với hai script SQL của SV1 và có các tài khoản demo giới hạn quyền cho hai dịch vụ.

Các tệp `academic-service/.env` và `finance-service/.env` là cấu hình riêng trên máy, không được đưa lên Git; chúng dùng cổng MySQL 3310. Nếu clone trên máy khác, phải cài Node, MySQL và cấu hình tương ứng; không mặc định máy khác có container hoặc đường dẫn như máy này.

## Khởi động lại

1. Mở Docker Desktop và chờ Docker chạy. Nếu container demo đã dừng, chạy:

```powershell
docker start thht-n25-mysql-demo
```

2. Mở hai cửa sổ PowerShell riêng và chạy:

```powershell
cd "C:\Users\Admin\Documents\ChatGPT\TH tích hợp hệ thống\THHT_N25_SV2\academic-service"
& "C:\Users\Admin\AppData\Local\Author Software\nvm\installs\v24.12.0\node.exe" src/server.js
```

```powershell
cd "C:\Users\Admin\Documents\ChatGPT\TH tích hợp hệ thống\THHT_N25_SV2\finance-service"
& "C:\Users\Admin\AppData\Local\Author Software\nvm\installs\v24.12.0\node.exe" src/server.js
```

Giữ hai cửa sổ mở. Nhấn Ctrl+C tại từng cửa sổ để dừng API tương ứng. Muốn dừng container demo sau khi dùng, có thể chạy `docker stop thht-n25-mysql-demo`; không xóa container nếu muốn giữ dữ liệu hiện tại.

## Kiểm tra nhanh

Mở trình duyệt hoặc Postman và gọi:

- `http://127.0.0.1:3001/health`
- `http://127.0.0.1:3001/api/academic/students/SV230002`
- `http://127.0.0.1:3002/health`
- `http://127.0.0.1:3002/api/finance/students/SV230002/tuition`
- `http://127.0.0.1:3002/api/finance/tuitions?page=1&page_size=100`

Xem hợp đồng tại `docs/API_CONTRACT_SV1.md`. Chỉ số và ảnh minh chứng cần được thu thập khi nhóm chạy thử chính thức.

## Lưu ý dữ liệu và kết nối

Script `database/01_academic_db.sql` và `database/02_finance_db.sql` chứa `DROP TABLE`; `database/03_reset_demo.sql` có `TRUNCATE`. Chạy lại sẽ xóa dữ liệu tại các bảng tương ứng. Kiểm tra chắc chắn đúng container demo và sao lưu khi cần trước khi tự chạy lại.

MySQL container chỉ được ánh xạ trên loopback của máy, dùng tài khoản/mật khẩu demo từ `.env.example`. Tuy nhiên, các tài khoản được tạo với host `%` trong container để cho phép kết nối từ máy host; chúng không được coi là tài khoản an toàn cho hệ thống thật. Không dùng dữ liệu thật, không công khai MySQL, không dùng thiết lập này cho production. Kết nối MySQL từ xa cần TLS hoặc khóa máy chủ được xác thực; cấu hình cho phép lấy khóa công khai của Academic chỉ áp dụng khi host là `127.0.0.1`.
