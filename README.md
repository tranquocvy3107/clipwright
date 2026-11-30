<p align="center">
  <img src="app-icon.svg" width="88" alt="Clipwright" />
</p>

<h1 align="center">Clipwright</h1>

<p align="center">
  Studio desktop để <b>học từ video mẫu</b>, <b>quản lý skill có phiên bản</b> và <b>review video ngắn cùng AI agent</b>.<br/>
  <i>A desktop studio to learn from reference videos, keep versioned agent skills, and review short-form videos with an AI agent.</i>
</p>

<p align="center">
  <a href="https://github.com/tranquocvy3107/clipwright/releases">Tải bản cài đặt</a> ·
  <a href="docs/ARCHITECTURE.md">Kiến trúc</a> ·
  <a href="docs/ROADMAP.md">Lộ trình</a> ·
  <a href="CHANGELOG.md">Thay đổi</a>
</p>

---

Clipwright là app nội bộ cho quy trình làm video TikTok có lồng sản phẩm affiliate, trong đó **AI agent (Claude Code)
làm phần lớn việc sản xuất** còn con người chọn hướng, review và chỉnh sửa. Video được tạo từ code, ảnh AI, 3D,
motion graphics; sản phẩm được chèn khéo léo vào nội dung có giá trị (kiến thức, câu chuyện, mẹo, trend…).

![Review video mẫu: vẽ ghi chú theo mốc thời gian, agent phân tích](docs/screenshots/library-review.png)

## Tính năng

**Kho video mẫu**
- Nhập video từ file, kéo thả, hoặc dán link TikTok/YouTube/Reels (yt-dlp, kèm phụ đề nếu có).
- Tự động chuẩn bị cho agent "xem": tìm cảnh cắt, trích khung hình (dày ở 3 giây hook), contact sheet có nhãn thời
  gian, đo loudness, lời thoại (phụ đề gốc hoặc whisper.cpp).
- Agent phân tích theo skill: hook, cấu trúc, nhịp dựng, hình ảnh, âm thanh, cách chèn sản phẩm, rồi đề xuất
  "điểm đáng học". Bạn chọn trọng tâm (hook, hiệu ứng, cách chèn quảng cáo, ngách…), agent rút bài học và
  đề xuất cập nhật skill.

**Tri thức có phiên bản**
- Cây quy tắc (`AGENTS.md`), skill (`.claude/skills`), kiến thức (`knowledge/`) và bài học từ video mẫu.
- Editor markdown có xem trước, cảnh báo khi sửa thứ ảnh hưởng mọi video sau này.
- Mọi thay đổi (của bạn hay của agent) hiện trong tab **Thay đổi** với diff; lưu phiên bản kèm mô tả, xem lịch sử
  từng file, khôi phục bản cũ, gắn nhãn bộ quy tắc (`rules-v3`). Chạy trên git nhưng không cần biết git.
- Kho skill cộng đồng (Remotion, HyperFrames, video-shotcraft, rea-video, claude-video, ffmpeg-skill…): agent tự cài.

![Tri thức: lịch sử phiên bản và diff của skill](docs/screenshots/knowledge-versions.png)

**Studio**
- Dự án video với `brief.md` theo mẫu (sản phẩm, link, góc nội dung, hook, phong cách, giọng đọc).
- Trình review video và ảnh: ghim điểm, khung, elip, mũi tên, vẽ tay, đánh dấu đoạn thời gian (I/O), timeline có
  marker, bước từng khung hình, lớp phủ **vùng an toàn TikTok** và lưới 1/3.
- Gửi ghi chú cho agent: mỗi ghi chú kèm mốc thời gian, toạ độ chuẩn hoá và **ảnh khung hình đã vẽ chú thích**.

![Studio: review video và gửi yêu cầu sửa cho agent](docs/screenshots/studio-review.png)

**Agent**
- Dùng Claude Code trên máy (stream-json), mỗi hội thoại là một phiên có thể tiếp tục; xem từng bước agent làm
  (đọc file, chạy lệnh, dùng skill), chi phí và thời gian mỗi lượt.
- Quyền theo chế độ Tiêu chuẩn / Tự động / Toàn quyền; khi agent bị chặn, bấm "Cho phép và tiếp tục".
- Agent không bao giờ commit: mọi thay đổi skill chờ bạn review.
- Tích hợp **bộ ArtCraft** (EffectCraft, FilmCraft, SoundCraft, PhotoCraft, VectorCraft, AniCraft, TextureCraft,
  MaterialCraft): CLI có sẵn trên PATH của agent, MCP bật theo từng app, giới hạn trong workspace.
- Codex CLI để tạo ảnh (`$imagegen`), Gemini CLI để nghe hiểu video (tuỳ chọn).

**Ứng dụng**
- Windows và Linux, giao diện sáng/tối, tiếng Việt/English, bảng lệnh `Ctrl+K`.

## Cài đặt

1. Tải bộ cài ở trang [Releases](https://github.com/tranquocvy3107/clipwright/releases):
   Windows `.exe` (NSIS) hoặc `.msi`, Linux `.AppImage` hoặc `.deb`.
   Bản cài chưa ký số nên Windows SmartScreen có thể cảnh báo: chọn *More info → Run anyway*.
2. Cài công cụ cần thiết:
   - [Claude Code](https://code.claude.com) và **đăng nhập** (`claude` rồi `/login`).
   - [FFmpeg](https://ffmpeg.org) (Windows: `winget install Gyan.FFmpeg`).
3. Tuỳ chọn: `yt-dlp` (nhập từ link), Codex CLI (`npm i -g @openai/codex`, tạo ảnh), Gemini CLI,
   whisper.cpp + model ggml (chép lời), bộ ArtCraft.

Clipwright tự tìm các công cụ; xem và chỉnh ở **Cài đặt → Công cụ**.

## Bắt đầu nhanh

1. Tạo workspace (thư mục riêng tư, có sẵn bộ skill khởi đầu và lịch sử phiên bản).
2. **Kho mẫu** → nhập video → *Phân tích bằng agent* → chọn trọng tâm → *Rút bài học*.
3. **Tri thức** → xem diff các thay đổi agent đề xuất → lưu phiên bản.
4. **Studio** → *Dự án mới* → điền brief → *Gửi brief cho agent* → review bản render, vẽ ghi chú, gửi sửa.

## Cấu trúc workspace

```
<workspace>/
  AGENTS.md, CLAUDE.md     quy tắc chung cho agent
  .claude/skills/          skill (quy trình đã chuẩn hoá)
  knowledge/               hook, cách chèn sản phẩm, định dạng, checklist, mẫu brief
  library/<id>/            video mẫu + manifest, khung hình, analysis.md, learnings.md
  projects/<dự-án>/        brief, kịch bản, tài nguyên, mã dựng, renders/v1.mp4…
  assets/                  nhạc, SFX, font, ảnh sản phẩm dùng chung
  .clipwright/             dữ liệu nội bộ (hội thoại, cache) — không lưu vào git
```

Repo này chỉ chứa mã nguồn app. Workspace (skill, kiến thức, link sản phẩm, video) là dữ liệu riêng của bạn,
nằm ngoài repo; có thể đẩy lên một repo **private** nếu muốn sao lưu.

## Phát triển

Yêu cầu: Rust (stable), Node.js 22+, pnpm 11, và [phụ thuộc hệ thống của Tauri](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm tauri dev        # chạy app ở chế độ phát triển
pnpm check            # typecheck + lint + test + kiểm tra bản dịch
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
pnpm tauri build      # tạo bộ cài cho hệ điều hành hiện tại
```

Phát hành: cập nhật `version` trong `package.json` và `src-tauri/Cargo.toml`, ghi `CHANGELOG.md`, rồi đẩy tag
`vX.Y.Z`; GitHub Actions build bộ cài Windows và Linux và tạo Release.

## English summary

Clipwright is a Tauri 2 (Rust + React) desktop app. It imports reference videos and prepares them so an AI agent
can "watch" them (scene cuts, frames, labelled contact sheets, loudness, transcripts); runs Claude Code headless as
its agent; keeps rules, skills and knowledge under git with a review-and-commit UI; and offers a frame-accurate
video/image review tool whose annotations are sent to the agent as annotated frames plus normalized coordinates.
It integrates the ArtCraft suite (CLI and MCP), Codex (image generation) and FFmpeg. Windows and Linux, light/dark,
Vietnamese/English. MIT licensed.

## Giấy phép

[MIT](LICENSE). Clipwright không liên kết với Anthropic, OpenAI, TikTok hay ArtCraft.
