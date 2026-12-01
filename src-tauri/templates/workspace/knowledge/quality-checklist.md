# Checklist chất lượng trước khi xuất

## Nội dung

- [ ] Hook rõ trong 3 giây đầu; chữ hook tối đa 8 từ.
- [ ] Mỗi cảnh có một ý; không có cảnh "chết" quá 3 giây.
- [ ] Số liệu và tuyên bố có nguồn; không có tuyên bố y khoa hay công dụng không kiểm chứng.
- [ ] Sản phẩm xuất hiện tự nhiên, hiện rõ 1,5–3 giây, đúng tên và hình.
- [ ] Có lời kêu gọi ở 3 giây cuối.

## Hình ảnh

- [ ] 1080×1920, 30fps, H.264, âm thanh AAC.
- [ ] Pixel format `yuv420p` dải màu giới hạn (TV), không phải `yuvj420p` (dải đầy đủ, màu dễ bị lệch khi đăng).
  Kiểm tra: `ffprobe -v error -select_streams v:0 -show_entries stream=pix_fmt,color_range -of csv=p=0 renders/vN.mp4`
  phải ra `yuv420p,tv`. Khi xuất: FFmpeg thêm `-pix_fmt yuv420p -color_range tv`; Remotion thêm
  `--pixel-format=yuv420p --color-space=bt709`. Nếu ra `yuvj420p` hoặc `pc`, xuất lại từ nguồn với các cờ đó.
- [ ] Chữ và sản phẩm nằm trong vùng an toàn (tránh 8% trên, 22% dưới, 13% phải, 5% trái).
- [ ] Chữ đủ lớn (từ 48px ở chiều ngang 1080) và tương phản tốt; không lỗi chính tả.
- [ ] Phong cách hình ảnh nhất quán giữa các cảnh; không watermark lạ.

## Âm thanh

- [ ] Loudness khoảng -14 LUFS, true peak không quá -1 dBTP.
- [ ] Giọng đọc rõ, to hơn nhạc 8–12 dB.
- [ ] SFX khớp nhịp cắt, không chói.

## Kỹ thuật

- [ ] Không khung đen, không giật ở điểm cắt.
- [ ] Bản render mới có số phiên bản mới; không ghi đè bản cũ.
