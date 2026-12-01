# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/), phiên bản theo [SemVer](https://semver.org/).

## [0.1.2] - 2026-12-01

Bản sửa lỗi sau các lần làm video thật đầu tiên.

### Thêm

- **Cài đặt → Công cụ** hiện trạng thái đăng nhập của Claude Code (`claude auth status`) và Codex
  (`codex login status`): đã đăng nhập, chưa đăng nhập (kể cả phiên đã hết hạn) hoặc không rõ, kèm cách đăng nhập.
  Nút Quét lại công cụ kiểm tra lại.

### Sửa

- **Nút "Phân tích bằng agent"** chỉ chờ hội thoại của chính video đó, không còn bị khoá khi agent của dự án khác
  đang chạy.
- **Lượt agent tự bắt đầu** (ví dụ khi bản render chạy nền xong sau khi lượt trước đã kết thúc) hiện đang chạy,
  có nút Dừng và được đếm trên thanh trạng thái.
- **Chọn trọng tâm** ("Bạn muốn học gì từ video này?") không còn mất dấu chọn khi bấm nhanh hoặc khi chuyển tab
  rồi quay lại.
- **PhotoCraft MCP** kết nối được: bỏ cờ `--headless` mà `photocraft-cli mcp` không nhận (chế độ headless là mặc định).
- **Mẫu workspace**: checklist chất lượng và skill sản xuất yêu cầu render `yuv420p` dải màu giới hạn
  (`-pix_fmt yuv420p -color_range tv`; Remotion `--pixel-format=yuv420p --color-space=bt709`) thay vì `yuvj420p`.
  Workspace đã có giữ bản cũ của hai file này.

## [0.1.1] - 2026-11-30

Bản sửa lỗi sau lần chạy thử agent thật đầu tiên.

### Sửa

- **Dừng agent** không còn làm mất câu trả lời đang viết dở. Clipwright gửi lệnh ngắt của Claude Code: phần đã viết
  được giữ trong hội thoại và tiến trình sẵn sàng cho tin nhắn tiếp theo; chỉ buộc tắt khi Claude Code không phản hồi
  sau 3 giây. Lượt bị dừng hiện là "đã dừng", không còn báo lỗi.
- **Chi phí** hiển thị đúng cho từng lượt. Trước đây mỗi lượt hiện tổng cộng dồn của cả tiến trình, và tổng của hội thoại
  bị cộng trùng.
- **Nhập video lỗi** không còn để lại thư mục rỗng trong thư viện; file không tồn tại được báo rõ.
- **Bị chặn quyền**: hiện lý do Claude Code đưa ra; không còn đề xuất quy tắc vô dụng cho lệnh dùng biến, vòng lặp,
  nối lệnh, hoặc quy tắc đã được phép.
- Lỗi đăng nhập/API chỉ hiện một lần; nút gửi khi chưa có ghi chú ghi "Gửi ghi chú"; lời nhắn kèm ghi chú review không
  còn luôn yêu cầu agent sửa và render lại khi bạn chỉ hỏi.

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
