# Kiến trúc Clipwright

## Tổng quan

```
┌──────────────────────────── Clipwright (Tauri 2) ─────────────────────────────┐
│  React UI (src/)                         Rust core (src-tauri/src/)           │
│  ─ Kho mẫu, Studio, Tri thức, Cài đặt     ─ workspace.rs  file, cây thư mục    │
│  ─ MediaReview (vẽ ghi chú)    invoke →   ─ vcs.rs        git (libgit2)        │
│  ─ ChatPanel (agent)           ← events   ─ library.rs    nhập + chuẩn bị video│
│  ─ CodeMirror, diff                       ─ media.rs      ffmpeg/ffprobe       │
│                                           ─ agent.rs      Claude Code process  │
│                                           ─ tools.rs      dò công cụ, shim     │
└───────────────┬────────────────────────────────────┬──────────────────────────┘
                │ asset:// (video, ảnh)              │ spawn (stdin/stdout JSONL)
        Workspace (thư mục riêng, git)        claude -p --input/output-format stream-json
                                              ├─ skills .claude/skills, AGENTS.md
                                              ├─ ffmpeg, yt-dlp, codex, gemini (PATH + shim)
                                              └─ ArtCraft CLI / MCP (giới hạn trong workspace)
```

Nguyên tắc:

- **Workspace là nguồn sự thật.** Mọi thứ là file thường (markdown, JSON, video) mà cả người và agent đọc được.
  App không có database; trạng thái nội bộ nằm trong `.clipwright/` (bị git bỏ qua).
- **Agent làm, người duyệt.** Agent sửa file trực tiếp nhưng không được commit (luật cấm trong cấu hình quyền và
  system prompt). Người dùng xem diff và lưu phiên bản trong mục Tri thức.
- **Không khoá vào một ngách.** Skill, kiến thức, mẫu brief đều là file người dùng sửa được; app không mã hoá
  cứng quy trình nội dung.

## Backend (Rust)

| Module | Vai trò |
|---|---|
| `state.rs` | `AppState`: cài đặt, workspace đang mở, watcher, danh sách công cụ, agent, job |
| `settings.rs` | Cài đặt cấp app (`<config>/settings.json`): ngôn ngữ, giao diện, đường dẫn công cụ, agent |
| `workspace.rs` | Mở/tạo workspace, bung template (`templates/workspace`, nhúng bằng `include_dir`), cây thư mục, thao tác file |
| `watcher.rs` | `notify` + debounce, phát `workspace://changed` (bỏ qua `.git`, cache, frames) |
| `vcs.rs` | libgit2: status, commit theo đường dẫn, log theo file, diff, khôi phục, hoàn tác, tag |
| `tools.rs` | Dò Claude Code, Codex, Gemini, FFmpeg, yt-dlp, whisper.cpp, Git, Bash, 8 CLI ArtCraft (PATH, vị trí quen thuộc, registry); tạo shim; kiểm tra đăng nhập Claude Code (`claude auth status --json`) và Codex (`codex login status`), có giới hạn thời gian |
| `media.rs` | ffprobe, trích khung hình (JPEG), tìm cảnh cắt (`select=gt(scene)`), loudness (`ebur128`), contact sheet (`image` + `ab_glyph`) |
| `library.rs` | Nhập từ file/link, pipeline chuẩn bị (job có tiến độ), phụ đề → transcript, whisper.cpp |
| `review.rs` | Ghi chú review lưu cạnh media: `<file>.review.json` |
| `agent.rs` | Quản lý tiến trình Claude Code theo hội thoại, lưu sự kiện JSONL, quyền, MCP |
| `dialogs.rs` | Hộp thoại chọn file bằng `rfd` (xem "Quyết định" bên dưới) |

Mọi đường dẫn từ UI là đường dẫn tương đối trong workspace và đi qua `util::normalize_rel`, từ chối `..`,
đường dẫn tuyệt đối và ký tự ổ đĩa. Asset protocol chỉ được mở cho thư mục workspace.

Tiến trình con trên Windows luôn chạy với `CREATE_NO_WINDOW` để không hiện cửa sổ console.

## Pipeline "cho agent xem video"

1. `ffprobe` → thời lượng, kích thước (đã tính xoay), fps, codec.
2. `ffmpeg … select='gt(scene,0.3)',showinfo` trên bản thu nhỏ → mốc cắt cảnh → danh sách cảnh.
3. Kế hoạch khung hình: 0–3 giây mỗi 0,5 giây (hook), một khung sau mỗi điểm cắt, thêm mẫu mỗi 3 giây trong cảnh dài,
   khung cuối (CTA); bỏ khung quá gần nhau; tối đa 72 khung.
4. Contact sheet 4×4, mỗi ô có nhãn `#số mm:ss.s`.
5. Loudness tích hợp, LRA, true peak.
6. Lời thoại: phụ đề tải kèm (yt-dlp) hoặc whisper.cpp nếu đã cấu hình model.
7. `manifest.json` gom tất cả, đường dẫn tương đối từ gốc workspace để agent `Read` trực tiếp.

Skill `video-analysis` hướng dẫn agent đọc manifest, xem contact sheet, viết `analysis.md` và `analysis.json`
(các "điểm đáng học" có `area`, `time`). UI đọc `analysis.json` để hiển thị lựa chọn trọng tâm.

## Tích hợp agent

```
claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages
       --permission-mode acceptEdits|auto|bypassPermissions
       --settings .clipwright/agent/settings.json      # allow/deny rules
       --mcp-config .clipwright/agent/mcp.json --strict-mcp-config
       --append-system-prompt-file .clipwright/agent/prompt-<thread>.md
       [--model …] [--resume <session_id>]
```

- Mỗi hội thoại (`.clipwright/threads/<id>.json` + `<id>.jsonl`) gắn với một "chủ đề": thư mục video mẫu,
  thư mục dự án, hoặc cả workspace.
- Tiến trình sống qua nhiều lượt; tin nhắn mới được ghi vào stdin dạng JSONL (text + ảnh base64).
- Sự kiện stdout được rút gọn (chuỗi rất dài bị cắt), lưu vào JSONL (trừ `stream_event`) và phát lên UI
  qua `agent://event`. Cùng một reducer (`src/features/agent/reducer.ts`) dựng hội thoại khi chạy trực tiếp và
  khi mở lại lịch sử.
- Trạng thái đang chạy: `agent_send` đặt busy và phát `clipwright_status: running`; `result` xoá busy. Claude Code
  có thể tự bắt đầu lượt mới sau `result` (ví dụ khi tác vụ nền như render xong). Khi tiến trình đang rảnh mà nhận
  sự kiện chỉ có trong một lượt (`system/init`, `stream_event`, `assistant`, `user`), backend cũng đặt busy và phát
  `running`. Sự kiện ghi sổ giữa các lượt (`system/task_summary`, `task_notification`, `background_tasks_changed`…)
  thì không.
- MCP ArtCraft chạy headless qua stdio, giới hạn trong workspace (`--automation-read-root/--automation-write-root`,
  hoặc `--read-root/--write-root` với TextureCraft, MaterialCraft). PhotoCraft không có cờ `--headless`.
- Dừng: Unix gửi SIGINT tới process group (lượt hiện tại kết thúc, tiến trình còn sống); Windows kết thúc cây
  tiến trình, lượt sau dùng `--resume`.
- Quyền: chế độ Tiêu chuẩn = `acceptEdits` + danh sách lệnh cho phép (ffmpeg, yt-dlp, codex, node, các CLI ArtCraft…)
  + danh sách cấm (git commit/add/push/reset/checkout…, AskUserQuestion). Khi kết quả có `permission_denials`,
  UI gợi ý quy tắc (`Bash(<lệnh> *)`) và cho phép một chạm.
- PATH của agent = thư mục shim (`<app data>/bin`, script gọi tới file chạy thật) + PATH hệ thống, để không phải
  thêm cả thư mục ứng dụng (kèm DLL) vào PATH.

## Frontend

- React 19 + TypeScript, Tailwind CSS 4 (biến CSS cho sáng/tối), Radix primitives, TanStack Query (dữ liệu backend),
  Zustand (trạng thái UI, hội thoại, job), CodeMirror 6 (editor, YAML frontmatter, diff hợp nhất),
  react-markdown, react-resizable-panels, cmdk, sonner, i18next.
- `useGlobalEvents` nối sự kiện backend vào store và làm mới query khi file thay đổi.
- `MediaReview` vẽ trên SVG theo pixel của khung hình hiển thị, lưu toạ độ chuẩn hoá 0–1. Khi gửi cho agent,
  khung hình được trích bằng ffmpeg (chính xác từng khung, không phụ thuộc codec của webview) rồi vẽ chú thích
  bằng canvas.

## Định dạng dữ liệu

| File | Nội dung |
|---|---|
| `.clipwright/workspace.json` | Đánh dấu workspace |
| `library/<id>/item.json` | Nguồn, thông tin media, tag, ghi chú, trạng thái chuẩn bị, trọng tâm |
| `library/<id>/manifest.json` | Cảnh, khung hình, contact sheet, âm thanh, lời thoại, nguồn |
| `library/<id>/transcript.json` | `{ source, language, segments[{start,end,text}] }` |
| `<media>.review.json` | `{ version, media, annotations[] }` — schema ở `src/features/review/types.ts` |
| `.clipwright/threads/<id>.json/.jsonl` | Metadata hội thoại và sự kiện |

## Quyết định

- **Tauri 2 + React** thay vì UI thuần Rust: video player, vẽ chú thích, editor markdown và chat cần hệ sinh thái web;
  lõi vẫn là Rust.
- **`rfd` trực tiếp** cho hộp thoại file: `tauri-plugin-dialog` 2.8 còn dùng rfd 0.17 (gtk-sys 0.18) xung đột với
  Tauri 2.13 (gtk 0.19). Tauri 2.13 cần giữ vì có bản sửa phát video qua `asset://` trên Linux.
- **Claude Code CLI trực tiếp** thay vì Agent SDK sidecar: không cần mang theo Node runtime, dùng đúng phiên đăng nhập
  của người dùng. Giới hạn: phê duyệt quyền "sống" giữa lượt chưa có (dùng cơ chế cấp quyền rồi tiếp tục).
- **git cho tri thức**: lịch sử, diff, khôi phục, tag là chuẩn đã có; người dùng không cần biết git.
- **Media không vào git** (`.gitignore` của workspace); chỉ file chữ được lưu phiên bản.
