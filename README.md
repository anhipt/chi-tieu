# Chi Tiêu — app ghi chi tiêu cho người lười

Web app cài lên màn hình chính iPhone (PWA). Không cần Mac, không cần tài khoản Apple Developer, không cần server.

- Ghi nhanh: gõ hoặc nói `50 ăn trưa`, `1tr2 tiền nhà`, `+15tr lương`, `hôm qua 200k xăng`.
- Quét ảnh chuyển khoản Agribank / MoMo: đọc chữ ngay trên máy (Tesseract, tiếng Việt), ra số tiền, người nhận, giờ, nội dung, mã GD.
- Dán chữ từ phím tắt iPhone "Ghi CK" (dùng Trích xuất văn bản từ hình ảnh của iOS).
- Lịch tháng có âm lịch và tổng thu/chi mỗi ngày; báo cáo theo danh mục; ví (Tiền mặt, Agribank, MoMo) và mục tiêu tiết kiệm.
- Tự nhớ danh mục theo người nhận; khoản chưa có danh mục vào hàng "cần xem lại".
- Dữ liệu lưu trong IndexedDB trên máy; xuất/nhập file JSON để sao lưu.
- Đổi màu: sửa biến ở đầu `css/app.css`.

Chạy thử parser: `node tests/parse.test.mjs`.
Cập nhật bản mới: đổi `VERSION` trong `sw.js`.
