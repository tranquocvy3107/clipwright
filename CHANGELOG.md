# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/), phiên bản theo [SemVer](https://semver.org/).

## [0.1.0] - 2026-11-30

Phiên bản đầu tiên.

### Thêm

- **Workspace**: tạo hoặc mở workspace riêng tư, tự khởi tạo bộ skill khởi đầu (phân tích video, rút bài học,
  sản xuất, chèn sản phẩm, sửa theo review, tạo ảnh bằng Codex, ArtCraft) và lịch sử git.
- **Kho mẫu**: nhập video từ file, kéo thả hoặc link (yt-dlp, kèm phụ đề); chuẩn bị dữ liệu cho agent
  (cảnh cắt, khung hình, contact sheet có nhãn, loudness, lời thoại qua phụ đề hoặc whisper.cpp);
  phân tích bằng agent, chọn trọng tâm, rút bài học.
- **Tri thức**: cây quy tắc, skill, kiến thức, bài học; editor markdown có xem trước; tab Thay đổi với diff,
  lưu phiên bản theo file chọn, hoàn tác; lịch sử từng file, khôi phục phiên bản, gắn nhãn bộ quy tắc;
  kho skill cộng đồng do agent cài.
- **Studio**: dự án với brief theo mẫu, cây thư mục video/ảnh, trình review có ghim điểm, khung, elip, mũi tên,
  vẽ tay, đánh dấu đoạn, timeline marker, bước khung hình, vùng an toàn TikTok, lưới; gửi ghi chú kèm ảnh chú thích.
- **Agent**: Claude Code headless (stream-json), hội thoại theo từng video mẫu và dự án, hiển thị từng bước,
  chi phí, dừng giữa chừng, cấp quyền khi bị chặn, cảnh báo khi Claude Code chưa đăng nhập.
- **Công cụ**: tự phát hiện Claude Code, Codex, Gemini, FFmpeg, yt-dlp, whisper.cpp, Git, Bash và 8 app ArtCraft;
  shim đưa công cụ lên PATH của agent; MCP ArtCraft giới hạn trong workspace.
- Giao diện sáng/tối, tiếng Việt/English, bảng lệnh `Ctrl+K`, nhớ kích thước cửa sổ, một phiên bản chạy duy nhất.
- CI (typecheck, lint, test, kiểm tra bản dịch, fmt, clippy) và workflow phát hành bộ cài Windows/Linux.
