---
name: video-production
description: Quy trình sản xuất một video ngắn từ brief đến bản render - nghiên cứu chủ đề, ý tưởng và phong cách, kịch bản, kế hoạch tài nguyên, tạo tài nguyên, dựng, âm thanh, kiểm tra chất lượng. Dùng khi bắt đầu hoặc tiếp tục một dự án trong projects/.
---

# Sản xuất video ngắn

## Cấu trúc một dự án

```
projects/<dự-án>/
  brief.md        người dùng viết: sản phẩm, link, thông tin, góc nội dung, hook, phong cách, giọng
  research.md     bước 1
  concept.md      bước 2: ý tưởng, phong cách, video mẫu tham chiếu trong library/
  script.md       bước 3: kịch bản theo cảnh
  shotlist.json   bước 4: kế hoạch cảnh và tài nguyên
  assets/         ảnh, âm thanh, 3D sinh ra cho dự án
  src/            mã dựng (Remotion, HyperFrames) hoặc project EffectCraft
  renders/v1.mp4  bản render, tăng phiên bản sau mỗi lần sửa
```

## Các bước

Dừng lại xin ý kiến người dùng sau bước 2 và bước 3.

1. **Tìm hiểu chủ đề.** Đọc brief. Tìm sự thật thú vị, số liệu có nguồn (WebSearch), góc nhìn bất ngờ,
   và mối liên hệ tự nhiên với sản phẩm. Ghi `research.md` kèm nguồn.
2. **Ý tưởng và phong cách.** Đề xuất 2–3 concept khác nhau rõ rệt (hook, mạch truyện, phong cách hình ảnh,
   điểm chèn sản phẩm). Đối chiếu `knowledge/formats.md`, `knowledge/hooks.md` và `library/*/learnings.md`.
   Ghi `concept.md`, rồi hỏi người dùng chọn.
3. **Kịch bản.** Theo từng cảnh: thời lượng, lời đọc, chữ trên màn hình, hình ảnh, chuyển cảnh, SFX.
   Hook tối đa 3 giây. Chèn sản phẩm theo skill `product-placement`. Ghi `script.md`, rồi hỏi người dùng duyệt.
4. **Kế hoạch tài nguyên.** `shotlist.json`, mỗi cảnh gồm: loại (code, motion, ảnh AI, 3D, footage), công cụ,
   prompt ảnh, góc máy, chuyển động, file đầu ra.
5. **Tạo tài nguyên.** Ảnh: skill `codex-imagegen` (kể cả biến thể từ ảnh sản phẩm thật).
   Motion graphics, 3D: skill `artcraft-tools`. Nhạc, SFX: lấy từ `assets/` hoặc theo brief.
6. **Dựng.** Remotion (React) hoặc HyperFrames (HTML/GSAP) cho video từ code; EffectCraft cho motion graphics
   phức tạp. Chuẩn 1080×1920, 30fps.
7. **Âm thanh.** Giọng đọc theo brief, nhạc nền, SFX khớp nhịp cắt. Mix khoảng -14 LUFS, giọng to hơn nhạc 8–12 dB,
   true peak không quá -1 dBTP.
8. **Kiểm tra và render.** Theo `knowledge/quality-checklist.md`. Trích khung hình để tự kiểm tra,
   render `renders/vN.mp4`, báo cáo ngắn những gì đã làm. Bản render là H.264 `yuv420p` dải màu giới hạn (TV),
   không phải `yuvj420p`:
   - FFmpeg: lệnh encode cuối có `-pix_fmt yuv420p -color_range tv`. Chỉ `-pix_fmt yuv420p` thì khung JPEG
     (dải đầy đủ) vẫn ra `yuvj420p`.
   - Remotion: `npx remotion render … --pixel-format=yuv420p --color-space=bt709`. `--pixel-format=yuv420p`
     là mặc định nhưng không đổi dải màu; `--color-space=bt709` mới chuyển về dải giới hạn.
   - Ghép âm thanh bằng `-c:v copy` giữ nguyên định dạng của bản dựng, nên phải xuất đúng từ bước dựng.
   - Kiểm tra: `ffprobe -v error -select_streams v:0 -show_entries stream=pix_fmt,color_range -of csv=p=0 renders/vN.mp4`
     phải ra `yuv420p,tv`.

## Công cụ

- **Remotion**: cài skill chính thức nếu chưa có (`npx skills add remotion-dev/skills`), render bằng
  `npx remotion render … --pixel-format=yuv420p --color-space=bt709`.
  Giấy phép miễn phí cho cá nhân và công ty tối đa 3 người.
- **HyperFrames**: `npx hyperframes init|preview|render`, giấy phép Apache-2.0.
- **FFmpeg**: ghép, cắt, chuẩn hoá âm thanh, trích khung hình kiểm tra. Encode video với `-pix_fmt yuv420p -color_range tv`.
- **Codex**: tạo và chỉnh ảnh (skill `codex-imagegen`).
- **ArtCraft**: EffectCraft (motion graphics, template), SoundCraft (mix, loudness), PhotoCraft (template PSD),
  VectorCraft (vector sang PNG), FilmCraft (xuất bản dựng, phụ đề). Xem skill `artcraft-tools`.
