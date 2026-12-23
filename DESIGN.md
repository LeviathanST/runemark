# Panel design

Chuẩn thiết kế của panel runemark: bố cục, token, thành phần và luật giữ khớp. Hành vi từng màn, từng tab và luật ghi journal nằm ở [docs/features/panel.md](docs/features/panel.md); tài liệu này chỉ giữ phần nhìn.

## Phạm vi

- Trong: bố cục Khung ba pane, ngôn ngữ thị giác, header gộp, modal thông tin brief, tab mục, markdown cho nội dung dài, modal đọc nội dung, menu cỡ chữ, breakpoint, luật giữ khớp giữa CSS và bản thiết kế.
- Ngoài: màn mới, đổi luật nghiệp vụ, giao diện variant khác, framework cần build step, asset của bản thiết kế cũ (thanh demo, dữ liệu mẫu, `md-diagram.svg`).

## Nguồn và luật khớp

- Giao diện được port từ một bản mock HTML tự chứa của hướng Khung. Bản mock không nằm trong repo và bị xóa sau khi port.
- Toàn bộ CSS sống trong `src/server/panel.css`. CSS được chia nhỏ hay gom lại tùy ý, không đổi giá trị.
- Sáu thay đổi so với bản mock đã được người dùng duyệt, mỗi thay đổi kèm AC: hàng đợi bỏ rail trái (AC-19), icon nút topbar căn giữa (AC-20), tay kéo đổi bề rộng cột bên (AC-21), modal và scrim nằm trong cột giữa (AC-22, AC-23), nội dung dài render Markdown kèm nút `Xem thêm...` mở modal đọc (AC-24), cột `Trường` bảng Info rộng 148px (AC-25). Giá trị CSS mới nằm trong `test/fixtures/panel-style-khung.json`.
- `test/fixtures/panel-style-khung.json` giữ token của `:root` và `body[data-variant="khung"]`, mọi cặp `property: value` của bản mock, và sha256 của các block `@font-face`.
- `bun test test/server/panel-style.test.ts` fail khi CSS panel có giá trị ngoài fixture, token lệch giá trị, font đổi, hoặc `PANEL_HTML` không nhúng `PANEL_CSS`.
- Đổi giao diện: thêm AC vào `docs/features/panel.md`, sửa fixture và CSS trong cùng commit.
- Test không bắt được class gắn sai vào DOM, cascade ra kết quả khác, hay một giá trị trùng với variant khác của bản mock. Phần đó kiểm bằng mắt ở 1440x900 và 390x844.

## Bố cục Khung

- Trang cao đúng một viewport; desktop không cuộn toàn trang. Không có footer hay thanh trạng thái dưới cùng.
- Ba pane cuộn độc lập ở màn brief và run: hàng đợi 236px bên trái, nội dung ở giữa, cột phụ 304px bên phải.
- Màn hàng đợi không có rail trái: nội dung ở dưới topbar, cột `Tổng quan` 304px bên phải.
- Khung giữa gồm header gộp 48px, tab dọc 160px, vùng nội dung cuộn riêng.
- Hai tay kéo `.pane-resize` nằm trong `.panes-main`: `pane-resize-rail` sát mép trái, `pane-resize-side` sát mép phải (màn hàng đợi chỉ có tay phải). Kéo hoặc dùng phím mũi tên để đổi bề rộng cột bên; rộng lưu ở `localStorage` key `rm-rail-w` và `rm-side-w`. Mút: rail 160 đến 460px, cột phụ 200 đến 560px, nội dung tối thiểu 320px. Dưới 1020px ẩn tay kéo.
- Dưới 1020px gập thành một cột; header dính dưới topbar; ở màn run, cột phụ Wrap nằm trước nội dung.
- Topbar gồm nút `T` mở menu cỡ chữ và nút mở hoặc nhập token; breadcrumb ẩn dưới 1020px.

## Ngôn ngữ thị giác

- Palette đơn sắc than: nền `#0d0d0f`, mặt `#161618`, lớp `#1e1e21`, chữ `#f1efe9`, chữ phụ `#a39f97`.
- Accent trắng ngà `#f1efe9`. Màu chỉ dành cho trạng thái: đạt `#8fce9e`, chờ `#e8c46f`, cảnh báo `#ff8d80`.
- Lexend subset tiếng Việt, weight 400 đến 600, cho toàn bộ giao diện; Roboto Mono cho slug, tên session, id, code, refs. Cả hai nhúng base64 trong `src/server/panel.css`.
- Bán kính 3 đến 8px, viền 1px, không pill.
- Nút hành động là nút icon, có `title` và `aria-label`; nhãn chữ nằm trong `.btn-text` và bị CSS của Khung ẩn. Icon là SVG 16px, `stroke: currentColor`, `stroke-width: 1.7`.
- Nút icon của topbar rộng 30px, icon 15px và căn giữa nút bằng `justify-content: center`.
- Ở mức chữ Vừa mặc định: chữ nền 18px, markdown trong modal 15.6px, line-height 1.62 và 1.64.

## Header gộp

- Một header 48px ở đầu khung giữa, thay cho footer thanh trạng thái.
- Trái: nút Back icon mũi tên. Ở brief là về Hàng đợi; ở run là quay lại brief.
- Giữa: tên session là `brief.slug`, cắt ellipsis khi dài, kèm nút mũi tên mở hoặc đóng modal thông tin brief. Mũi tên xoay 180 độ và đổi nền accent khi modal đang mở.
- Phải: nút `Duyệt brief` khi brief `draft`, nút `Bỏ brief` khi brief không `dropped`, ngoài cùng là badge trạng thái brief hoặc nhãn outcome của run.

## Modal thông tin brief

- Mở bằng nút mũi tên cạnh tên session. Đóng bằng nút đó, nút đóng trong modal, hoặc phím Escape.
- Modal và scrim là con của `.panes-main` (cột giữa), định vị `position: absolute` nên tự nằm trong cột giữa, không cần JS tính vị trí. Modal trượt từ trên xuống dưới header bằng animation `modal-drop-in`, cách mỗi bên 8px, rộng tối đa 1000px, cao tối đa bằng viewport trừ topbar, header và 24px. Dùng `body[data-modal-style="center"]`.
- Scrim phủ kín cột giữa (`inset: 0`), không phủ rail hay cột phụ (AC-23). Dưới 1020px scrim và modal trở lại `position: fixed` như mock, modal rộng sát mép 4px.
- Scrim bắt đầu ngay dưới header để header vẫn bấm được lúc modal mở.
- Dưới 1020px: rộng sát mép, cách 4px mỗi bên, tối đa 760px trên tablet, cùng kiểu trượt từ trên xuống.
- Nội dung gồm dòng meta (trạng thái, project, cập nhật, duyệt), tiêu đề, `why`, rồi thanh tab mục.
- Mở modal không đổi tab đang xem của brief hay run, và giữ nguyên khi chuyển tab hay chuyển sang run.

## Tab mục trong modal

- Khối Đề bài gồm title và `why` nằm trên thanh tab.
- Ba tab Context (Bối cảnh), Out (Ngoài phạm vi), Open (Câu hỏi mở). Mỗi tab có icon, phụ đề tiếng Việt và số đếm.
- Bên dưới thanh tab chỉ hiện section đang chọn.
- Thành phần con trong `.kiw-body.inner-tabs` dùng `flex: 0 0 auto` để không bị co khi title và why dài; thân modal cuộn bình thường.
- Thanh tab dùng `position: sticky; top: 0`.
- Dưới 1020px: tab ẩn phụ đề tiếng Việt và chia đều ba cột.

## Markdown trong modal

- `context`, `out`, `open` và `why` render bằng `marked v12.0.2`, chế độ GFM, `breaks: true`, rồi lọc bằng `DOMPurify 3.1.6`. Hai thư viện nằm ở `src/server/vendor/`.
- Chặn tag `style`, `script`, `iframe`, `form`, `object`, `embed`, `link`, `meta` và thuộc tính `style`.
- Liên kết ngoài có `target="_blank"` và `rel="noopener noreferrer"`; ảnh có `loading="lazy"`.
- Nội dung rỗng hiện `không có`. Thiếu thư viện thì render thành chữ thô.
- Cú pháp hỗ trợ: heading 1 đến 6, đoạn văn, đậm, nghiêng, đậm nghiêng, gạch ngang, inline code, code block có tên ngôn ngữ, blockquote, danh sách không thứ tự, có thứ tự, lồng nhau, task list, bảng, đường kẻ ngang, liên kết, hình ảnh, xuống dòng cứng, HTML an toàn.
- Style nằm trong `.md-body`: heading theo cỡ kèm đường kẻ, mã inline nền tối, code block cuộn ngang, blockquote vạch accent, bảng cuộn ngang, task list có checkbox, ảnh bo góc và giới hạn chiều rộng, tất cả co theo cỡ chữ.

## Nội dung dài trên card

- Trường nội dung dài dùng `.md-body`: `text`, `reason`, `evidence` của verify card và `title`, `why`, `rejected`, `evidence` của journal card (AC-24).
- Nội dung dài hơn 240 ký tự có thêm class `.md-clamp`: gập 4 dòng, dưới là nút `.read-more` `Xem thêm...`.
- Bấm `Xem thêm...` mở `.reader-modal` ở giữa màn hình, `.reader-scrim` phủ toàn viewport, nội dung render lại bằng `.md-body`; đóng bằng nút, scrim hoặc Escape.

## Bảng Info của run

- Cột `Trường` rộng 148px, cột `Giá trị` nhận phần còn lại (AC-25).

## Menu cỡ chữ

- Nút `T` trên topbar mở menu bốn mức: Nhỏ, Vừa, Lớn, Rất lớn.
- `--font-scale` tương ứng 1.08, 1.2, 1.32, 1.44. Mặc định là Vừa 1.2, tương đương chữ nền 18px.
- Lựa chọn lưu ở `localStorage` key `rm-font-size-v2`.
- Cỡ chữ đổi đồng bộ chữ nền, task, why, tiêu chí, journal, facts, form, cột phải, chú thích và badge.

## Breakpoint và kiểm bằng mắt

- Điểm gập duy nhất là 1020px.
- Kiểm ở 1440x900, 820x1180 và 390x844: không cuộn ngang, không tràn, không lỗi console.
- Kiểm modal với title và `why` dài ở 498x608 và 390x844: ba tab nằm trọn một hàng, không bị cắt mép.
