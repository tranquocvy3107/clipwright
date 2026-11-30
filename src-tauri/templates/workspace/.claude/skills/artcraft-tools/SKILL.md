---
name: artcraft-tools
description: Dùng bộ ArtCraft (EffectCraft, FilmCraft, SoundCraft, PhotoCraft, VectorCraft, AniCraft, TextureCraft, MaterialCraft) qua CLI để làm motion graphics, mix âm thanh, xử lý ảnh và vector, xuất Lottie, render 3D. Dùng khi kế hoạch tài nguyên cần những việc này.
---

# ArtCraft CLI

Clipwright đặt sẵn các lệnh `<app>-cli` lên PATH. Trước khi dùng lệnh lạ, xem `<app>-cli --help`
hoặc `<app>-cli commands`. Mã thoát: 0 thành công, 1 lệnh lỗi, 2 sai cú pháp. Đầu ra dạng JSON.

| App | Việc | Lệnh mẫu |
|---|---|---|
| EffectCraft | Motion graphics, layer 3D | `effectcraft-cli render main.ecproj --comp Main --out out.mov --format prores --progress` |
| EffectCraft | Template theo dữ liệu | `effectcraft-cli render --template lt.ectemplate --values values.json --out 'title_[#####].png'` |
| EffectCraft | Script kiểu After Effects | `effectcraft-cli script build.jsx` |
| FilmCraft | Chạy lệnh dựng, xuất video | `filmcraft-cli --project p.fcproj --save run steps.jsonl` rồi `filmcraft-cli --project p.fcproj export out.mp4 --format h264` |
| SoundCraft | Chuyển đổi, chuẩn hoá | `soundcraft-cli convert in.mp3 out.wav --rate 48000 --normalize` |
| PhotoCraft | Template PSD, smart object | `photocraft-cli run in.psd --cmd <id> --params '<json>' --out out.png` |
| VectorCraft | Vector sang PNG | `vectorcraft-cli convert logo.ai logo.png --ppi 300` |
| AniCraft | Hoạt hình 2D sang Lottie | `anicraft-cli export s.anicraft --format lottie --out anim.json` |
| TextureCraft | Render 3D tĩnh | `texturecraft-cli render model.glb out.png --size 1080x1920 --yaw 30 --samples 64` |

## Lưu ý

- Các app đang ở phiên bản 0.x, tham số có thể thay đổi: luôn kiểm tra `--help`.
- Xuất ProRes 4444 có kênh alpha từ EffectCraft để chồng lên video Remotion.
- Giữ file dự án (`.ecproj`, `.fcproj`…) trong `projects/<dự-án>/src/`.
- Nếu Clipwright bật MCP cho app nào, có thể dùng trực tiếp các tool `mcp__<app>__…` thay cho CLI.
