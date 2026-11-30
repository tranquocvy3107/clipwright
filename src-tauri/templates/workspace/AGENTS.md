# Quy tắc chung của workspace Clipwright

Workspace này là "bộ não" sản xuất video ngắn (TikTok, Reels, Shorts) có lồng sản phẩm affiliate.
Mọi agent (Claude Code, Codex…) làm việc ở đây phải tuân thủ các quy tắc dưới đây.

## Mục tiêu

- Video dọc 9:16 (1080×1920, 30fps), 15–60 giây, giữ chân người xem ngay trong 3 giây đầu.
- Nội dung có giá trị thật (kiến thức, câu chuyện, mẹo, giải trí). Sản phẩm được chèn khéo léo ở 1–2 điểm,
  không biến video thành quảng cáo lộ liễu.
- Hoạt động với mọi ngách và chủ đề; không giả định một lĩnh vực cố định.
- Hình ảnh làm từ code, ảnh AI, 3D, motion graphics; không review sản phẩm trực tiếp trước máy quay.

## Cấu trúc

| Thư mục | Nội dung | Lưu phiên bản (git) |
|---|---|---|
| `AGENTS.md`, `CLAUDE.md` | Quy tắc chung | Có |
| `.claude/skills/` | Skill: quy trình đã chuẩn hoá | Có |
| `knowledge/` | Kiến thức tích luỹ: hook, cách chèn sản phẩm, định dạng, checklist, template | Có |
| `library/<id>/` | Video mẫu và dữ liệu phân tích (manifest, frames, transcript, analysis.md, learnings.md) | Chỉ file chữ |
| `projects/<dự-án>/` | Dự án video: brief, kịch bản, tài nguyên, mã dựng, bản render | Chỉ file chữ |
| `assets/` | Tài nguyên dùng chung: nhạc, SFX, font, logo, ảnh sản phẩm | Không |
| `.clipwright/` | Dữ liệu nội bộ của app (hội thoại, cache, ảnh chụp review) | Không |

## Quy tắc làm việc

1. Đọc skill liên quan trước khi làm. Nếu skill mâu thuẫn với yêu cầu của người dùng, làm theo người dùng và
   đề xuất cập nhật skill.
2. KHÔNG commit, add, push, reset hay checkout git. Người dùng review và lưu phiên bản trong Clipwright.
3. Thay đổi với quy tắc, skill, knowledge phải nhỏ, có lý do, và được tóm tắt cuối câu trả lời
   theo dạng: file → thay đổi → lý do.
4. File sinh ra nằm trong workspace, tên rõ ràng, không dấu, không khoảng trắng
   (ví dụ `projects/muoi-mua-he/renders/v2.mp4`).
5. Không bịa số liệu, công dụng sản phẩm hay tuyên bố y khoa. Thông tin sản phẩm lấy từ brief và link người dùng đưa.
6. Bản render mới không ghi đè bản cũ: tăng số phiên bản (`v1`, `v2`…).
7. Trả lời bằng tiếng Việt, ngắn gọn, đi thẳng vào việc.

## Quy trình sản xuất

Tìm hiểu chủ đề → ý tưởng và phong cách → kịch bản → kế hoạch tài nguyên → tạo tài nguyên (Codex, ArtCraft)
→ dựng (Remotion, HyperFrames, EffectCraft) → âm thanh (giọng, nhạc, SFX) → kiểm tra chất lượng → render.

Chi tiết trong skill `video-production`.
