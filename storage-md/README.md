# Tài liệu Storage của Writer Studio: cách nạp

File này dành cho người nạp, **không upload lên Storage**. Mọi file khác trong `storage-md/` chỉ chứa phần AI đọc. Tool không đọc thư mục này; tài liệu chỉ có tác dụng sau khi upload lên Storage.

Tên thương hiệu trong toàn bộ tài liệu là **F.Learning**, theo brand docs. Muốn đổi thì tìm và thay trong cả hai thư mục.

## Skills & Rules (`page-type-playbook/`)

| File | Nhóm | Tick ở |
| --- | --- | --- |
| `standards-seo-writing-rules.md` | Standards | G2, G3 (thêm G1 nếu muốn meta description theo `R-M2`) |
| `playbook-page-type-outlines.md` | Playbooks | Chỉ G2. Ô Outline structure hiện 4 lựa chọn T1–T4 |
| `standards-seo-qc-checklist.md` | Standards | Chỉ G3 |

## Knowledge Base · Domain Knowledge (`brand-context/`)

| File | Type | Vai trò | Tick ở |
| --- | --- | --- | --- |
| `positioning-brand-foundation.md` | `positioning` | Brand context (gửi nguyên văn) | G1, G2, G3 |
| `brand-voice.md` | `brand_voice` | Brand context (gửi nguyên văn) | G1, G2, G3 |
| `fact-sheet-approved-claims.md` | `approved_claim` | Evidence (gửi nguyên văn) | G1, G2, G3 |
| `client-insight-library.md` | `client_insight` | Evidence | G1, G2, G3 |
| `concept-framework.md` | `framework` | Evidence | G1, G2, G3 |
| `services-industries-terminology.md` | `reference` | Evidence | G1, G2, G3 |
| `audience-buyer-personas.md` | `reference` | Evidence | G1 |
| `competitor-landscape.md` | `reference` | Evidence | G1 |
| `competitor-profiles-toplist.md` | `reference` | Evidence | G2, G3 |

Brand context khoảng 8k ký tự (giới hạn của bước review là 20k). Standards ở G3 khoảng 24k (giới hạn 40k).

Nguồn gốc: 14 file trong `Brand context/md/` được gộp thành 7 file (basic info + positioning + business goals; voice + blog voice cũ; fact sheet cũ + claims + danh sách client; client insight library + cases; concept library + concept ownership; services + terminology + industry; personas; competitor research), cộng với competitor profiles cũ.

## Quy tắc về client đã áp dụng

- Khách có dự án công bố (cột "Published on site" = Yes, portfolio, case study trong bài đã đăng): được nêu tên và mô tả công việc.
- Khách chỉ có logo (NHS, NYU Langone Health, King's College London, Boehringer Ingelheim, Cengage, Back Market): chỉ nêu tên trong danh sách client, không gắn với dự án.
- Khách chưa công bố: chỉ mô tả ẩn danh theo ngành. Đã bỏ toàn bộ trích lời khách, tên cá nhân và số liệu nội bộ.

## Settings › Workflow rules

- Tiêu đề mục kết luận: `Where to Start`
- Mở bài: 80–150 từ, đúng 2 đoạn
- Số câu tối đa mỗi đoạn: 4
- Độ dài kết luận: 5%
- H1 chứa keyword chính: bật
- Phân tích đối thủ: bật

## Chọn dạng bài khi tạo batch

- Chọn một khung (T1–T4) cho cả batch, hoặc **"Tự chọn theo keyword"**: G1 chọn khung cho từng topic theo intent của keyword.
- Ghi nhãn ở dòng topic trong Content Plan để chốt dạng bài cho topic đó, ví dụ `[T3] 2D vs 3D Animation for Training`. Nhãn thắng cả hai chế độ trên và được bỏ khỏi tiêu đề bài.

Độ dài bài không đặt trong Settings: AI lập outline với số từ cho từng section, độ dài bài = tổng các section + mở bài + kết bài. Dạng bài của cả batch là khung outline chọn lúc tạo batch; G1 viết Article Spec theo đúng dạng bài đó.

## Việc chủ sở hữu cần chốt

Mục "Not confirmed" trong fact sheet: tổng số dự án ("400+" chưa xác minh), số team hoặc tổ chức đã phục vụ, giá 2D/3D theo phút, giá freelancer. Khi chốt, ghi vào phần tương ứng của fact sheet và xoá khỏi mục này.

Cũng cần xác nhận trạng thái công bố của các client chỉ có trong danh sách nội bộ (Marshall Cavendish, One QBE, Loon, Bon, Cargoful, Exp Design). Hiện chúng không được nêu tên trong bài.

## Giới hạn đã biết

- File outline được gửi nguyên văn ở G2 (AI nhận cả 4 khung). Có thể sửa code để chỉ gửi khung đã chọn.
