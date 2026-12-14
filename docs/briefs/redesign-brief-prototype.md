# redesign-brief-prototype

- **status:** draft
- **task:** Chốt nguồn template brief và viết 3 brief thật để kiểm chứng template, trước vòng bàn journal.
- **why:** Không có brief thật thì bàn journal và format chỉ là lý thuyết. Brief là thượng nguồn: journal refs gắn vào context và verify của brief.
- **context:** `REDESIGN_APP.md` mục 4.2, D14, D15, D16, D17; PR template nguồn `chuabiettengi/.forgejo/PULL_REQUEST_TEMPLATE.md` (79 dòng, ngắn nhất trong họ template đã khảo sát); ccsm chưa có PR template riêng nên dùng format gốc.
- **verify:**
  - **agent:**
    - V1. Ba brief thật nằm trong `docs/briefs/`, mỗi brief tự chứa task, why, context, verify, out -- đạt: `redesign-brief-prototype.md`, `session-scope-awareness.md`, `review-pr-12.md`
    - V2. Brief mơ hồ dừng ở draft kèm câu hỏi mở, không tự chạy -- đạt: `review-pr-12.md` status draft và mục open
  - **human:**
    - V3. Nguồn template được chốt và 3 brief được duyệt -- chờ-human: đã ghi `REDESIGN_APP.md` mục 4.2 và D14, chờ human duyệt 3 brief này
- **out:** Không viết CLI. Không chốt format journal ở bước này. Không port registry, status enum, lock của ccsm cũ.
- **open:** Human duyệt 3 brief này là bước gate. Sau đó mới bàn journal (Q7, A4 trong REDESIGN_APP).
