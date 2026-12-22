# Shopvideo Manage

Phần mềm quản lý job, nhân sự và kho hàng cho shop video, chạy trong mạng nội bộ.
Chỉ dùng thư viện có sẵn của Node.js, không cần cài thêm gì.

## Chạy

Bấm đúp `KhoiDong.bat`, hoặc:

```
node server.js
```

Mặc định mở ở http://localhost:3000. Máy khác trong cùng mạng vào bằng địa chỉ IP của máy chủ, ví dụ `http://192.168.1.10:3000`.

## Các mục

- **Tổng quan** — số liệu chung, cảnh báo job đến hạn và job chưa có người.
- **Pool job** — job mới tạo ở đây, chưa thuộc phòng nào. Có ngày nhận job, ngày hoàn thành và tình trạng theo các phòng. Bấm tên dự án để xem chi tiết: phòng nào đã nhận, ai tham gia, giá trị hợp đồng.
- **Tiền kỳ / Sản xuất / Hậu kỳ** — mỗi phòng một bảng chia việc riêng, gõ thẳng vào ô như bảng tính. Trưởng phòng mở Pool job để kéo job về. Một job có thể do nhiều phòng cùng làm.
- **Kho** — hàng khách gửi tới quay. Bảng chia theo nhóm hàng; mỗi lần nhập và mỗi lần trả đều ghi ngày, người thực hiện và ảnh.
- **Nhân sự** — mỗi người một thẻ, bấm vào để sửa thông tin và ảnh đại diện.
- **Lịch** — job theo ngày.
- **Cài đặt** — tài khoản đăng nhập và phân quyền.

## Dữ liệu

Nằm trong thư mục `data/`, không có trong kho mã nguồn này:

- `data/state.json` — job, nhân sự, phân công, kho.
- `data/users.json` — tài khoản (mật khẩu đã băm).
- `data/anh/` — ảnh hàng hóa và ảnh đại diện.

Sao lưu định kỳ bằng cách chép cả thư mục `data/`.
