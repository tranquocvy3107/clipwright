# Lộ trình

Mục tiêu gần: làm ra video ngắn chất lượng cao cho TikTok affiliate với người dùng là người duyệt và góp ý.
Mục tiêu xa: tự động hoá sản xuất, đăng bài, quản lý kênh và hoa hồng.

## v0.1 — Nền móng (đã xong)

- Workspace có phiên bản, bộ skill khởi đầu.
- Kho mẫu: nhập, chuẩn bị cho agent xem, phân tích, chọn trọng tâm, rút bài học.
- Tri thức: editor, diff, lưu phiên bản, lịch sử, khôi phục, nhãn, kho skill cộng đồng.
- Studio: dự án + brief, review video/ảnh bằng ghi chú vẽ tay, gửi cho agent.
- Agent Claude Code, công cụ, ArtCraft (CLI + MCP), sáng/tối, Việt/Anh, CI và bộ cài Windows/Linux.

## v0.2 — Vòng sản xuất khép kín

- **So sánh phiên bản render**: xem v2 cạnh v3 (A/B, đồng bộ thời gian), ghi chú nào đã được sửa.
- **Truy vết**: mỗi bản render ghi lại commit của bộ skill đã dùng, để biết thay đổi skill nào làm video tốt/xấu đi.
- **Mẫu dự án**: Remotion/HyperFrames starter dựng sẵn khung 1080×1920, phụ đề, nhạc; agent chỉ việc điền nội dung.
- **Phê duyệt trực tiếp**: agent hỏi quyền hoặc hỏi lựa chọn ngay trong chat (MCP tool của Clipwright), không phải chạy lại.
- **MCP server của Clipwright** cho agent: đọc ghi chú review, danh sách video mẫu, trạng thái dự án.
- **Cài whisper.cpp một chạm** (tải binary + model, mặc định large-v3-turbo); tuỳ chọn Gemini để nghe nhạc nền, giọng.
- **Form brief**: nhập sản phẩm, link, ảnh, giọng đọc bằng form thay vì markdown; tải ảnh sản phẩm từ link.
- **Kiểm tra chất lượng tự động** theo checklist: loudness, vùng an toàn, độ dài hook, độ phân giải.

## v0.3 — Kênh và xuất bản

- Kênh TikTok: mỗi kênh một ngách, persona, phong cách, lịch đăng; workspace hoặc thư mục theo kênh.
- Hàng đợi xuất bản, caption + hashtag, ảnh bìa.
- Quản lý sản phẩm affiliate: link, hoa hồng, hiệu quả theo video.
- Báo cáo: lượt xem, giữ chân, chuyển đổi theo kênh và theo bộ skill.

## v1.0 — Tự động hoá

- Sản xuất hàng loạt từ danh sách sản phẩm/chủ đề, người dùng chỉ duyệt.
- Học vòng lặp: số liệu kênh → bài học → đề xuất cập nhật skill.
- Tự cập nhật app (Tauri updater) và ký số bộ cài.

## Skill cộng đồng cần đánh giá thêm

| Skill | Ghi chú |
|---|---|
| Remotion Agent Skills | Dựng video bằng React; giấy phép Remotion (miễn phí ≤ 3 người) |
| HyperFrames (HeyGen) | HTML/GSAP/Three.js → MP4, Apache-2.0 |
| video-shotcraft | 100+ công thức cảnh quay sản phẩm, Apache-2.0 |
| rea-video | Phân tích ngược video theo cảnh |
| claude-video | Cho Claude xem video (khung hình + lời) |
| ffmpeg-skill | ~40 thao tác FFmpeg, mẫu xuất TikTok |
| clipkit.dev | Chưa xác minh được nguồn, cần link chính xác |
