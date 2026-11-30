---
name: video-analysis
description: Phân tích một video mẫu trong library/ mà Clipwright đã chuẩn bị (manifest, khung hình, contact sheet, lời thoại) để bóc tách hook, cấu trúc, nhịp dựng, hình ảnh, âm thanh và cách chèn sản phẩm. Dùng khi người dùng yêu cầu phân tích video mẫu.
---

# Phân tích video mẫu

## Đầu vào

`library/<id>/manifest.json` gồm:

- `media`: thời lượng, kích thước, fps.
- `shots`: các cảnh cắt (bắt đầu, kết thúc, độ dài).
- `frames`: khung hình đã trích, kèm thời điểm và lý do (`hook`, `shot`, `sample`, `end`).
- `sheets`: contact sheet 4×4; mỗi ô có nhãn `#số mm:ss.s` trùng với `frames[].index`.
- `audio`: loudness (LUFS, true peak).
- `transcript`: lời thoại nếu có (`library/<id>/transcript.json`).
- `source`: link gốc, mô tả, hashtag, số liệu tương tác (nếu nhập từ link).

## Cách "xem" video

1. Đọc `manifest.json`.
2. Xem toàn bộ contact sheet theo thứ tự (Read từng file trong `sheets`).
3. Xem kỹ các khung hình `reason = hook` (3 giây đầu) ở độ phân giải gốc.
4. Đọc transcript và đối chiếu mốc thời gian với khung hình.
5. Nếu không có transcript mà `gemini` có trên PATH, có thể lấy lời thoại và mô tả âm thanh:
   `gemini -p "@library/<id>/source.mp4 Chép lời thoại kèm mốc thời gian; mô tả nhạc nền, giọng đọc, hiệu ứng âm thanh"`.
   Video sẽ được gửi lên Google, nên chỉ làm với video công khai.
6. Cần xem một thời điểm chưa có khung hình:
   `ffmpeg -ss <giây> -i library/<id>/source.mp4 -frames:v 1 -vf scale=768:-2 library/<id>/frames/extra_<giây>.jpg`.

## Đầu ra 1: `library/<id>/analysis.md`

Dùng đúng cấu trúc sau:

```markdown
# <Tiêu đề ngắn mô tả video>

## Tóm tắt
3–5 câu: video nói gì, cho ai, vì sao giữ chân được người xem.

## Thông số
Thời lượng, số cảnh, độ dài cảnh trung bình, tỉ lệ khung, loudness.

## Hook (0–3s)
Chữ trên màn hình, lời thoại, hình ảnh, kỹ thuật giữ chân; vì sao hiệu quả.

## Cấu trúc và kịch bản
| Đoạn | Thời gian | Mục đích | Nội dung |

## Nhịp dựng và chuyển cảnh

## Phong cách hình ảnh
Màu, ánh sáng, bố cục, chữ/phụ đề, loại hình ảnh (quay thật, ảnh AI, 3D, motion graphics, code).

## Âm thanh
Giọng, nhạc, SFX, cách mix.

## Sản phẩm và cách chèn
Thời điểm, câu chuyển ý, mức độ lộ liễu, lời kêu gọi (CTA).

## Điểm đáng học (xếp hạng)

## Cách tái tạo bằng công cụ của chúng ta
Mỗi cảnh làm bằng gì: Remotion, HyperFrames, EffectCraft, ảnh Codex, 3D…
```

Gắn mốc `mm:ss.s` cho mỗi nhận định khi có thể. Phân biệt rõ điều quan sát được với suy đoán.

## Đầu ra 2: `library/<id>/analysis.json`

```json
{
  "summary": "Một câu tóm tắt",
  "niche": "ngách/chủ đề",
  "format": "định dạng video",
  "suggestions": [
    { "id": "hook-cau-hoi", "area": "hook", "title": "Hook câu hỏi + cận cảnh macro", "detail": "…", "time": 0.5 }
  ]
}
```

- 5–10 `suggestions`, mỗi mục là một "điểm đáng học" cụ thể để người dùng chọn đào sâu.
- `area` chỉ dùng: `hook`, `script`, `editing`, `motion`, `visual`, `typography`, `audio`, `voice`, `product`, `niche`, `pacing`, `cta`.
- `time` là giây (số) hoặc `null`.

## Không làm

- Không sửa skill hay knowledge ở bước này. Việc đó thuộc skill `learning-extraction`.
