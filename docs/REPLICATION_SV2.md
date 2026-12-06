# Data Replication của SV2

Dịch vụ Replication chạy trên Node.js 24, Express và MySQL. Finance sở hữu học phí gốc. SV2 đọc Finance qua HTTP và lưu bản sao trong `reporting_db`. Truy vấn báo cáo lấy hồ sơ từ Academic API và học phí từ bản sao. Hai CSDL nguồn không cần cấp quyền trực tiếp cho dịch vụ Replication.

```mermaid
flowchart LR
    F[Finance API] -->|Danh sách học phí theo học kỳ| S[Đồng bộ SV2]
    S --> R[(reporting_db)]
    R --> Q[API tra cứu bản sao]
    A[Academic API] -->|Hồ sơ sinh viên| Q
```

## CSDL và cách đồng bộ

| Bảng | Nội dung |
|---|---|
| `tuition_replica` | Một khoản phí cho mỗi cặp `semester_code`, `student_id`. Giữ số tiền, trạng thái, thời điểm Finance cập nhật và thời điểm ghi bản sao. |
| `replication_state` | Checkpoint lấy từ timestamp nguồn lớn nhất đã quan sát và thời điểm lần đồng bộ thành công gần nhất, riêng theo học kỳ. |
| `sync_log` | Từng lần đồng bộ, số trang, số hàng nhận/thêm/sửa/giữ/xóa, thời lượng và mã lỗi nếu có. |

- **Toàn bộ (`full`).** Đọc mọi trang của đúng học kỳ. Kiểm tra envelope, số trang, số dòng, thứ tự, khóa trùng và nội dung học phí trước khi ghi. Cập nhật bản ghi theo khóa, giữ nguyên thời điểm sao chép của bản ghi không đổi, xóa bản ghi không còn trong danh sách đầy đủ của học kỳ. Danh sách đầy đủ rỗng sẽ làm bản sao của học kỳ đó rỗng.
- **Tăng dần (`incremental`).** Yêu cầu đồng bộ toàn bộ ít nhất một lần. Dùng `updated_since` lùi 60 giây so với checkpoint vì Finance lọc nghiêm ngặt theo dấu `>`. Đọc lại một số bản ghi giúp xử lý các timestamp bằng nhau. Checkpoint chỉ tiến sau khi mọi trang hợp lệ và giao dịch ghi thành công. Chế độ này không phát hiện xóa ở Finance hay reset lùi thời gian. Sau khi reset dữ liệu mẫu, chạy `full` để đối chiếu lại.
- **Lỗi và chạy đồng thời.** Khóa MySQL theo học kỳ ngăn hai lượt đồng bộ cùng học kỳ chạy chồng. Bản sao, checkpoint và log thành công cùng nằm trong một giao dịch. Lượt lỗi được ghi log riêng nếu DB còn truy cập được. Nên giữ Finance ổn định trong lúc đọc nhiều trang. API nguồn dùng phân trang theo offset, nên kiểm tra số lượng và thứ tự có thể phát hiện một số sai lệch nhưng không bảo đảm ảnh chụp nhất quán nếu Finance thay đổi đồng thời.

## Cài đặt

Khởi động hai API nguồn theo [hướng dẫn môi trường](LOCAL_SETUP_SV2.md). Dùng tài khoản quản trị MySQL chạy `database/04_reporting_db.sql` trên MySQL demo. Tạo tài khoản riêng `reporting_user` với mật khẩu cục bộ và cấp đúng quyền `SELECT, INSERT, UPDATE, DELETE ON reporting_db.*` cho host mà MySQL thấy khi dịch vụ kết nối. Hai API nguồn giữ quyền hiện tại của chúng.

Trong `integration-service`, tạo `.env` từ `.env.example`, điền mật khẩu người dùng báo cáo và điều chỉnh cổng MySQL nếu cần. Dùng Node.js 24.

```powershell
npm ci
npm start
```

Dịch vụ mặc định nghe ở `http://127.0.0.1:3003`.

## API bàn giao cho SV3

Mọi phản hồi theo envelope `{ success, data }` hoặc `{ success: false, error: { code, message, source } }`.

| Phương thức | Đường dẫn | Công dụng |
|---|---|---|
| GET | `/health` | Kiểm tra đọc được CSDL báo cáo. |
| POST | `/api/replication/sync` | Body JSON `{"semester":"2026-1","mode":"full"}` hoặc `incremental`. |
| GET | `/api/replication/students/SV230002/tuition?semester=2026-1` | Hồ sơ, học phí bản sao và thời điểm đồng bộ. |
| GET | `/api/replication/sync-log?semester=2026-1` | 20 lần gần nhất. |
| GET | `/api/replication/metrics?semester=2026-1` | Số hàng bản sao theo học kỳ, checkpoint, ước tính dung lượng bảng. |

Tra cứu trả `method: "replication"`, `student`, `semester_code`, `tuition_source: "reporting_db"`, `tuition_status`, `tuition`, `queried_at` và `last_sync_at`. `tuition` giữ các trường học phí của Finance và thêm `replicated_at`, `update_to_replication_ms`. Học kỳ đã đồng bộ mà thiếu bản ghi trả 200 với `tuition_status: "no_tuition"` và `tuition: null`. Học kỳ chưa đồng bộ trả 409. Mã hợp lệ nhưng Academic không có sinh viên trả 404. Nguồn quá thời gian chờ trả 504, dữ liệu nguồn sai trả 502 và nguồn hoặc DB báo cáo gián đoạn có thể trả 503. Finance API tạm dừng chỉ làm lượt đồng bộ lỗi. Tra cứu vẫn lấy được bản sao nếu Academic và CSDL báo cáo hoạt động.

## Chuẩn bị cho lần đo chính thức

1. Đồng bộ toàn bộ kỳ `2026-1`, rồi lưu bản sao, log và số hàng. Chọn `SV230002` để đối chiếu.
2. Dùng PATCH Finance đổi tổng học phí. Lưu giá trị cũ và `updated_at` của nguồn. Tra cứu bản sao trước khi đồng bộ lại.
3. Chạy tăng dần rồi truy vấn lại. Lặp ngay lần nữa và đối chiếu số bản ghi. Nếu dùng một học kỳ khác, chạy đồng bộ toàn bộ của học kỳ đó trước.
4. Tạm dừng tiến trình Finance API. Kiểm tra truy vấn bản sao và đồng bộ riêng, rồi khởi động lại Finance.
5. Ghi thời lượng xử lý, độ trễ từ cập nhật nguồn tới ghi bản sao và số byte. `duration_ms` của log đo từ lúc bắt đầu tới lúc xử lý dữ liệu xong ngay trước khi ghi trạng thái và commit. `update_to_replication_ms` gồm thời gian chờ kích hoạt đồng bộ và phụ thuộc đồng hồ. Số byte lấy từ metadata InnoDB của toàn bảng `tuition_replica`, gồm trang đã cấp phát và chỉ mục theo cách MySQL báo, có thể xấp xỉ và không tách theo học kỳ.

Mã lệnh mẫu khi thu minh chứng:

```powershell
$base = 'http://127.0.0.1:3003/api/replication'
Invoke-RestMethod -Method Post -Uri "$base/sync" -ContentType 'application/json' -Body '{"semester":"2026-1","mode":"full"}'
Invoke-RestMethod "$base/students/SV230002/tuition?semester=2026-1"
Invoke-RestMethod "$base/sync-log?semester=2026-1"
Invoke-RestMethod "$base/metrics?semester=2026-1"
```
