# Hộp thư Siri cho app Chi Tiêu

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/anhipt/chi-tieu/tree/main/worker)

Cloudflare Worker + Durable Object (SQLite), gói Free. Phím tắt Siri gửi câu nói vào `/siri`,
app Chi Tiêu kéo về qua `/items` rồi xoá bằng `/ack`. Mã khoá do app tạo lần đầu qua `/setup`.
