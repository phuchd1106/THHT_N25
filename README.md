# THHT_N25

Đồ án môn Nhập môn tích hợp hệ thống: **So sánh Data Replication và Data Federation trong tích hợp thông tin**.

## Mục tiêu

- Xây dựng hai nguồn dữ liệu độc lập Academic và Finance.
- Sao chép dữ liệu Finance cần thiết sang cơ sở dữ liệu báo cáo để minh họa Replication.
- Mô phỏng Federation ở mức dịch vụ bằng cách truy vấn hai nguồn qua API tại thời điểm yêu cầu.
- So sánh kết quả khi thay đổi học phí và khi Finance tạm ngừng; ghi nhận thời gian, độ mới, lưu trữ bổ sung và khả năng truy vấn.

## Công nghệ dự kiến

Python, Flask, SQLite, Postman và HTML/CSS/JavaScript. Nhóm có thể điều chỉnh khi thống nhất thiết kế. Dữ liệu sử dụng trong demo là dữ liệu giả lập.

## Phân công dự kiến

- Thành viên 1: nguồn dữ liệu Academic, Finance và API.
- Thành viên 2: cơ sở dữ liệu báo cáo, Replication và ghi nhận thông số.
- Thành viên 3: Federation mô phỏng và giao diện so sánh.
- Cả nhóm: thống nhất hợp đồng API, tích hợp, kiểm thử, báo cáo và bảo vệ.

Nhóm sẽ thống nhất cấu trúc thư mục, lệnh cài đặt, cách chạy và các endpoint khi bắt đầu triển khai. Thư mục này chưa chứa mã triển khai hay dữ liệu mẫu.
