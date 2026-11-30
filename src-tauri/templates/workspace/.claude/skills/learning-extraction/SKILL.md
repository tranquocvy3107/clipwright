---
name: learning-extraction
description: Rút bài học từ một video mẫu đã phân tích theo các khía cạnh người dùng chọn (hook, kịch bản, hiệu ứng, cách chèn sản phẩm…), ghi learnings.md và đề xuất cập nhật skill, knowledge. Dùng sau khi người dùng chọn trọng tâm trong Clipwright.
---

# Rút bài học và cập nhật tri thức

## Đầu vào

- `library/<id>/analysis.md`, `analysis.json`, `manifest.json`.
- Trọng tâm người dùng chọn (các khía cạnh) và ghi chú của họ, có trong tin nhắn.

## Các bước

1. Với từng khía cạnh được chọn, mô tả kỹ thuật cụ thể: cái gì, ở mốc thời gian nào, vì sao hiệu quả.
   Xem lại khung hình liên quan nếu cần.
2. Ghi `library/<id>/learnings.md`, mỗi khía cạnh một mục:
   - **Quan sát**: điều thấy được trong video (có mốc thời gian).
   - **Nguyên tắc**: quy luật tổng quát rút ra.
   - **Cách áp dụng**: làm lại bằng công cụ của chúng ta như thế nào (tham số, bước).
   - **Ví dụ cho ngách khác**: 2 ví dụ ở hai ngách khác nhau.
3. Cập nhật tri thức khi bài học mới và có giá trị dùng lại:
   - `knowledge/hooks.md`, `knowledge/product-bridges.md`, `knowledge/formats.md`, `knowledge/quality-checklist.md`,
     hoặc tạo file mới trong `knowledge/`.
   - Sửa skill trong `.claude/skills/` khi bài học thay đổi quy trình (thêm bước kiểm tra, đổi tham số mặc định…).
   - Ghi nguồn ở cuối mục: `(nguồn: library/<id>)`.
4. Giữ thay đổi nhỏ. Không xoá nội dung cũ trừ khi nó sai. Không lặp lại điều đã có.
5. Kết thúc bằng danh sách thay đổi (file → thay đổi → lý do) để người dùng review và lưu phiên bản
   trong mục Tri thức của Clipwright.

## Nguyên tắc

- Một bài học là một nguyên tắc rõ ràng kèm ví dụ. Tránh câu chung chung như "làm video hấp dẫn hơn".
- Ghi mức tin cậy: rút ra từ 1 video hay đã thấy lặp lại ở nhiều video.
- Bài học phải dùng được cho nhiều ngách, không bó hẹp vào chủ đề của video mẫu.
