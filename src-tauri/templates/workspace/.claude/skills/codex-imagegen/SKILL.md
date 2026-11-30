---
name: codex-imagegen
description: Tạo hoặc chỉnh sửa ảnh bằng Codex CLI (gpt-image) - ảnh nền, minh hoạ, khung hình, biến thể từ ảnh sản phẩm - và lưu vào thư mục dự án. Dùng khi kế hoạch tài nguyên cần ảnh.
---

# Tạo ảnh bằng Codex

## Lệnh

Ảnh mới:

```bash
codex exec --json --skip-git-repo-check -s workspace-write -C "projects/<dự-án>" \
  '$imagegen <mô tả>. Khung dọc 1024x1536. Lưu ảnh cuối cùng vào assets/<tên>.png'
```

Từ ảnh tham chiếu (ví dụ ảnh sản phẩm thật):

```bash
codex exec --json --skip-git-repo-check -s workspace-write -C "projects/<dự-án>" \
  '$imagegen <mô tả; giữ nguyên hình dạng, màu và logo sản phẩm>. Lưu vào assets/<tên>.png' -i assets/product.jpg
```

- Đặt prompt TRƯỚC `-i`, vì `-i` nhận nhiều giá trị.
- Dùng nháy đơn để shell không hiểu `$imagegen` là biến.
- Codex lưu ảnh gốc ở `~/.codex/generated_images/<thread_id>/`. Nếu Codex không tự chép ảnh vào dự án,
  lấy `thread_id` từ sự kiện `thread.started` trong đầu ra `--json` rồi chép file mới nhất vào `assets/`.

## Viết prompt

- Nêu rõ: chủ thể, bối cảnh, góc máy, ánh sáng, phong cách (ảnh thật, 3D, minh hoạ), bảng màu,
  khoảng trống cho chữ trong vùng an toàn.
- Ghi "không chữ, không watermark" nếu chữ sẽ được thêm khi dựng.
- Các ảnh cùng một video: lặp lại cùng một đoạn mô tả phong cách để giữ nhất quán.

## Lưu ý

- Tạo ảnh tốn hạn mức Codex nhanh hơn lệnh thường: chỉ tạo khi kế hoạch đã được duyệt, tạo 1 ảnh thử trước khi
  tạo hàng loạt.
- Đặt tên file theo cảnh: `assets/s03-nen.png`.
