---
id: writer-studio-user-guide
layer: design
status: canonical
projectId: writer-studio
verified_source_commit: 1970c3201ccdb6f7e0dd7c83711a569b0dca6963
verified_on: 2026-10-28
source_paths: [src/App.tsx, src/components/ActivityLauncher.tsx, src/components/workspace/Step2CoreIdea.tsx, src/components/workspace/Step3Outline.tsx, src/components/workspace/Step4Draft.tsx, src/components/BatchActivity.tsx]
---
# Hướng dẫn sử dụng Writer Studio

## Luồng chính
Writer Studio hỗ trợ **Content Plan → Article Spec / Core Idea → Outline → Draft & Audit/QC**. Giao diện bài viết hiển thị ba bước; tên component và số bước lưu trữ cũ không phải số bước người dùng cần làm. Có thể viết từng bài hoặc chạy batch từ Content Plan.

Hướng dẫn đối chiếu source ở commit ghi trên; không mô tả các màn hình EB/Gate của Intercom Writer Studio. Hai app có thư viện và workflow riêng.

## 1. Đăng nhập và chuẩn bị
- Đăng nhập tài khoản của app. Nếu quên mật khẩu, dùng chức năng khôi phục được cung cấp hoặc liên hệ người quản trị; không gửi mật khẩu/API key trong feedback.
- Trong Settings, **Workflow AI** chọn model và context cho từng bước; **AI Models** quản lý model/provider; tài liệu (Knowledge Base, Skills & Rules), Website Inventory và Action Plan cũ nằm ở mục **Storage** trên sidebar; Workflow AI còn chứa phần quy tắc workflow.
- Chuẩn bị Knowledge Base đúng chủ đề và nguồn tin trước khi viết. Content Plan định hướng bài; Rules hướng dẫn cách viết; chúng không tự trở thành bằng chứng cho các khẳng định thực tế.

## 2. New activity và Content Plan
1. Mở **New activity**, nhập Content Plan bằng cách dán nội dung hoặc nguồn/file được giao diện hỗ trợ. Chọn đúng loại bài, như comparison SEO hoặc editorial originality.
2. Kiểm tra các mục đã nhập rồi chọn bài cần viết. Nguồn Google Docs/Sheets cần có quyền truy cập thích hợp; chỉ nhập URL không bảo đảm app đọc được nội dung.
3. Mở bài từ Content Plan để vào pipeline. Nếu mục đã có bài liên kết, mở lại kết quả thay vì tạo một bài mới chỉ để đọc.
4. Có thể xem lại lịch sử Content Plan. Đọc xác nhận trước khi xóa; plan đã có bài liên kết có thể bị chặn xóa để bảo toàn dữ liệu.

## 3. Bước 1: Article Spec và Core Idea
- Kiểm tra yêu cầu bài, từ khóa, loại nội dung và nguồn được dùng. Bấm **Lấy đề xuất / Đề xuất lại** để tạo các ý tưởng phù hợp dữ liệu hiện tại.
- Đọc đề xuất, chọn **Chọn ý tưởng này** để lưu lựa chọn. Lựa chọn đã lưu là đầu vào cho outline.
- Nếu đổi nguồn, model hoặc ý tưởng sau khi đã có kết quả, xem cảnh báo kết quả cũ và chủ động tạo lại bước phụ thuộc khi cần. Không hiểu một output cũ là đã cập nhật theo cấu hình mới.
- Khi chỉ một phần đề xuất hợp lệ, kiểm tra phần đã có và điều kiện tiếp tục được app hiển thị, thay vì mặc định mọi kết quả đều mất.

## 4. Bước 2: Outline
- Bấm **Tạo outline / Tạo lại outline**, đọc bố cục và chỉnh sửa các mục cần thiết.
- Đối chiếu nguồn, luận điểm và bằng chứng trong outline trước khi viết. Không bổ sung số liệu hoặc liên kết chỉ vì AI gợi ý mà chưa có nguồn phù hợp.
- Bài Editorial chạy hết G1–G3 như bài SEO, không còn bước phê duyệt outline; bước tự duyệt G2 kiểm tra thêm góc nhìn Editorial (thesis, brand POV, information gain). Người kiểm soát ở Human review sau AI Approval.
- Khi tạo lại thất bại, kết quả đã lưu có thể vẫn còn; phân biệt bản cũ với kết quả mới và trạng thái đang chạy.

## 5. Bước 3: Draft và kiểm tra chất lượng
1. Tạo draft từ ý tưởng/outline đã chọn. Đọc toàn bài rồi mở chế độ chỉnh sửa khi cần.
2. Kiểm tra **Universal QC**, mở chi tiết mục cảnh báo hoặc chưa đạt. QC và semantic review có thể ở trạng thái thiếu, cũ hoặc chưa hoàn tất; tải lại trang không tự khắc phục nguyên nhân.
3. Dùng kiểm tra lại hoặc sửa có chủ đích sau khi bổ sung nguồn/sửa nội dung. Mỗi lần tạo hoặc sửa bằng AI có thể phát sinh chi phí; tránh gửi lại liên tục khi một lượt đang chạy.
4. Chỉ đánh dấu hoàn tất khi các kiểm tra bắt buộc của bản hiện tại đã đạt và trạng thái đã được lưu. Cảnh báo tham khảo không mặc định đồng nghĩa chặn hoàn tất; xem loại và thông báo thực tế.

Phần mở đầu được hiển thị đầy đủ. Quy tắc viết hướng đến một đoạn 60–85 từ tiếng Anh (mặc định; đổi ở Settings › Workflow rules › G3), thường khoảng 5–6 dòng desktop; số dòng thay đổi theo chiều rộng màn hình, không phải cơ chế cắt dữ liệu. Việc đổi dấu “—” thành “-” khi hiển thị/copy/TXT không tự ghi đè text gốc đã lưu.

## 6. Copy, xuất và mở lại bài
- **Copy nội dung** sao chép bài; **Copy bài + SEO brief** kèm phần brief; **Tải .txt** tải nội dung text. Thao tác copy không tự xuất bản lên website hay tạo Google Doc.
- Khi đang chỉnh sửa, kiểm tra nội dung trước khi copy/export; app dùng bản chỉnh sửa hiện hành theo luồng của Draft.
- Mở lại bài đã lưu từ sidebar/lịch sử hoặc mục Content Plan liên kết để xem ý tưởng, outline, draft và QC. Không cần generate lại chỉ để xem kết quả.
- Nếu dữ liệu sau reload khác bản vừa thao tác, kiểm tra trạng thái lưu và thông báo lỗi trước khi tiếp tục chỉnh hoặc chạy AI.

## 7. Chạy nhiều bài bằng batch
- Chọn các mục trong Content Plan và kích thước batch được cung cấp: **5 / 10 / 15 / 20**.
- Theo dõi trạng thái từng mục: queued, running, paused, failed, completed. Tổng trạng thái batch không thay thế kết quả của từng bài.
- **Pause / Resume** cần chờ server xác nhận. Trong lúc batch đang sở hữu bài, app hạn chế thao tác AI thủ công trùng để tránh ghi đè.
- Retry mục lỗi thay vì chạy lại toàn bộ mục đã xong. Mở pipeline của từng bài để đọc/sửa khi trạng thái cho phép; tải draft khi đã có kết quả.

**Website Inventory** nằm riêng trên sidebar (chỉ admin), dùng bảng giống Storage: nhóm theo trạng thái, bấm một dòng để mở panel chi tiết trang (bật/tắt Internal link, sửa loại trang, topics, services, **Quét lại & làm mới summary**, xoá), tick nhiều dòng để xoá cùng lúc hoặc bấm **Quét lại & làm mới summary** trên thanh thao tác để quét lại các trang đã chọn. Quét lại kiểu này luôn cho AI viết summary mới, kể cả khi nội dung trang không đổi; nút **Quét lại tất cả** trong Thêm trang vẫn giữ summary cũ cho trang không đổi. Nếu AI không viết được summary mới (lỗi hoặc hết lượt trong ngày), trang giữ summary cũ. Bấm **Thêm trang** để nhập. **Nhập từ sitemap / llms.txt:** nhập địa chỉ site (ví dụ https://example.com) rồi bấm **Nhập từ sitemap**. Tool đọc sitemap (khai báo trong robots.txt hoặc /sitemap.xml) và llms.txt, rồi đưa các URL vào bước quét như khi dán tay. Trang có mô tả trong llms.txt dùng mô tả đó thay cho AI summary. Mặc định chỉ quét trang chưa có; bỏ chọn **Chỉ trang chưa có** để quét lại toàn bộ. Kết quả liệt kê các trang trong Inventory không còn trong sitemap để bạn tự kiểm tra; tool không tự xoá.

**Media Library** nằm trên sidebar (chỉ admin). Ảnh: vào WP Admin › Tools › Export, chọn Media, tải file XML rồi bấm **Nhập ảnh WordPress**. Video: bấm **Thêm video** và dán link YouTube hoặc Wistia, mỗi dòng một link. Chỉ media đã duyệt mới được gợi ý; ảnh đã có alt hoặc caption trên WordPress được duyệt sẵn, video thêm vào được duyệt sẵn. Lọc rồi dùng **Duyệt tất cả** để duyệt nhiều media một lúc. Trong bài, tab Final Article có nút **Media**: mỗi heading hiện media đã chèn và tối đa 2 gợi ý do AI chọn (lần đầu mở mất khoảng một phút, các lần sau dùng lại kết quả cho tới khi chữ trong bài thay đổi; gõ vào ô tìm kiếm thì tìm theo từ, không dùng AI), bấm **Chèn** để thêm ngay dưới đoạn đầu của mục đó. Bấm Copy rồi dán vào WordPress editor: ảnh thành block Image, link YouTube đứng riêng một dòng thành video nhúng.

Từ Phase 2, bài chạy batch tự có media: sau khi AI Review duyệt bài, bước **Chọn media** cho AI chọn tối đa một media dưới mỗi H2 và ở đầu bài, trong các ứng viên code lọc từ media đã duyệt (ảnh phải có alt). Tắt hoặc đổi số media tối đa ở Settings › Workflow rules › G3; con số này tính cả media đã có trong bài, kể cả media bạn tự chèn. Với bài đã xong, bấm **Tự chọn media** trong panel Media để làm việc tương tự; QC không bị ảnh hưởng.

Dưới G1 trong tab thủ công có thêm khung nghiên cứu: **cảnh báo trùng keyword** với trang trong Website Inventory hoặc bài khác (chỉ cảnh báo), **phân tích đối thủ** (số trang đã đọc, phần đối thủ đều có, khoảng trống, từng trang) và các mục **information gain** của Article Spec (câu hỏi người đọc, khoảng trống, điểm khác biệt, câu đáng được trích dẫn, entities). Bật phân tích đối thủ và cảnh báo trùng keyword ở Settings › Workflow rules › G1.

## 8. Quản lý tài liệu trong Storage

Storage có 4 nhóm. **Domain Knowledge** gồm Brand context (loại positioning, usp, brand voice: luôn gửi nguyên văn cho AI) và Evidence (các loại còn lại: chỉ gửi đoạn liên quan, là nguồn duy nhất cho số liệu). **Playbooks** nói cách AI tạo output của từng Gate. **Standards** là checklist AI tự duyệt và sửa trước khi bạn duyệt. **Source data** là Content Plan. File Rules chưa được chọn nhóm hiện chữ "đoán": mở file và bấm Xác nhận hoặc chọn nhóm khác. Mọi con số (số ý tưởng, số section, mở bài, kết luận, số lượt sửa) và công tắc tự duyệt G1/G2 nằm ở **Settings › Workflow rules**, theo từng Gate. Kết quả tự duyệt G1/G2 hiện dưới mỗi bước trong tab thủ công; nhãn "Đã cũ" nghĩa là nội dung đã đổi sau lần duyệt.
- Đưa tài liệu factual vào Knowledge Base; hướng dẫn giọng văn, cấu trúc và quy tắc vào Skills & Rules theo mục nhập của giao diện. Website Inventory cung cấp nguồn liên kết nội bộ hợp lệ.
- Chọn file/nguồn thuộc định dạng app hỗ trợ. Nhiều file được xử lý theo từng file; kiểm tra trạng thái thành công/thất bại riêng và thử lại file lỗi.
- Admin có thể tick một hoặc nhiều tài liệu trong bảng Storage rồi bấm **Xoá N tài liệu** trên thanh thao tác (giống tab Article). Hộp xác nhận liệt kê tên file. Xoá là vĩnh viễn: tài liệu bị gỡ khỏi mọi Gate, Playbook chính trỏ tới nó bị bỏ chọn, và file gốc đã upload cũng bị xoá. Content Plan không chọn được ở đây. Storage chỉ liệt kê file thật và Content Plan; không còn dòng "missing" nhắc tài liệu cố định hay dòng Approved Articles.
- Bấm **Thêm tài liệu** trong Storage, chọn thư viện và cách nhập. Tài liệu được lưu trên server ngay và hiện trong danh sách; tài liệu mới chưa được cấp cho gate nào — bật trong **Shipper** hoặc panel tài liệu. Bấm vào một tài liệu để xem nội dung AI đọc, chỉnh quyền sử dụng, tải về hoặc xoá.
- Sau khi đổi thư viện, bài/QC cũ có thể cần kiểm tra lại theo context mới. Không giả định mọi bài đã được tự viết lại.

## 9. Khi gặp lỗi
- Không chạy được AI: kiểm tra model của đúng bước, cấu hình provider và thông báo kết nối; giữ kết quả đã lưu.
- Thiếu bằng chứng hoặc internal links: bổ sung nguồn phù hợp vào thư viện, sửa claim hoặc yêu cầu cụ thể; không dùng nguồn giả để vượt QC.
- Lỗi lưu/mất phản hồi: tải lại và đối chiếu trạng thái đã lưu trước khi retry. Không gửi đồng thời nhiều thao tác lên cùng bài.
- Feedback nên ghi tên/mã bài, bước, thao tác, điều mong muốn, trạng thái QC và ảnh đã loại dữ liệu nhạy cảm. Không gửi token hay toàn bộ dữ liệu riêng tư.

## Đối chiếu source cho AI Agent Lab
| Nội dung | Source |
| --- | --- |
| Đăng nhập, lưu/mở bài, điều phối pipeline | `src/App.tsx` |
| Content Plan, lịch sử và batch | `src/components/ActivityLauncher.tsx`, `src/components/BatchActivity.tsx` |
| Article Spec / Core Idea | `src/components/workspace/Step2CoreIdea.tsx` |
| Outline | `src/components/workspace/Step3Outline.tsx` |
| Draft, QC, copy/export | `src/components/workspace/Step4Draft.tsx` |
| Cấu hình model và thư viện | `src/components/config/ConfigModal.tsx` |

Khi thay đổi hành vi, cập nhật hướng dẫn này cùng flow/API canonical liên quan. Tài liệu mô tả cách sử dụng, không cấp quyền sửa code/deploy hoặc thay thế việc kiểm tra source hiện tại.

## Campaign trong sidebar (REQ-460AEC3E)

Sidebar hiển thị campaign theo từng Content Plan đã thêm, mặc định thu gọn. Bấm tên campaign hoặc dùng Enter/Space để xem bài bên trong, rồi chọn bài để mở lại; bài batch vẫn mở luồng batch hiện có. Campaign chưa có bài hiển thị trạng thái rỗng. Tìm kiếm tự hiển thị bài phù hợp trong campaign. Trạng thái mở/đóng chỉ lưu trong phiên giao diện.

Campaign cập nhật ngay sau import thành công, kể cả khi phân loại tiếp theo lỗi. Nếu metadata chưa tải được, bài vẫn truy cập qua nhóm “Campaign chưa có thông tin”; bài không gắn Content Plan vẫn ở sidebar. Hàng bài trong campaign không có nút xóa để tránh nhầm phạm vi xóa batch; các xác nhận và thao tác xóa hiện có giữ nguyên.

## Xem các phiên bản outline và draft (REQ-44E4C670)

Mở **Lịch sử outline** bằng cách bấm bất kỳ vị trí nào trên card đang đóng, kể cả khoảng đệm hoặc biểu tượng History/mũi tên, ở bước Outline. Nút cao tối thiểu 44px, hỗ trợ Enter/Space, có focus rõ và mũi tên thể hiện trạng thái. Khi mở, bấm hàng tiêu đề để đóng; chọn phiên bản, tải lại và mở chi tiết snapshot không đóng panel. Ở Draft, bấm nút biểu tượng lịch sử **Lịch sử draft / Draft history** ngay bên phải **Tạo lại Draft / Regenerate draft** (hoặc nút tạo bài khi chưa có draft). Nút hỗ trợ Enter/Space và hiện chú thích khi rê chuột hoặc focus. Khi đóng, Draft không có khung lịch sử riêng; khi mở, dropdown phiên bản và vùng xem lịch sử nằm trong card, ngay dưới hàng tiêu đề/nút thao tác và trước nội dung hiện hành. Nút lịch sử dùng cùng kiểu với View AI log, có vùng chạm tối thiểu 44px trên màn hình hẹp; lịch sử dài cuộn trong vùng riêng. Sau đó chọn phiên bản để đọc kết quả đã lưu của lượt generate. Hai lượt có nội dung giống nhau vẫn có phiên bản riêng. Bản cũ thiếu metadata được ghi là lịch sử cũ; không thể khôi phục lịch sử chưa từng được lưu.

Phần lịch sử chỉ để xem, nằm riêng phía trên bản hiện hành. Chọn **Bản hiện hành** để bỏ phần xem lịch sử. Editor, QC, copy và xuất bài vẫn dùng bản hiện hành bên dưới, không dùng phiên bản đang xem. Lựa chọn được nhớ theo bài và bước trong sessionStorage; không phải thao tác khôi phục. Nếu tải lịch sử lỗi, dùng **Tải lại lịch sử**; không cần generate lại. Lỗi lưu checkpoint không được báo là generate đã lưu thành công.
