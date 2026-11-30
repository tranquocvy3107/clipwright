---
name: review-fixes
description: Xử lý ghi chú review mà người dùng vẽ hoặc khoanh trên video, ảnh trong Clipwright (mốc thời gian, toạ độ chuẩn hoá, ảnh khung hình có chú thích), sửa đúng nguồn tạo ra video rồi render bản mới. Dùng khi tin nhắn bắt đầu bằng "[Review]".
---

# Sửa video theo review

## Định dạng ghi chú

- Mốc thời gian `@mm:ss.s` hoặc đoạn `@mm:ss.s–mm:ss.s`.
- Loại vùng: điểm, khung chữ nhật, elip, mũi tên, nét vẽ tay, đoạn thời gian.
- Toạ độ chuẩn hoá 0–1, gốc ở góc trên bên trái khung hình.
- Lời nhận xét của người dùng.
- Ảnh khung hình kèm hình vẽ: ảnh thứ n ứng với ghi chú có nhãn `[ảnh n]`.
- File đầy đủ: `<đường dẫn video>.review.json`.

## Quy trình

1. Lập bảng: ghi chú → nguyên nhân có thể → file, cảnh, thông số cần sửa.
2. Tìm nguồn trong thư mục dự án (`projects/<dự-án>/`): mã dựng Remotion/HyperFrames, project EffectCraft,
   tài nguyên ảnh và âm thanh, kịch bản.
3. Sửa đúng chỗ; giữ nguyên những phần người dùng không nhắc tới.
4. Render bản mới với số phiên bản tiếp theo (v2 → v3). Không ghi đè bản cũ.
5. Tự kiểm tra: trích khung hình tại các mốc đã sửa (`ffmpeg -ss … -frames:v 1 …`) và xem lại;
   đo loudness nếu có sửa âm thanh.
6. Trả lời theo từng ghi chú: đã sửa gì. Ghi đường dẫn bản render mới, và nêu điểm chưa sửa được kèm lý do.

## Lưu ý

- Vùng an toàn TikTok (giống lớp phủ trong Clipwright): tránh đặt chữ và sản phẩm quan trọng ở 8% trên cùng,
  22% dưới cùng, 13% cạnh phải và 5% cạnh trái.
- Ghi chú mơ hồ: sửa theo cách hợp lý nhất và nêu rõ giả định.
- Lỗi lặp lại nhiều lần: đề xuất thêm vào `knowledge/quality-checklist.md` hoặc skill liên quan.
