# THHT_N25

Đồ án môn Nhập môn tích hợp hệ thống: **So sánh Data Replication và Data Federation trong tích hợp thông tin**.

## Mục tiêu

- Xây dựng hai nguồn dữ liệu độc lập Academic và Finance.
- Sao chép dữ liệu Finance cần thiết sang cơ sở dữ liệu báo cáo để minh họa Replication.
- Mô phỏng Federation ở mức dịch vụ bằng cách truy vấn hai nguồn qua API tại thời điểm yêu cầu.
- So sánh kết quả khi thay đổi học phí và khi Finance tạm ngừng; ghi nhận thời gian, độ mới, lưu trữ bổ sung và khả năng truy vấn.

## Công nghệ

Node.js 24, Express, MySQL và Postman. Dữ liệu demo là dữ liệu giả lập.

## Phân công dự kiến

- Thành viên 1: nguồn dữ liệu Academic, Finance và API.
- Thành viên 2: cơ sở dữ liệu báo cáo, Replication và ghi nhận thông số.
- Thành viên 3: Federation mô phỏng và giao diện so sánh.
- Cả nhóm: thống nhất hợp đồng API, tích hợp, kiểm thử, báo cáo và bảo vệ.

Xem [cách chạy Academic và Finance](docs/LOCAL_SETUP_SV2.md), [hợp đồng API của SV1](docs/API_CONTRACT_SV1.md) và [cách chạy Replication của SV2](docs/REPLICATION_SV2.md).
