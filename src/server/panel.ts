export const PANEL_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>runemark</title>
<style>
  :root {
    --canvas: #101214;
    --block: #181c20;
    --block-hover: #20262c;
    --block-focus: #182b29;
    --lead-block: #1b2026;
    --desc: #cfd7df;
    --input-bg: #121518;
    --text: #e6eaee;
    --text-soft: #adb6c0;
    --text-muted: #76808c;
    --accent: #3db8a3;
    --accent-dim: #193632;
    --accent-text: #081513;
    --warn: #d49b4b;
    --warn-bg: #2a2115;
    --err: #e06c6c;
    --err-bg: #2b181a;
    --r-lg: 4px;
    --r-md: 3px;
    --r-sm: 2px;
    --font: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    background: var(--canvas);
    color: var(--text);
    font-family: var(--font);
    font-size: 13.5px;
    line-height: 1.5;
    min-height: 100vh;
    -webkit-font-smoothing: antialiased;
    overflow-x: hidden;
  }
  button, input { font: inherit; color: inherit; border: none; outline: none; background: none; }
  button { cursor: pointer; transition: background-color 100ms ease, color 100ms ease; }
  button:focus-visible, input:focus-visible { box-shadow: 0 0 0 2px var(--accent); }
  .mono { font-family: var(--mono); font-size: 12px; }

  .layout {
    max-width: 1100px;
    margin: 0 auto;
    padding: 32px 24px 64px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 236px;
    gap: 32px;
    align-items: start;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    font-size: 12.5px;
    letter-spacing: 0.03em;
    color: var(--text-soft);
    margin-bottom: 14px;
  }
  .brand-mark { width: 7px; height: 7px; background: var(--accent); }

  h1 { font-size: 26px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.25; margin-bottom: 6px; }
  .why { font-size: 14px; color: var(--text-soft); margin-bottom: 10px; }
  .meta-line { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--text-muted); margin-bottom: 20px; }

  .hero-block {
    background: var(--lead-block);
    padding: 20px 22px 18px;
    border-radius: var(--r-lg);
    margin-bottom: 12px;
  }
  .head-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px 16px; flex-wrap: wrap; margin-bottom: 12px; }
  .head-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
  .head-tags .chip { padding: 3px 8px; }
  .head-times { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--text-muted); font-size: 11.5px; line-height: 1.6; padding-top: 1px; }
  .page-title {
    font-size: 31px;
    line-height: 1.22;
    font-weight: 600;
    letter-spacing: -0.024em;
    margin: 0 0 10px;
    color: var(--text);
    text-wrap: balance;
    word-break: break-word;
  }
  .page-desc { margin: 0; font-size: 16px; line-height: 1.55; color: var(--desc); max-width: 68ch; word-break: break-word; }
  .head-meta { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 12px; font-size: 12px; color: var(--text-muted); }
  .head-meta .mono { font-size: 11.5px; }
  .queue-title { font-size: 16.5px; line-height: 1.35; font-weight: 600; margin-bottom: 4px; color: var(--text); }
  .queue-desc { font-size: 14px; line-height: 1.5; color: var(--desc); margin-bottom: 7px; max-width: 68ch; }

  .filter-row { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
  .filter-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 10px;
    border-radius: var(--r-md);
    background: var(--block);
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
  }
  .filter-btn:hover { background: var(--block-hover); color: var(--text); }
  .filter-btn.active { background: var(--accent); color: var(--accent-text); font-weight: 600; }

  .journal-card {
    background: var(--block);
    padding: 14px 16px;
    border-radius: var(--r-lg);
  }
  .journal-head { display: flex; justify-content: space-between; align-items: center; gap: 8px 12px; flex-wrap: wrap; margin-bottom: 8px; }
  .journal-head-left { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
  .journal-time { color: var(--text-muted); font-size: 11.5px; white-space: nowrap; }
  .journal-title { margin: 0; font-size: 16px; line-height: 1.42; font-weight: 600; color: var(--text); word-break: break-word; }
  .journal-why {
    display: grid;
    grid-template-columns: 74px minmax(0, 1fr);
    gap: 4px 10px;
    align-items: baseline;
    margin-top: 10px;
    padding: 9px 12px;
    background: #12171b;
    border-radius: var(--r-md);
  }
  .journal-why .journal-key { color: var(--accent); }
  .journal-why-text { font-size: 13.5px; line-height: 1.5; color: var(--text); font-weight: 500; word-break: break-word; }
  .journal-fields { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
  .journal-field { display: grid; grid-template-columns: 74px minmax(0, 1fr); gap: 4px 10px; align-items: baseline; }
  .journal-key { font-family: var(--mono); font-size: 11px; color: var(--text-muted); }
  .journal-val { font-size: 12.5px; line-height: 1.5; color: var(--text-soft); word-break: break-word; }
  .journal-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 10px; }
  .journal-tag-label { font-family: var(--mono); font-size: 11px; color: var(--text-muted); margin-right: 2px; }

  .stack { display: flex; flex-direction: column; gap: 6px; }
  .kv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(195px, 1fr)); gap: 6px; }

  .block {
    background: var(--block);
    padding: 14px 16px;
    border-radius: var(--r-lg);
  }
  .block.focus { background: var(--block-focus); }
  .block.err { background: var(--err-bg); color: #f2b0b0; }
  .block.clickable { width: 100%; text-align: left; }
  .block.clickable:hover { background: var(--block-hover); }

  .side-nav {
    position: sticky;
    top: 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .nav-group-label {
    font-size: 10.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    margin-bottom: 6px;
  }
  .v-nav-btn {
    width: 100%;
    text-align: left;
    padding: 8px 12px;
    border-radius: var(--r-md);
    font-size: 12.5px;
    font-weight: 500;
    background: var(--block);
    color: var(--text-soft);
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 3px;
  }
  .v-nav-btn:hover { background: var(--block-hover); color: var(--text); }
  .v-nav-btn.active {
    background: var(--accent);
    color: var(--accent-text);
    font-weight: 600;
  }
  .nav-num {
    font-family: var(--mono);
    font-size: 11px;
    padding: 1px 5px;
    border-radius: var(--r-sm);
    background: rgba(0, 0, 0, 0.22);
  }

  .btn-primary {
    background: var(--accent);
    color: var(--accent-text);
    padding: 8px 14px;
    border-radius: var(--r-md);
    font-weight: 600;
    font-size: 12.5px;
  }
  .btn-primary:hover { filter: brightness(1.08); }
  .btn-success {
    background: #86efac;
    color: #052e16;
    padding: 8px 14px;
    border-radius: var(--r-md);
    font-weight: 600;
    font-size: 12.5px;
    box-shadow: 0 0 10px rgba(134, 239, 172, 0.65), 0 0 24px rgba(74, 222, 128, 0.4);
  }
  .btn-success:hover {
    filter: brightness(1.06);
    box-shadow: 0 0 14px rgba(134, 239, 172, 0.85), 0 0 32px rgba(74, 222, 128, 0.55);
  }
  .btn-tonal {
    background: var(--block-hover);
    color: var(--text);
    padding: 7px 12px;
    border-radius: var(--r-md);
    font-size: 12.5px;
    font-weight: 500;
  }
  .btn-tonal:hover { background: #2b333b; }
  .btn-danger {
    background: var(--err-bg);
    color: var(--err);
    padding: 8px 14px;
    border-radius: var(--r-md);
    font-size: 12.5px;
    font-weight: 500;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: var(--r-sm);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 600;
    background: #232930;
    color: var(--text-soft);
    white-space: nowrap;
  }
  .chip.accent { background: var(--accent-dim); color: var(--accent); }
  .chip.warn { background: var(--warn-bg); color: var(--warn); }
  .chip.err { background: var(--err-bg); color: var(--err); }

  .code-tag {
    display: inline-block;
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: var(--r-sm);
    background: var(--accent-dim);
    color: var(--accent);
    margin-right: 8px;
  }
  .code-tag.muted { background: #232930; color: var(--text-soft); }

  .text-input {
    width: 100%;
    background: var(--input-bg);
    color: var(--text);
    padding: 9px 11px;
    border-radius: var(--r-md);
    font-size: 13px;
  }
  .text-input::placeholder { color: var(--text-muted); }

  .check-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    color: var(--text-soft);
    cursor: pointer;
    margin-bottom: 10px;
  }
  .check-row input { width: 15px; height: 15px; accent-color: var(--accent); }

  .kv-k { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); margin-bottom: 3px; }
  .kv-v { font-size: 13px; color: var(--text); word-break: break-word; }

  .token-wrap { max-width: 400px; margin: 72px auto; padding: 0 18px; }

  .verdict-error { color: var(--err); font-size: 12px; }

  @media (max-width: 840px) {
    .layout { grid-template-columns: 1fr; gap: 20px; padding: 20px 14px 56px; }
    .side-nav { position: static; order: -1; }
    .hero-block { padding: 18px 18px 16px; }
    .page-title { font-size: 26px; }
    .page-desc { font-size: 14.5px; }
  }
  @media (prefers-reduced-motion: reduce) {
    button { transition: none !important; }
  }
</style>
</head>
<body>
<div id="app"></div>
<script>
(function() {
  const STORAGE_KEY = "runemark-token";
  const TOKEN_ERROR = "Token sai hoặc trống. Hãy kiểm tra ~/.local/share/runemark/human.token.";

  const HUMAN_RESULT_STATES = ["đạt", "chưa-đạt", "chưa-kiểm"];

  const state = {
    token: localStorage.getItem(STORAGE_KEY) || new URLSearchParams(location.search).get("token") || "",
    tokenInput: "",
    tokenError: "",
    screen: "token",
    briefs: [],
    projects: [],
    detail: null,
    runData: null,
    briefTab: "verify",
    runTab: "verify",
    error: null,
    unlockDraft: null,
    definitionDraft: null,
    deleteDraft: null,
    addVerifyDraft: { code: "", group: "agent", text: "", reason: "" },
    briefEditDraft: null,
    declareEmpty: false,
    journalFilter: "all"
  };
  if (state.token) localStorage.setItem(STORAGE_KEY, state.token);

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function fmtShort(iso) {
    if (!iso) return "-";
    const s = String(iso);
    return s.length >= 16 ? s.slice(11, 16) + " UTC" : s;
  }
  function fmtFull(iso) {
    if (!iso) return "-";
    return String(iso).replace("T", " ").replace("Z", " UTC");
  }
  function chipCls(value) {
    if (value === "ready" || value === "done" || value === "đạt" || value === "wrapped") return "accent";
    if (value === "draft" || value === "chưa-kiểm" || value === "chờ-human" || value === "stalled") return "warn";
    if (value === "dropped" || value === "chưa-đạt" || value === "abandoned") return "err";
    return "";
  }
  function outcomeLabel(outcome) {
    if (outcome === "wrapped") return "đã đóng";
    if (outcome === "abandoned") return "đã bỏ";
    if (outcome === "stalled") return "stalled";
    return "đang mở";
  }
  function parseJson(value) {
    if (!value) return null;
    try { return JSON.parse(value); } catch (error) { return null; }
  }
  function projectName(projectId) {
    const list = state.projects || [];
    for (let index = 0; index < list.length; index += 1) {
      if (list[index].id === projectId && list[index].name) return list[index].name;
    }
    return projectId;
  }
  function findVerifyItem(id) {
    const lists = [];
    if (state.detail && state.detail.verify) lists.push(state.detail.verify);
    if (state.runData && state.runData.verify) lists.push(state.runData.verify);
    for (let index = 0; index < lists.length; index += 1) {
      for (let item = 0; item < lists[index].length; item += 1) {
        if (lists[index][item].id === id) return lists[index][item];
      }
    }
    return null;
  }
  function resetDrafts() {
    state.unlockDraft = null;
    state.definitionDraft = null;
    state.deleteDraft = null;
    state.addVerifyDraft = { code: "", group: "agent", text: "", reason: "" };
    state.briefEditDraft = null;
    state.declareEmpty = false;
  }
  function currentBriefId() {
    if (state.detail && state.detail.brief) return state.detail.brief.id;
    if (state.runData && state.runData.run) return state.runData.run.briefId;
    return "";
  }

  async function api(path, options) {
    const opts = options || {};
    const response = await fetch(path, {
      method: opts.method || "GET",
      headers: { "content-type": "application/json", "authorization": "Bearer " + state.token },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    let data = null;
    try { data = await response.json(); } catch (error) { data = null; }
    if (!response.ok || !data || data.ok === false) {
      const err = new Error((data && data.message) || ("HTTP " + response.status));
      err.status = response.status;
      err.code = data && data.code ? String(data.code) : "";
      err.kind = data && data.kind ? String(data.kind) : "";
      err.issues = data && Array.isArray(data.issues) ? data.issues : [];
      throw err;
    }
    return data;
  }

  function handleError(error, title) {
    if (error && error.status === 401) {
      state.token = "";
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      state.screen = "token";
      state.tokenError = TOKEN_ERROR;
      state.error = null;
      render();
      return;
    }
    state.error = {
      title: title || "Lỗi",
      message: String((error && error.message) || error || ""),
      code: error && error.code ? String(error.code) : "",
      kind: error && error.kind ? String(error.kind) : "",
      issues: error && error.issues ? error.issues : []
    };
    render();
  }

  function errorBlockHtml() {
    const err = state.error;
    if (!err) return "";
    let html = '<div class="block err" role="alert" style="margin-bottom:10px">';
    html += '<strong>' + esc(err.title || "Lỗi") + (err.message ? ": " + esc(err.message) : "") + '</strong>';
    if (err.code || err.kind) {
      const parts = [];
      if (err.code) parts.push(err.code);
      if (err.kind) parts.push(err.kind);
      html += ' <span class="mono" style="font-size:11.5px;opacity:0.9">(' + esc(parts.join(", ")) + ')</span>';
    }
    if (err.issues && err.issues.length) {
      html += err.issues.map(function(issue) {
        return '<div style="margin-top:6px;font-size:12px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center">' +
          '<span class="mono">' + esc(issue.code) + '</span>' +
          '<span class="chip err">' + esc(issue.kind) + '</span>' +
          '<span>' + esc(issue.message) + '</span>' +
          (issue.itemId ? '<span class="mono" style="opacity:0.8">itemId: ' + esc(issue.itemId) + '</span>' : "") +
          '</div>';
      }).join("");
    }
    html += '</div>';
    return html;
  }

  function monoText(value) {
    return '<span class="mono">' + esc(value) + '</span>';
  }
  function kvBlock(label, valueHtml) {
    return '<div class="block"><div class="kv-k">' + esc(label) + '</div><div class="kv-v">' + valueHtml + '</div></div>';
  }
  function emptyBlock(text) {
    return '<div class="block" style="padding:22px 16px;text-align:center;color:var(--text-muted)">' + esc(text) + '</div>';
  }
  function navBtn(act, tab, label, count, active) {
    return '<button class="v-nav-btn' + (active ? " active" : "") + '" type="button" data-act="' + esc(act) + '" data-tab="' + esc(tab) + '">' +
      '<span>' + esc(label) + '</span>' +
      (count != null ? '<span class="nav-num">' + esc(count) + '</span>' : "") +
      '</button>';
  }
  function tagChip(label, cls) {
    return '<span class="chip ' + (cls || "") + '">' + esc(label) + '</span>';
  }
  function timeItem(label, value) {
    return '<span>' + esc(label) + ': ' + esc(value) + '</span>';
  }
  function headHtml(opts) {
    let html = '<div class="brand"><span class="brand-mark"></span>' + esc(opts.brand) + '</div>';
    html += '<header class="hero-block">';
    if (opts.tags || opts.times) {
      html += '<div class="head-top"><div class="head-tags">' + (opts.tags || "") + '</div>' +
        '<div class="head-times">' + (opts.times || "") + '</div></div>';
    }
    html += '<h1 class="page-title">' + esc(opts.title) + '</h1>';
    if (opts.desc) html += '<p class="page-desc">' + esc(opts.desc) + '</p>';
    if (opts.meta) html += '<div class="head-meta">' + opts.meta + '</div>';
    html += '</header>';
    return html;
  }

  function renderUnlockControl(v) {
    const draft = state.unlockDraft && state.unlockDraft.itemId === v.id ? state.unlockDraft : null;
    if (!draft) {
      return '<button class="btn-tonal" type="button" data-act="unlock-open" data-id="' + esc(v.id) + '">Mở khóa</button>';
    }
    return '<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">' +
      '<input class="text-input" id="unlock-reason" aria-label="Lý do mở khóa" placeholder="Nhập reason để mở khóa" value="' + esc(draft.reason) + '">' +
      '<div style="display:flex;gap:6px">' +
      '<button class="btn-primary" type="button" data-act="unlock-save" data-id="' + esc(v.id) + '">Xác nhận mở khóa</button>' +
      '<button class="btn-tonal" type="button" data-act="unlock-cancel">Huỷ</button>' +
      '</div></div>';
  }

  function renderDefinitionControl(v) {
    const draft = state.definitionDraft && state.definitionDraft.itemId === v.id ? state.definitionDraft : null;
    if (!draft) {
      return '<button class="btn-tonal" type="button" data-act="definition-open" data-id="' + esc(v.id) + '">Sửa định nghĩa</button>';
    }
    return '<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">' +
      '<input class="text-input" id="definition-text" aria-label="Nội dung tiêu chí" placeholder="text" value="' + esc(draft.text) + '">' +
      '<select class="text-input" id="definition-group" aria-label="Nhóm">' +
      '<option value="agent"' + (draft.group === "agent" ? " selected" : "") + '>agent</option>' +
      '<option value="human"' + (draft.group === "human" ? " selected" : "") + '>human</option>' +
      '</select>' +
      '<input class="text-input" id="definition-reason" aria-label="Lý do sửa" placeholder="Nhập reason" value="' + esc(draft.reason) + '">' +
      '<div style="display:flex;gap:6px">' +
      '<button class="btn-primary" type="button" data-act="definition-save" data-id="' + esc(v.id) + '">Lưu định nghĩa</button>' +
      '<button class="btn-tonal" type="button" data-act="definition-cancel">Huỷ</button>' +
      '</div></div>';
  }

  function renderDeleteControl(v) {
    const draft = state.deleteDraft && state.deleteDraft.itemId === v.id ? state.deleteDraft : null;
    if (!draft) {
      return '<button class="btn-danger" type="button" data-act="delete-open" data-id="' + esc(v.id) + '">Xóa mục</button>';
    }
    return '<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">' +
      '<input class="text-input" id="delete-reason" aria-label="Lý do xóa" placeholder="Nhập reason để xóa" value="' + esc(draft.reason) + '">' +
      '<div style="display:flex;gap:6px">' +
      '<button class="btn-danger" type="button" data-act="delete-save" data-id="' + esc(v.id) + '">Xác nhận xóa</button>' +
      '<button class="btn-tonal" type="button" data-act="delete-cancel">Huỷ</button>' +
      '</div></div>';
  }

  function renderResultControl(v) {
    const selected = HUMAN_RESULT_STATES.indexOf(v.state) >= 0 ? v.state : "";
    const needsEvidence = selected === "đạt" || selected === "chưa-đạt";
    const needsReason = selected === "chưa-đạt" || selected === "chưa-kiểm";
    const options = [
      { value: "đạt", label: "Đạt" },
      { value: "chưa-đạt", label: "Chưa đạt" },
      { value: "chưa-kiểm", label: "Chưa kiểm" }
    ];
    let html = '<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">';
    html += '<select class="text-input" id="result-to-' + esc(v.id) + '" aria-label="Trạng thái">';
    html += '<option value=""' + (selected === "" ? " selected" : "") + '>Chọn trạng thái</option>';
    options.forEach(function(option) {
      html += '<option value="' + esc(option.value) + '"' + (selected === option.value ? " selected" : "") + '>' + esc(option.label) + '</option>';
    });
    html += '</select>';
    html += '<input class="text-input" id="result-evidence-' + esc(v.id) + '" aria-label="Bằng chứng" placeholder="Nhập evidence" value="' + esc(v.evidence || "") + '"' + (needsEvidence ? "" : ' style="display:none"') + '>';
    html += '<input class="text-input" id="result-reason-' + esc(v.id) + '" aria-label="Lý do" placeholder="Nhập reason" value="' + esc(v.reason || "") + '"' + (needsReason ? "" : ' style="display:none"') + '>';
    html += '<div><button class="btn-primary" type="button" data-act="result-save" data-id="' + esc(v.id) + '">Lưu kết quả</button></div>';
    html += '</div>';
    return html;
  }

  function renderVerify(v, opts) {
    const isHuman = v.group === "human";
    const locked = Boolean(v.lockedAt);
    const canEdit = Boolean(opts && opts.canEdit);
    const canEditResult = Boolean(opts && opts.canEditResult);
    let html = '<div class="block' + (isHuman && v.state === "chưa-làm" && !locked ? " focus" : "") + '">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">';
    html += '<div style="font-size:14px;font-weight:500"><span class="code-tag' + (isHuman ? "" : " muted") + '">' + esc(v.code) + '</span>' + esc(v.text) + '</div>';
    html += '<div style="display:flex;gap:4px;align-items:center">' + (locked ? '<span class="chip err">locked</span>' : '') + '<span class="chip ' + chipCls(v.state) + '">' + esc(v.state) + '</span></div>';
    html += '</div>';
    html += '<div class="meta-line" style="margin:6px 0 0">';
    html += '<span>group: ' + esc(v.group) + '</span>';
    html += '<span>updatedAt: ' + esc(fmtShort(v.updatedAt)) + '</span>';
    if (v.evidence) html += '<span class="mono">evidence: ' + esc(v.evidence) + '</span>';
    if (v.reason) html += '<span>reason: ' + esc(v.reason) + '</span>';
    html += '</div>';
    if (canEdit) {
      if (locked) html += renderUnlockControl(v);
      if (canEditResult) html += renderResultControl(v);
      let openForm = "";
      if (state.definitionDraft && state.definitionDraft.itemId === v.id) openForm = renderDefinitionControl(v);
      else if (state.deleteDraft && state.deleteDraft.itemId === v.id) openForm = renderDeleteControl(v);
      if (openForm) {
        html += openForm;
      } else {
        html += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:11px;align-items:flex-start">' +
          renderDefinitionControl(v) + renderDeleteControl(v) +
          '</div>';
      }
    }
    html += '</div>';
    return html;
  }

  function renderAddVerify(briefId) {
    const draft = state.addVerifyDraft || { code: "", group: "agent", text: "", reason: "" };
    let html = '<div class="block" style="margin-bottom:6px"><div class="nav-group-label">Thêm tiêu chí kiểm</div>';
    html += '<div style="display:flex;flex-direction:column;gap:6px">';
    html += '<input class="text-input" id="add-code" aria-label="Mã" placeholder="Mã: V3" value="' + esc(draft.code) + '">';
    html += '<select class="text-input" id="add-group" aria-label="Nhóm">' +
      '<option value="agent"' + (draft.group === "agent" ? " selected" : "") + '>agent</option>' +
      '<option value="human"' + (draft.group === "human" ? " selected" : "") + '>human</option>' +
      '</select>';
    html += '<input class="text-input" id="add-text" aria-label="Nội dung" placeholder="Nội dung tiêu chí" value="' + esc(draft.text) + '">';
    html += '<input class="text-input" id="add-reason" aria-label="Lý do thêm" placeholder="Nhập reason" value="' + esc(draft.reason) + '">';
    html += '<div><button class="btn-primary" type="button" data-act="add-verify-save" data-id="' + esc(briefId) + '">Thêm tiêu chí</button></div>';
    html += '</div></div>';
    return html;
  }

  function journalCategory(type) {
    if (type === "decision" || type === "correction" || type === "constraint" || type === "dead_end") return "decisions";
    if (type === "wrap_rejected" || type === "tool_failed") return "errors";
    return "actions";
  }
  function verifyCodeForId(itemId) {
    const lists = [];
    if (state.runData && state.runData.verify) lists.push(state.runData.verify);
    if (state.detail && state.detail.verify) lists.push(state.detail.verify);
    for (let i = 0; i < lists.length; i += 1) {
      for (let k = 0; k < lists[i].length; k += 1) {
        if (lists[i][k].id === itemId) return lists[i][k].code || "";
      }
    }
    return "";
  }
  function journalTitle(j) {
    if (j.decision) return j.decision;
    if (j.type === "verify_changed" && j.evidence) {
      const ev = parseJson(j.evidence);
      if (ev && ev.itemId) {
        const code = verifyCodeForId(String(ev.itemId)) || String(ev.itemId);
        return code + " chuyển sang " + String(ev.to || "?");
      }
    }
    if ((j.type === "session_attached" || j.type === "session_resumed") && j.evidence) {
      const ev = parseJson(j.evidence);
      if (ev && ev.sessionId) {
        return (j.type === "session_attached" ? "Gắn session " : "Tiếp tục session ") + String(ev.sessionId) + " vào run";
      }
    }
    if (j.type === "wrap_rejected" && j.evidence) {
      const ev = parseJson(j.evidence);
      const first = Array.isArray(ev) ? ev[0] : (ev && ev.issues ? ev.issues[0] : null);
      if (first && first.message) return "Đóng run bị từ chối: " + String(first.message);
    }
    const labels = {
      gate_approved: "Brief đã được duyệt",
      run_started: "Bắt đầu lượt chạy",
      session_attached: "Gắn session vào run",
      session_resumed: "Tiếp tục session",
      brief_changed: "Brief được sửa",
      verify_changed: "Trạng thái tiêu chí thay đổi",
      wrap_rejected: "Đóng run bị từ chối",
      wrap_declared_empty: "Xác nhận không có quyết định",
      run_wrapped: "Run đã đóng",
      run_abandoned: "Run bị bỏ",
      alias_suggestion: "Đề xuất gộp alias",
      alias_confirmed: "Đã xác nhận alias",
      tool_failed: "Tool lỗi"
    };
    return labels[j.type] || j.type;
  }
  function renderJournalFilter(entries) {
    if (!entries.length) return "";
    const counts = { all: entries.length, decisions: 0, actions: 0, errors: 0 };
    entries.forEach(function(entry) { counts[journalCategory(entry.type)] += 1; });
    const options = [
      { key: "all", label: "Tất cả" },
      { key: "decisions", label: "Quyết định" },
      { key: "actions", label: "Hành động" },
      { key: "errors", label: "Lỗi" }
    ];
    return '<div class="filter-row" role="group" aria-label="Lọc journal theo loại">' + options.map(function(option) {
      return '<button class="filter-btn' + (state.journalFilter === option.key ? " active" : "") + '" type="button" data-act="journal-filter" data-filter="' + option.key + '">' +
        esc(option.label) + '<span class="nav-num">' + esc(counts[option.key]) + '</span></button>';
    }).join("") + '</div>';
  }
  function renderJournalSection(entries) {
    if (!entries || !entries.length) return emptyBlock("Chưa có quyết định nào.");
    const filtered = state.journalFilter === "all"
      ? entries
      : entries.filter(function(entry) { return journalCategory(entry.type) === state.journalFilter; });
    return renderJournalFilter(entries) + '<div class="stack">' +
      (filtered.length ? filtered.map(renderJournal).join("") : emptyBlock("Không có mục nào thuộc loại này.")) +
      '</div>';
  }
  function renderJournal(j) {
    const category = journalCategory(j.type);
    const typeCls = category === "decisions" ? "accent" : (category === "errors" ? "err" : "");
    let html = '<article class="journal-card">';
    html += '<div class="journal-head"><div class="journal-head-left">' +
      '<span class="chip ' + typeCls + '">' + esc(j.type) + '</span>' +
      '<span class="chip ' + (j.origin === "human" ? "accent" : "") + '">' + esc(j.origin) + '</span>' +
      '</div><span class="journal-time mono">' + esc(fmtShort(j.createdAt)) + '</span></div>';
    html += '<h3 class="journal-title">' + esc(journalTitle(j)) + '</h3>';
    if (j.why) {
      html += '<div class="journal-why"><span class="journal-key">why</span>' +
        '<span class="journal-why-text">' + esc(j.why) + '</span></div>';
    }
    let fields = "";
    if (j.rejected) fields += '<div class="journal-field"><span class="journal-key">rejected</span><span class="journal-val">' + esc(j.rejected) + '</span></div>';
    if (j.evidence) fields += '<div class="journal-field"><span class="journal-key">evidence</span><span class="journal-val mono">' + esc(j.evidence) + '</span></div>';
    if (fields) html += '<div class="journal-fields">' + fields + '</div>';
    let tags = "";
    if (j.refs && j.refs.length) {
      tags += '<span class="journal-tag-label">refs</span>' + j.refs.map(function(ref) {
        return '<span class="chip">' + esc(ref) + '</span>';
      }).join("");
    }
    if (j.stale && j.stale.length) {
      tags += '<span class="journal-tag-label" style="margin-left:4px">stale</span>' + j.stale.map(function(s) {
        return '<span class="chip err">' + esc(s.ref) + ' (' + esc(s.status) + ')</span>';
      }).join("");
    }
    if (tags) html += '<div class="journal-tags">' + tags + '</div>';
    html += '</article>';
    return html;
  }

  function renderToken() {
    return '<div class="token-wrap"><div class="block" style="padding:28px 24px">' +
      '<div class="brand" style="margin-bottom:18px"><span class="brand-mark"></span>runemark</div>' +
      '<h1 style="font-size:20px;margin-bottom:6px">Nhập token human</h1>' +
      '<p class="why" style="font-size:13px;margin-bottom:18px">Token nằm tại <span class="mono">~/.local/share/runemark/human.token</span>.</p>' +
      (state.tokenError ? '<div class="block err" role="alert" style="padding:10px 12px;margin-bottom:12px;font-size:12.5px">' + esc(state.tokenError) + '</div>' : "") +
      '<input class="text-input mono" id="token-input" type="password" aria-label="Human token" placeholder="Dán token..." value="' + esc(state.tokenInput) + '" style="margin-bottom:10px">' +
      '<button class="btn-primary" type="button" data-act="save-token" style="width:100%">Lưu token</button>' +
      '</div></div>';
  }

  function renderQueue() {
    const list = state.briefs || [];
    let cards = "";
    if (!list.length) {
      cards = '<div class="block" style="padding:40px 20px;text-align:center;color:var(--text-muted)">Chưa có brief nào.</div>';
    } else {
      cards = list.map(function(b) {
        return '<button class="block clickable" type="button" data-act="open-brief" data-id="' + esc(b.id) + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">' +
          '<div><div class="queue-title">' + esc(b.task) + '</div>' +
          '<div class="queue-desc">' + esc(b.why) + '</div>' +
          '<div class="mono" style="font-size:11.5px;color:var(--text-muted)">' + esc(projectName(b.projectId)) + ' / ' + esc(b.slug) + ' / ' + esc(fmtShort(b.updatedAt)) + '</div></div>' +
          '<span class="chip ' + chipCls(b.status) + '">' + esc(b.status) + '</span></div></button>';
      }).join("");
    }
    return '<div class="layout"><main>' +
      headHtml({
        brand: "runemark / Hàng đợi",
        title: "Hàng đợi brief",
        desc: "Bấm một brief để mở chi tiết."
      }) +
      errorBlockHtml() +
      '<div class="stack">' + cards + '</div>' +
      '</main><aside class="side-nav"><div>' +
      '<div class="nav-group-label">Tổng quan</div>' +
      '<div class="block" style="font-size:12.5px;color:var(--text-soft)">' + esc(list.length) + ' brief trong hàng đợi</div>' +
      '</div></aside></div>';
  }

  function renderBriefEditForm(brief) {
    if (brief.status === "dropped" || brief.status === "done") return "";
    const draft = state.briefEditDraft || {
      slug: brief.slug,
      task: brief.task,
      why: brief.why,
      context: brief.context,
      out: brief.out,
      open: brief.open,
      reason: ""
    };
    let html = '<div class="block" style="margin-top:6px"><div class="nav-group-label">Sửa brief</div>';
    html += '<div style="display:flex;flex-direction:column;gap:6px">';
    html += '<input class="text-input" id="brief-slug" aria-label="slug" placeholder="slug" value="' + esc(draft.slug) + '">';
    html += '<input class="text-input" id="brief-task" aria-label="task" placeholder="task" value="' + esc(draft.task) + '">';
    html += '<input class="text-input" id="brief-why" aria-label="why" placeholder="why" value="' + esc(draft.why) + '">';
    html += '<input class="text-input" id="brief-context" aria-label="context" placeholder="context" value="' + esc(draft.context) + '">';
    html += '<input class="text-input" id="brief-out" aria-label="out" placeholder="out" value="' + esc(draft.out) + '">';
    html += '<input class="text-input" id="brief-open" aria-label="open" placeholder="open" value="' + esc(draft.open) + '">';
    html += '<input class="text-input" id="brief-reason" aria-label="Lý do sửa brief" placeholder="Nhập reason" value="' + esc(draft.reason) + '">';
    html += '<div style="display:flex;gap:6px">' +
      '<button class="btn-primary" type="button" data-act="brief-edit-save" data-id="' + esc(brief.id) + '">Lưu brief</button>' +
      '<button class="btn-tonal" type="button" data-act="brief-edit-cancel">Huỷ</button>' +
      '</div></div></div>';
    return html;
  }

  function renderBriefInfo(brief) {
    let html = '<div class="kv-grid">';
    html += kvBlock("slug", monoText(brief.slug));
    html += kvBlock("status", esc(brief.status));
    html += kvBlock("project", esc(projectName(brief.projectId)));
    html += kvBlock("context", esc(brief.context || "không có"));
    html += kvBlock("out", esc(brief.out || "không có"));
    html += kvBlock("open", esc(brief.open || "không có"));
    html += kvBlock("createdAt", esc(fmtFull(brief.createdAt)));
    html += kvBlock("updatedAt", esc(fmtFull(brief.updatedAt)));
    html += kvBlock("readyAt", brief.readyAt ? esc(fmtFull(brief.readyAt)) : "null");
    html += kvBlock("id", monoText(brief.id));
    html += '</div>';
    html += renderBriefEditForm(brief);
    return html;
  }

  function renderBrief() {
    const detail = state.detail;
    const brief = detail.brief;
    const items = detail.verify || [];
    const runs = detail.runs || [];
    const journal = detail.journal || [];
    const allowVerdict = runs.some(function(r) { return !r.wrappedAt; });
    const canEdit = brief.status === "draft" || brief.status === "ready";
    const canMarkDone = brief.status === "ready" && runs.length > 0 && runs.every(function(r) { return r.outcome === "wrapped"; });
    const verifyOpts = { canEdit: canEdit, canEditResult: canEdit && allowVerdict };
    let body = "";
    if (state.briefTab === "verify") {
      const listHtml = items.length
        ? '<div class="stack">' + items.map(function(v) { return renderVerify(v, verifyOpts); }).join("") + '</div>'
        : emptyBlock("Chưa có tiêu chí kiểm.");
      body = (canEdit ? renderAddVerify(brief.id) : "") + listHtml;
    } else if (state.briefTab === "runs") {
      body = runs.length
        ? '<div class="stack">' + runs.map(function(r) {
            return '<button class="block clickable" type="button" data-act="open-run" data-id="' + esc(r.id) + '">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">' +
              '<div><div style="font-size:14.5px;font-weight:600;margin-bottom:3px">Attempt #' + esc(r.attempt) +
              ' / <span class="mono" style="color:var(--text-soft)">' + esc(r.branch || "không có") + '</span></div>' +
              '<div class="mono" style="font-size:11.5px;color:var(--text-muted)">' + esc(r.id) + ' / started ' + esc(fmtShort(r.startedAt)) + '</div></div>' +
              '<span class="chip ' + (r.outcome ? chipCls(r.outcome) : "warn") + '">' + esc(outcomeLabel(r.outcome)) + '</span></div></button>';
          }).join("") + '</div>'
        : emptyBlock("Chưa có lượt chạy.");
    } else if (state.briefTab === "journal") {
      body = renderJournalSection(journal);
    } else {
      body = renderBriefInfo(brief);
    }

    return '<div class="layout"><main>' +
      headHtml({
        brand: "runemark / Chi tiết brief",
        tags: tagChip(projectName(brief.projectId)) + tagChip(brief.slug) + tagChip(brief.status, chipCls(brief.status)),
        times: timeItem("updatedAt", fmtShort(brief.updatedAt)) + timeItem("readyAt", brief.readyAt ? fmtShort(brief.readyAt) : "null"),
        title: brief.task,
        desc: brief.why
      }) +
      errorBlockHtml() +
      body +
      '</main><aside class="side-nav"><div>' +
      '<div class="nav-group-label">Đang xem mục</div>' +
      navBtn("brief-tab", "verify", "Tiêu chí", items.length, state.briefTab === "verify") +
      navBtn("brief-tab", "runs", "Lượt chạy", runs.length, state.briefTab === "runs") +
      navBtn("brief-tab", "journal", "Quyết định", journal.length, state.briefTab === "journal") +
      navBtn("brief-tab", "info", "Thông tin brief", null, state.briefTab === "info") +
      '</div><div style="display:flex;flex-direction:column;gap:6px">' +
      '<div class="nav-group-label" style="margin-bottom:0">Hành động brief</div>' +
      (brief.status === "draft"
        ? '<button class="btn-primary" type="button" data-act="approve" data-id="' + esc(brief.id) + '" style="width:100%">Duyệt brief</button>'
        : "") +
      (canMarkDone
        ? '<button class="btn-success" type="button" data-act="done" data-id="' + esc(brief.id) + '" style="width:100%">✓ Done</button>'
        : "") +
      (brief.status !== "done"
        ? '<button class="btn-danger" type="button" data-act="drop" data-id="' + esc(brief.id) + '" style="width:100%">Bỏ brief</button>'
        : "") +
      '<button class="btn-tonal" type="button" data-act="back-queue" style="width:100%">← Về hàng đợi</button>' +
      '</div></aside></div>';
  }

  function snapshotLabel(run) {
    const snap = parseJson(run.briefSnapshot);
    if (snap && typeof snap === "object") {
      const slug = state.detail && state.detail.brief ? state.detail.brief.slug : "";
      const task = snap.task || "";
      if (slug && task) return slug + " / " + task;
      if (task) return task;
    }
    return run.briefSnapshot || "null";
  }
  function runTask(run) {
    const snap = parseJson(run.briefSnapshot);
    if (snap && typeof snap === "object" && snap.task) return snap.task;
    if (state.detail && state.detail.brief && state.detail.brief.task) return state.detail.brief.task;
    return "Brief";
  }
  function snapshotWhy(run) {
    const snap = parseJson(run.briefSnapshot);
    if (snap && typeof snap === "object" && snap.why) return snap.why;
    return "";
  }
  function verifyStatesLabel(run) {
    const parsed = parseJson(run.verifyStates);
    if (Array.isArray(parsed)) {
      return parsed.map(function(item) {
        return String(item.code || "") + ": " + String(item.state || "");
      }).join(", ");
    }
    return run.verifyStates || "null";
  }

  function renderRunInfo(run, sessions) {
    let html = '<div class="kv-grid">';
    html += kvBlock("run.id", monoText(run.id));
    html += kvBlock("attempt", esc(run.attempt));
    html += kvBlock("outcome", esc(run.outcome || "null"));
    html += kvBlock("branch", monoText(run.branch || "không có"));
    html += kvBlock("cwd", monoText(run.cwd || "không có"));
    html += kvBlock("host", esc(run.host || "không có"));
    html += kvBlock("startedAt", esc(fmtFull(run.startedAt)));
    html += kvBlock("wrappedAt", run.wrappedAt ? esc(fmtFull(run.wrappedAt)) : "null");
    html += kvBlock("verifyStates", monoText(verifyStatesLabel(run)));
    html += kvBlock("briefSnapshot", esc(snapshotLabel(run)));
    if (sessions.length) {
      sessions.forEach(function(s) {
        html += kvBlock("opencodeSessionId", monoText(s.opencodeSessionId));
        html += kvBlock("attachedAt", esc(fmtFull(s.attachedAt)));
        html += kvBlock("hostRef", esc(s.hostRef || "không có"));
      });
    } else {
      html += kvBlock("sessions", "chưa có");
    }
    html += '</div>';
    return html;
  }

  function renderRun() {
    const runData = state.runData;
    const run = runData.run;
    const items = runData.verify || [];
    const runJournal = runData.journal || [];
    const sessions = runData.sessions || [];
    const runOpen = !run.wrappedAt;
    const verifyOpts = { canEdit: runOpen, canEditResult: runOpen };
    let body = "";
    if (state.runTab === "verify") {
      const listHtml = items.length
        ? '<div class="stack">' + items.map(function(v) { return renderVerify(v, verifyOpts); }).join("") + '</div>'
        : emptyBlock("Chưa có tiêu chí kiểm.");
      body = (runOpen ? renderAddVerify(run.briefId) : "") + listHtml;
    } else if (state.runTab === "journal") {
      body = renderJournalSection(runJournal);
    } else {
      body = renderRunInfo(run, sessions);
    }

    let wrapPanel = '<div class="block"><div class="nav-group-label">Đóng run (Wrap)</div>';
    if (run.wrappedAt) {
      wrapPanel += '<div style="font-size:12.5px;color:var(--text-soft);margin-bottom:6px">Đã đóng lúc ' + esc(fmtShort(run.wrappedAt)) + '</div>';
    } else {
      wrapPanel += '<label class="check-row"><input type="checkbox" id="declare-empty"' + (state.declareEmpty ? " checked" : "") + '><span>Không có quyết định đáng ghi</span></label>';
      wrapPanel += '<button class="btn-primary" type="button" data-act="wrap" data-id="' + esc(run.id) + '" style="width:100%;margin-bottom:6px">Đóng run</button>';
    }
    wrapPanel += '<button class="btn-tonal" type="button" data-act="back-brief" data-id="' + esc(run.briefId) + '" style="width:100%">← Quay lại brief</button></div>';

    const slug = state.detail && state.detail.brief ? state.detail.brief.slug : "";
    const runTags = (slug ? tagChip(slug) : "") +
      tagChip("Attempt #" + run.attempt) +
      tagChip(outcomeLabel(run.outcome), run.outcome ? chipCls(run.outcome) : "warn");
    const runMeta = '<span>branch: <span class="mono">' + esc(run.branch || "không có") + '</span></span>' +
      '<span>cwd: <span class="mono">' + esc(run.cwd || "không có") + '</span></span>';
    return '<div class="layout"><main>' +
      headHtml({
        brand: "runemark / Lượt chạy & wrap",
        tags: runTags,
        times: timeItem("startedAt", fmtShort(run.startedAt)) + timeItem("wrappedAt", run.wrappedAt ? fmtShort(run.wrappedAt) : "null"),
        title: runTask(run),
        desc: snapshotWhy(run),
        meta: runMeta
      }) +
      errorBlockHtml() +
      body +
      '</main><aside class="side-nav"><div>' +
      '<div class="nav-group-label">Đang xem mục</div>' +
      navBtn("run-tab", "verify", "Tiêu chí", items.length, state.runTab === "verify") +
      navBtn("run-tab", "journal", "Quyết định", runJournal.length, state.runTab === "journal") +
      navBtn("run-tab", "meta", "Run & Session", null, state.runTab === "meta") +
      '</div>' + wrapPanel + '</aside></div>';
  }

  function render() {
    const app = document.getElementById("app");
    if (!app) return;
    if (state.screen === "token") { app.innerHTML = renderToken(); return; }
    if (state.screen === "queue") { app.innerHTML = renderQueue(); return; }
    if (state.screen === "brief") {
      app.innerHTML = state.detail ? renderBrief() : renderQueue();
      return;
    }
    if (state.screen === "run") {
      app.innerHTML = state.runData ? renderRun() : renderQueue();
      return;
    }
    app.innerHTML = renderToken();
  }

  async function loadQueue() {
    state.error = null;
    const results = await Promise.all([api("/api/state"), api("/api/projects")]);
    const data = results[0];
    state.briefs = data.briefs || [];
    state.projects = results[1].projects || [];
    state.detail = null;
    state.runData = null;
    state.screen = "queue";
    state.briefTab = "verify";
    state.runTab = "verify";
    state.journalFilter = "all";
    resetDrafts();
    render();
    window.scrollTo(0, 0);
  }

  async function openBrief(id) {
    state.error = null;
    const results = await Promise.all([
      api("/api/briefs/" + encodeURIComponent(id)),
      api("/api/projects")
    ]);
    const data = results[0];
    state.projects = results[1].projects || [];
    state.detail = data;
    state.runData = null;
    state.screen = "brief";
    state.briefTab = "verify";
    state.journalFilter = "all";
    resetDrafts();
    state.briefEditDraft = {
      slug: data.brief.slug,
      task: data.brief.task,
      why: data.brief.why,
      context: data.brief.context,
      out: data.brief.out,
      open: data.brief.open,
      reason: ""
    };
    render();
    window.scrollTo(0, 0);
  }

  async function openRun(id) {
    state.error = null;
    const data = await api("/api/runs/" + encodeURIComponent(id));
    state.runData = data;
    state.screen = "run";
    state.runTab = "verify";
    state.journalFilter = "all";
    resetDrafts();
    render();
    window.scrollTo(0, 0);
  }

  async function reloadCurrent() {
    if (state.screen === "run" && state.runData) await openRun(state.runData.run.id);
    else if (state.detail) await openBrief(state.detail.brief.id);
  }

  async function approveBrief(id) {
    state.error = null;
    await api("/api/briefs/" + encodeURIComponent(id) + "/approve", { method: "POST", body: {} });
    await openBrief(id);
  }

  async function dropBrief(id) {
    state.error = null;
    await api("/api/briefs/" + encodeURIComponent(id) + "/drop", { method: "POST", body: {} });
    await loadQueue();
  }

  async function markBriefDone(id) {
    state.error = null;
    await api("/api/briefs/" + encodeURIComponent(id) + "/done", { method: "POST", body: {} });
    await openBrief(id);
  }

  async function verifyItem(id, to, evidence, reason) {
    state.error = null;
    await api("/api/verify/" + encodeURIComponent(id), { method: "POST", body: { to: to, evidence: evidence, reason: reason } });
    await reloadCurrent();
  }

  async function wrapRun(id, declareEmpty) {
    state.error = null;
    try {
      await api("/api/runs/" + encodeURIComponent(id) + "/wrap", { method: "POST", body: { declareEmpty: declareEmpty } });
    } catch (error) {
      handleError(error, "Lỗi đóng run");
      return;
    }
    await openRun(id);
  }

  async function saveToken() {
    const value = (state.tokenInput || "").trim();
    if (!value) {
      state.tokenError = TOKEN_ERROR;
      render();
      return;
    }
    state.token = value;
    state.tokenError = "";
    state.error = null;
    try { localStorage.setItem(STORAGE_KEY, value); } catch (error) {}
    try {
      await loadQueue();
    } catch (error) {
      if (error && error.status === 401) handleError(error);
      else {
        state.tokenError = String((error && error.message) || error || "Lỗi");
        render();
      }
    }
  }

  function fieldValue(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || "") : "";
  }

  function syncResultFields(select) {
    const id = select.id.slice("result-to-".length);
    const value = select.value;
    const evidence = document.getElementById("result-evidence-" + id);
    const reason = document.getElementById("result-reason-" + id);
    if (evidence) evidence.style.display = value === "đạt" || value === "chưa-đạt" ? "" : "none";
    if (reason) reason.style.display = value === "chưa-đạt" || value === "chưa-kiểm" ? "" : "none";
  }

  async function saveResult(id) {
    const to = fieldValue("result-to-" + id).trim();
    const needsEvidence = to === "đạt" || to === "chưa-đạt";
    const needsReason = to === "chưa-đạt" || to === "chưa-kiểm";
    const evidence = needsEvidence ? fieldValue("result-evidence-" + id).trim() : "";
    const reason = needsReason ? fieldValue("result-reason-" + id).trim() : "";
    if (!to) { handleError(new Error("Chọn trạng thái đích.")); return; }
    if (needsEvidence && !evidence) {
      handleError(new Error("Cần nhập evidence."));
      return;
    }
    if (needsReason && !reason) {
      handleError(new Error("Cần nhập reason."));
      return;
    }
    state.error = null;
    try {
      await verifyItem(id, to, evidence, reason);
    } catch (error) {
      handleError(error);
    }
  }

  async function saveUnlock(id) {
    const draft = state.unlockDraft;
    if (!draft || draft.itemId !== id) return;
    const reason = (draft.reason || "").trim();
    if (!reason) { handleError(new Error("Cần nhập reason.")); return; }
    state.error = null;
    try {
      await api("/api/verify/" + encodeURIComponent(id) + "/unlock", { method: "POST", body: { reason: reason } });
      await reloadCurrent();
    } catch (error) {
      handleError(error);
    }
  }

  async function saveDefinition(id) {
    const draft = state.definitionDraft;
    if (!draft || draft.itemId !== id) return;
    const text = (draft.text || "").trim();
    const group = draft.group === "human" ? "human" : "agent";
    const reason = (draft.reason || "").trim();
    if (!text) { handleError(new Error("Cần nhập text.")); return; }
    if (!reason) { handleError(new Error("Cần nhập reason.")); return; }
    state.error = null;
    try {
      await api("/api/verify/" + encodeURIComponent(id) + "/edit", {
        method: "POST",
        body: { text: text, group: group, reason: reason }
      });
      await reloadCurrent();
    } catch (error) {
      handleError(error);
    }
  }

  async function saveDelete(id) {
    const draft = state.deleteDraft;
    if (!draft || draft.itemId !== id) return;
    const reason = (draft.reason || "").trim();
    if (!reason) { handleError(new Error("Cần nhập reason.")); return; }
    state.error = null;
    try {
      await api("/api/verify/" + encodeURIComponent(id), { method: "DELETE", body: { reason: reason } });
      await reloadCurrent();
    } catch (error) {
      handleError(error);
    }
  }

  async function saveAddVerify(briefId) {
    const draft = state.addVerifyDraft || {};
    const code = (draft.code || "").trim();
    const group = draft.group === "human" ? "human" : "agent";
    const text = (draft.text || "").trim();
    const reason = (draft.reason || "").trim();
    if (!code) { handleError(new Error("Cần nhập mã tiêu chí.")); return; }
    if (!text) { handleError(new Error("Cần nhập nội dung tiêu chí.")); return; }
    if (!reason) { handleError(new Error("Cần nhập reason.")); return; }
    state.error = null;
    try {
      await api("/api/briefs/" + encodeURIComponent(briefId) + "/verify", {
        method: "POST",
        body: { code: code, group: group, text: text, reason: reason }
      });
      await reloadCurrent();
    } catch (error) {
      handleError(error);
    }
  }

  async function saveBriefEdit(id) {
    const draft = state.briefEditDraft;
    if (!draft) return;
    const reason = (draft.reason || "").trim();
    if (!reason) { handleError(new Error("Cần nhập reason.")); return; }
    state.error = null;
    try {
      await api("/api/briefs/" + encodeURIComponent(id) + "/edit", {
        method: "POST",
        body: {
          slug: draft.slug || "",
          task: draft.task || "",
          why: draft.why || "",
          context: draft.context || "",
          out: draft.out || "",
          open: draft.open || "",
          reason: reason
        }
      });
      await openBrief(id);
    } catch (error) {
      handleError(error);
    }
  }

  document.addEventListener("click", function(event) {
    if (!event.target || !event.target.closest) return;
    const target = event.target.closest("[data-act]");
    if (!target) return;
    const act = target.getAttribute("data-act");
    const id = target.getAttribute("data-id") || "";
    if (act === "save-token") {
      saveToken();
    } else if (act === "open-brief") {
      openBrief(id).catch(function(error) { handleError(error); });
    } else if (act === "open-run") {
      openRun(id).catch(function(error) { handleError(error); });
    } else if (act === "back-queue") {
      loadQueue().catch(function(error) { handleError(error); });
    } else if (act === "back-brief") {
      openBrief(id).catch(function(error) { handleError(error); });
    } else if (act === "brief-tab") {
      state.briefTab = target.getAttribute("data-tab") || "verify";
      render();
    } else if (act === "run-tab") {
      state.runTab = target.getAttribute("data-tab") || "verify";
      render();
    } else if (act === "journal-filter") {
      state.journalFilter = target.getAttribute("data-filter") || "all";
      render();
    } else if (act === "approve") {
      approveBrief(id).catch(function(error) { handleError(error); });
    } else if (act === "drop") {
      dropBrief(id).catch(function(error) { handleError(error); });
    } else if (act === "done") {
      markBriefDone(id).catch(function(error) { handleError(error); });
    } else if (act === "result-save") {
      saveResult(id);
    } else if (act === "unlock-open") {
      state.unlockDraft = { itemId: id, reason: "" };
      render();
    } else if (act === "unlock-cancel") {
      state.unlockDraft = null;
      render();
    } else if (act === "unlock-save") {
      saveUnlock(id);
    } else if (act === "definition-open") {
      const item = findVerifyItem(id);
      if (!item) return;
      state.definitionDraft = { itemId: id, text: item.text, group: item.group, reason: "" };
      render();
    } else if (act === "definition-cancel") {
      state.definitionDraft = null;
      render();
    } else if (act === "definition-save") {
      saveDefinition(id);
    } else if (act === "delete-open") {
      state.deleteDraft = { itemId: id, reason: "" };
      render();
    } else if (act === "delete-cancel") {
      state.deleteDraft = null;
      render();
    } else if (act === "delete-save") {
      saveDelete(id);
    } else if (act === "add-verify-save") {
      saveAddVerify(id);
    } else if (act === "brief-edit-save") {
      saveBriefEdit(id);
    } else if (act === "brief-edit-cancel") {
      if (state.detail && state.detail.brief) {
        const brief = state.detail.brief;
        state.briefEditDraft = {
          slug: brief.slug,
          task: brief.task,
          why: brief.why,
          context: brief.context,
          out: brief.out,
          open: brief.open,
          reason: ""
        };
      }
      render();
    } else if (act === "wrap") {
      wrapRun(id, state.declareEmpty).catch(function(error) { handleError(error, "Lỗi đóng run"); });
    }
  });

  document.addEventListener("input", function(event) {
    const el = event.target;
    if (!el || !el.id) return;
    if (el.id === "token-input") {
      state.tokenInput = el.value;
    }
    if (state.unlockDraft && el.id === "unlock-reason") {
      state.unlockDraft.reason = el.value;
    }
    if (state.definitionDraft) {
      if (el.id === "definition-text") state.definitionDraft.text = el.value;
      if (el.id === "definition-reason") state.definitionDraft.reason = el.value;
    }
    if (state.deleteDraft && el.id === "delete-reason") {
      state.deleteDraft.reason = el.value;
    }
    if (state.addVerifyDraft) {
      if (el.id === "add-code") state.addVerifyDraft.code = el.value;
      if (el.id === "add-text") state.addVerifyDraft.text = el.value;
      if (el.id === "add-reason") state.addVerifyDraft.reason = el.value;
    }
    if (state.briefEditDraft) {
      if (el.id === "brief-slug") state.briefEditDraft.slug = el.value;
      if (el.id === "brief-task") state.briefEditDraft.task = el.value;
      if (el.id === "brief-why") state.briefEditDraft.why = el.value;
      if (el.id === "brief-context") state.briefEditDraft.context = el.value;
      if (el.id === "brief-out") state.briefEditDraft.out = el.value;
      if (el.id === "brief-open") state.briefEditDraft.open = el.value;
      if (el.id === "brief-reason") state.briefEditDraft.reason = el.value;
    }
  });

  document.addEventListener("change", function(event) {
    const el = event.target;
    if (!el || !el.id) return;
    if (el.id === "declare-empty") {
      state.declareEmpty = el.checked;
    } else if (el.id.indexOf("result-to-") === 0) {
      syncResultFields(el);
    } else if (el.id === "definition-group" && state.definitionDraft) {
      state.definitionDraft.group = el.value;
    } else if (el.id === "add-group" && state.addVerifyDraft) {
      state.addVerifyDraft.group = el.value;
    }
  });

  document.addEventListener("keydown", function(event) {
    if (event.key !== "Enter" || !event.target || event.target.id !== "token-input") return;
    event.preventDefault();
    saveToken();
  });

  if (state.token) {
    state.screen = "queue";
    loadQueue().catch(function(error) { handleError(error); });
  } else {
    render();
  }
})();
</script>
</body>
</html>`;
