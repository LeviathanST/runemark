import PANEL_CSS from "./panel.css" with { type: "text" };
import MARKED_JS from "./vendor/marked.min.js" with { type: "text" };
import PURIFY_JS from "./vendor/purify.min.js" with { type: "text" };

export const PANEL_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="dark">
<link rel="icon" href="data:,">
<title>runemark</title>
<style>
${PANEL_CSS}
</style>
</head>
<body class="clean" data-variant="khung" data-modal-style="center" data-font-size="md">
<div id="app"></div>
<div id="toast-root" class="toast-root" aria-live="polite"></div>
<script>${MARKED_JS}</script>
<script>${PURIFY_JS}</script>
<script>
(function () {
  "use strict";

  const STORAGE_KEY = "runemark-token";
  const FONT_KEY = "rm-font-size-v2";
  const TOKEN_ERROR = "Token sai hoặc trống. Hãy kiểm tra ~/.local/share/runemark/human.token.";
  const FONT_SIZES = ["sm", "md", "lg", "xl"];
  const CLAMP_CHARS = 240;
  const RAIL_KEY = "rm-rail-w";
  const SIDE_KEY = "rm-side-w";
  const RAIL_MIN = 160;
  const RAIL_MAX = 460;
  const SIDE_MIN = 200;
  const SIDE_MAX = 560;
  const MAIN_MIN = 320;

  const HUMAN_RESULT_STATES = ["đạt", "chưa-đạt", "chưa-kiểm"];
  const STATE_CLASS = {
    "đạt": "state-done",
    "chưa-đạt": "state-bad",
    "chờ-human": "state-wait",
    "chưa-kiểm": "state-wait",
    "chưa-làm": "state-idle"
  };
  const OUTCOME_LABEL = { wrapped: "đã đóng", abandoned: "đã bỏ", stalled: "quá lâu" };
  const AGENT_JOURNAL_TYPES = ["decision", "correction", "constraint", "dead_end"];
  const JOURNAL_LABELS = {
    gate_approved: "Brief đã được duyệt",
    run_started: "Bắt đầu lượt chạy",
    session_attached: "Gắn session vào run",
    session_resumed: "Tiếp tục session",
    brief_changed: "Brief được sửa",
    verify_changed: "Trạng thái tiêu chí thay đổi",
    verify_unlocked: "Đã mở khóa tiêu chí",
    wrap_rejected: "Đóng run bị từ chối",
    wrap_declared_empty: "Xác nhận không có quyết định",
    run_wrapped: "Run đã đóng",
    run_abandoned: "Run bị bỏ",
    alias_suggestion: "Đề xuất gộp alias",
    alias_confirmed: "Đã xác nhận alias",
    tool_failed: "Tool lỗi"
  };

  const ICONS = {
    arrowLeft: '<path d="M15 18l-6-6 6-6"/>',
    arrowRight: '<path d="M9 6l6 6-6 6"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 017.5-2"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17h.01"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    file: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    play: '<path d="M8 5l11 7-11 7V5z"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 5v6h-6"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    checkCircle: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
    minusCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 114.6 1.2c-.5 1-2.2 1.3-2.2 3M12 17h.01"/>',
    chat: '<path d="M4 5h16v11H9l-5 4V5z"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
  };

  const state = {
    token: localStorage.getItem(STORAGE_KEY) || new URLSearchParams(location.search).get("token") || "",
    tokenError: "",
    screen: "token",
    briefs: [],
    projects: [],
    detail: null,
    runData: null,
    subtab: "verify",
    journalFilter: { brief: "all", run: "all" },
    form: null,
    addOpen: false,
    briefEditOpen: false,
    declareEmpty: false,
    wrapIssues: null,
    error: null,
    toast: null,
    toastTimer: null,
    paneReset: false,
    infoWidgetOpen: false,
    innerTab: "context",
    fontSize: "md",
    fontMenuOpen: false,
    pendingWidgetTop: false,
    railWidth: 236,
    sideWidth: 304,
    reader: null,
    transition: null,
    discussion: null,
    discussionFilter: "all",
    deepLinkDone: false,
    quotePick: null,
    deepWarn: null,
    pickMode: false
  };
  if (state.token) {
    try { localStorage.setItem(STORAGE_KEY, state.token); } catch (err) {}
  }

  const app = document.getElementById("app");
  const toastRoot = document.getElementById("toast-root");

  // ---------- Tiện ích ----------
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function parseJson(value) {
    if (!value) return null;
    if (typeof value === "object") return value;
    try { return JSON.parse(value); } catch (err) { return null; }
  }
  function fmtShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      return d.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
    } catch (err) {
      return String(iso);
    }
  }
  function fmtFull(iso) { return iso ? fmtShort(iso) : "null"; }
  function icon(name, cls) {
    return '<svg class="icon ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (ICONS[name] || "") + '</svg>';
  }
  function emptyBlock(title, text) {
    return '<div class="empty-block"><div class="empty-title">' + esc(title) + '</div>' + (text ? '<p class="empty-text">' + esc(text) + '</p>' : '') + '</div>';
  }
  function statusBadge(status) {
    return '<span class="badge ' + esc(status) + '">' + esc(status) + '</span>';
  }
  function stateBadge(value) {
    return '<span class="badge ' + (STATE_CLASS[value] || "state-idle") + '">' + esc(value) + '</span>';
  }
  function outcomeLabel(outcome) { return outcome ? (OUTCOME_LABEL[outcome] || outcome) : "đang mở"; }
  function outcomeBadge(outcome) {
    const cls = outcome ? "outcome-" + outcome : "outcome-open";
    return '<span class="badge ' + cls + '">' + esc(outcomeLabel(outcome)) + '</span>';
  }
  function brandHtml(extraClass) {
    return '<a class="brand ' + (extraClass || "") + '" href="#queue" data-act="go-queue" aria-label="runemark, về hàng đợi"><span class="brand-mark"></span><span class="brand-name">runemark</span></a>';
  }
  function sideFactHtml(label, valueHtml) {
    return '<div class="side-fact"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
  }

  // ---------- Truy vấn dữ liệu ----------
  function projectName(id) {
    const list = state.projects || [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].id === id && list[i].name) return list[i].name;
    }
    return id;
  }
  function currentBrief() {
    return state.detail ? state.detail.brief : null;
  }
  function compareCode(a, b) {
    return String(a.code || "").localeCompare(String(b.code || ""), undefined, { numeric: true });
  }
  function verifyOf() {
    return state.detail ? (state.detail.verify || []).slice().sort(compareCode) : [];
  }
  function runsOf() {
    return state.detail ? (state.detail.runs || []) : [];
  }
  function journalOf() {
    return state.detail ? (state.detail.journal || []) : [];
  }
  function activeRunOf() {
    return runsOf().find(function (r) { return !r.wrappedAt; }) || null;
  }
  function findVerifyItem(itemId) {
    const lists = [];
    if (state.detail && state.detail.verify) lists.push(state.detail.verify);
    if (state.runData && state.runData.verify) lists.push(state.runData.verify);
    for (let i = 0; i < lists.length; i += 1) {
      for (let k = 0; k < lists[i].length; k += 1) {
        if (lists[i][k].id === itemId) return lists[i][k];
      }
    }
    return null;
  }
  function findItemCode(itemId) {
    if (!itemId) return "";
    const found = findVerifyItem(itemId);
    return found ? found.code : itemId;
  }

  // ---------- API ----------
  async function api(path, options) {
    const opts = options || {};
    const response = await fetch(path, {
      method: opts.method || "GET",
      headers: { "content-type": "application/json", "authorization": "Bearer " + state.token },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    let data = null;
    try { data = await response.json(); } catch (err) { data = null; }
    if (!response.ok || !data || data.ok === false) {
      const error = new Error((data && data.message) || ("HTTP " + response.status));
      error.status = response.status;
      error.code = data && data.code ? String(data.code) : "";
      error.kind = data && data.kind ? String(data.kind) : "";
      error.issues = data && Array.isArray(data.issues) ? data.issues : [];
      throw error;
    }
    return data;
  }
  function errorMessage(error) {
    const message = String((error && error.message) || error || "Lỗi");
    const code = error && error.code ? String(error.code) : "";
    return code && message.indexOf(code) < 0 ? message + " (" + code + ")" : message;
  }
  function handleError(error, title) {
    if (error && error.status === 401) {
      state.token = "";
      try { localStorage.removeItem(STORAGE_KEY); } catch (err) {}
      state.screen = "token";
      state.tokenError = TOKEN_ERROR;
      state.error = null;
      render();
      return;
    }
    state.error = { title: title || "Lỗi", message: errorMessage(error) };
    render();
  }
  function errorBannerHtml() {
    if (!state.error) return "";
    return '<p class="form-error" role="alert">' + esc(state.error.title) + ": " + esc(state.error.message) + '</p>';
  }
  function resetView() {
    state.form = null;
    state.transition = null;
    state.addOpen = false;
    state.briefEditOpen = false;
    state.declareEmpty = false;
    state.wrapIssues = null;
    state.journalFilter = { brief: "all", run: "all" };
  }

  async function loadQueue() {
    state.error = null;
    const results = await Promise.all([api("/api/state"), api("/api/projects")]);
    state.briefs = results[0].briefs || [];
    state.projects = results[1].projects || [];
    state.detail = null;
    state.runData = null;
    state.screen = "queue";
    state.subtab = "verify";
    state.infoWidgetOpen = false;
    state.fontMenuOpen = false;
    state.discussion = null;
    state.deepWarn = null;
    state.pickMode = false;
    resetView();
    render({ resetScroll: true });
  }
  async function openBrief(id, subtab) {
    state.error = null;
    state.deepWarn = null;
    state.pickMode = false;
    const keepDiscussion = state.detail && state.detail.brief.id === id ? state.discussion : null;
    const results = await Promise.all([
      api("/api/briefs/" + encodeURIComponent(id)),
      api("/api/projects")
    ]);
    state.projects = results[1].projects || [];
    state.detail = results[0];
    state.runData = null;
    state.screen = "brief";
    state.subtab = ["verify", "runs", "journal", "comments", "info"].indexOf(subtab) >= 0 ? subtab : "verify";
    state.fontMenuOpen = false;
    resetView();
    state.discussion = keepDiscussion;
    state.paneReset = true;
    render();
  }
  async function openRun(id, subtab) {
    state.error = null;
    state.deepWarn = null;
    state.pickMode = false;
    const data = await api("/api/runs/" + encodeURIComponent(id));
    const keepDiscussion = state.detail && state.detail.brief.id === data.run.briefId ? state.discussion : null;
    const results = await Promise.all([
      api("/api/briefs/" + encodeURIComponent(data.run.briefId)),
      api("/api/projects")
    ]);
    state.projects = results[1].projects || [];
    state.detail = results[0];
    state.runData = data;
    state.screen = "run";
    state.subtab = ["verify", "journal", "meta"].indexOf(subtab) >= 0 ? subtab : "verify";
    state.fontMenuOpen = false;
    resetView();
    state.discussion = keepDiscussion;
    state.paneReset = true;
    render();
  }
  async function reload() {
    const subtab = state.subtab;
    if (state.screen === "run" && state.runData) await openRun(state.runData.run.id, subtab);
    else if (state.screen === "brief" && state.detail) await openBrief(state.detail.brief.id, subtab);
    else await loadQueue();
  }

  // ---------- Markdown ----------
  function ensureMarkdownHooks() {
    if (!window.DOMPurify || window.__rmMdHooked) return;
    window.__rmMdHooked = true;
    window.DOMPurify.addHook("afterSanitizeAttributes", function (node) {
      if (node.tagName === "A") {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
      if (node.tagName === "IMG") {
        node.setAttribute("loading", "lazy");
      }
    });
  }
  function renderMarkdown(text) {
    const raw = String(text || "").trim();
    if (!raw) return '<p class="kiw-empty">không có</p>';
    const lib = window.marked;
    const parse = lib && (lib.parse || (lib.default && lib.default.parse));
    if (!parse || !window.DOMPurify) {
      return '<p>' + esc(raw).replace(/\\r?\\n/g, "<br>") + '</p>';
    }
    ensureMarkdownHooks();
    try {
      const html = parse(raw, { gfm: true, breaks: true, async: false });
      return window.DOMPurify.sanitize(html, {
        FORBID_TAGS: ["style", "script", "iframe", "form", "object", "embed", "link", "meta"],
        FORBID_ATTR: ["style"]
      });
    } catch (err) {
      return '<p>' + esc(raw).replace(/\\r?\\n/g, "<br>") + '</p>';
    }
  }
  function sectionCount(text) {
    const raw = String(text || "").trim();
    if (!raw) return "0";
    const html = renderMarkdown(raw);
    const items = (html.match(/<li[\\s>]/g) || []).length;
    if (items) return items + " mục";
    const blocks = (html.match(/<(p|h[1-6]|pre|blockquote|table)[\\s>]/g) || []).length;
    return blocks ? blocks + " đoạn" : "1 đoạn";
  }
  function mdBlockHtml(raw, label, extraClass, attrs) {
    const text = String(raw || "");
    if (!text.trim()) return "";
    const long = text.length > CLAMP_CHARS;
    const cls = "md-body" + (extraClass ? " " + extraClass : "") + (long ? " md-clamp" : "");
    let html = '<div class="' + cls + '"' + (attrs || "") + '>' + renderMarkdown(text) + '</div>';
    if (long) {
      html += '<button class="read-more" type="button" data-act="read-more" data-reader-label="' + esc(label) + '" data-reader-raw="' + esc(text) + '" title="Mở nội dung đầy đủ" aria-label="Mở nội dung đầy đủ: ' + esc(label) + '">Xem thêm...</button>';
    }
    return html;
  }
  function readerModalHtml() {
    const r = state.reader;
    if (!r) return "";
    let body;
    if (r.code) {
      const lines = String(r.raw || "").split("\\n");
      const start = r.line || 1;
      const numbered = lines.map(function (line, index) {
        return String(start + index).padStart(4, " ") + "  " + line;
      }).join("\\n");
      body = '<div class="reader-body"><pre class="reader-code">' + esc(numbered) + '</pre></div>';
    } else {
      body = '<div class="reader-body md-body">' + renderMarkdown(r.raw) + '</div>';
    }
    return '<div class="reader-scrim" data-act="reader-close" aria-hidden="true"></div>' +
      '<section class="reader-modal" role="dialog" aria-modal="true" aria-label="' + esc(r.label) + '">' +
        '<div class="reader-head"><span class="reader-heading"><span class="reader-label">' + esc(r.label) + '</span>' +
          (r.meta ? '<span class="reader-meta">' + esc(r.meta) + '</span>' : "") + '</span>' +
          '<button class="btn ghost sm" type="button" data-act="reader-close" title="Đóng" aria-label="Đóng">' + icon("close") + '<span class="btn-text">Đóng</span></button></div>' +
        body +
      '</section>';
  }
  async function openRef(entryId, ref) {
    state.error = null;
    try {
      const data = await api("/api/journal/" + encodeURIComponent(entryId) + "/ref?ref=" + encodeURIComponent(ref));
      if (data.kind === "line") {
        state.reader = {
          label: ref,
          meta: "",
          raw: data.content || "",
          code: true,
          line: data.line || null
        };
      } else if (data.kind === "file") {
        if (data.missing || data.content == null) {
          state.reader = { label: ref, meta: "nội dung hiện tại", raw: "Không tìm thấy file ở đường dẫn của run.", code: false, line: null };
        } else {
          state.reader = {
            label: ref,
            meta: "nội dung hiện tại" + (data.truncated ? " (đã cắt bớt)" : ""),
            raw: data.content,
            code: true,
            line: 1
          };
        }
      } else {
        state.reader = { label: ref, meta: "", raw: "Ref này không trỏ tới file hay dòng cụ thể.", code: false, line: null };
      }
      state.fontMenuOpen = false;
      render();
    } catch (error) {
      if (error && error.status === 401) { handleError(error); return; }
      state.reader = { label: ref, raw: "Không đọc được ref: " + errorMessage(error), code: false, line: null };
      render();
    }
  }

  // ---------- Khung: topbar, hàng đợi, màn token ----------
  function khungFontMenuHtml() {
    const opts = [
      { key: "sm", label: "Nhỏ", pct: "90%" },
      { key: "md", label: "Vừa", pct: "100%" },
      { key: "lg", label: "Lớn", pct: "110%" },
      { key: "xl", label: "Rất lớn", pct: "120%" }
    ];
    return '<div class="font-menu" role="menu" aria-label="Cỡ chữ">' +
      '<div class="font-menu-head">Cỡ chữ</div>' +
      opts.map(function (o) {
        return '<button class="font-opt ' + (state.fontSize === o.key ? "is-active" : "") + '" type="button" role="menuitemradio" aria-checked="' + (state.fontSize === o.key) + '" data-act="set-font" data-size="' + o.key + '">' +
          '<span class="font-opt-sample font-sample-' + o.key + '">Aa</span>' +
          '<span class="font-opt-label">' + o.label + '</span>' +
          '<span class="font-opt-pct mono">' + o.pct + '</span>' +
        '</button>';
      }).join("") +
    '</div>';
  }

  function topbarHtml() {
    return '<header class="topbar"><div class="topbar-inner">' +
      brandHtml() +
      '<nav class="breadcrumb" aria-label="Đường dẫn"><a href="#queue" data-act="go-queue">' + icon("list") + ' Hàng đợi</a></nav>' +
      '<div class="topbar-actions">' +
        '<button class="nav-btn mobile-only" type="button" data-act="go-queue" title="Hàng đợi" aria-label="Hàng đợi">' + icon("list") + '</button>' +
        topbarDiscussionBtnHtml() +
        '<button class="nav-btn ' + (state.fontMenuOpen ? "is-active" : "") + '" type="button" data-act="toggle-font-menu" title="Cỡ chữ" aria-label="Cỡ chữ" aria-haspopup="menu" aria-expanded="' + (!!state.fontMenuOpen) + '">' + icon("type") + '</button>' +
        '<button class="nav-btn" type="button" data-act="go-token" title="Token human" aria-label="Token human">' + icon("key") + '</button>' +
      '</div>' +
    '</div>' + (state.fontMenuOpen ? khungFontMenuHtml() : "") + '</header>';
  }

  function queueRailHtml() {
    let html = '<aside class="queue-rail" aria-label="Hàng đợi brief">';
    html += '<div class="rail-head"><span class="rail-label">Hàng đợi</span><span class="count-badge" aria-label="' + state.briefs.length + ' brief">' + state.briefs.length + '</span></div>';
    if (state.screen === "queue") {
      html += '<p class="rail-summary">' + state.briefs.length + ' brief trong hàng đợi. Chọn một brief để xem chi tiết.</p>';
    }
    html += '<nav class="queue-list" aria-label="Danh sách brief">';
    html += state.briefs.map(function (b) {
      const active = state.screen !== "queue" && state.detail && b.id === state.detail.brief.id;
      return '<button class="queue-item ' + (active ? "is-active" : "") + '" type="button" data-act="open-brief" data-id="' + esc(b.id) + '"' + (active ? ' aria-current="page"' : '') + '>' +
        '<span class="queue-item-top"><span class="queue-slug">' + esc(b.slug) + '</span>' + statusBadge(b.status) + '</span>' +
        '<span class="queue-task">' + esc(b.task) + '</span>' +
        '<span class="queue-meta">' + esc(projectName(b.projectId)) + ' / ' + esc(fmtShort(b.updatedAt)) + '</span>' +
      '</button>';
    }).join("");
    html += '</nav>';
    html += '<div class="rail-foot"><span class="rail-user"><span class="live-dot"></span> Token human đã lưu</span><button class="text-btn" type="button" data-act="go-token">Đổi token</button></div>';
    html += '</aside>';
    return html;
  }

  function queueCardHtml(brief) {
    return '<button class="queue-card" type="button" data-act="open-brief" data-id="' + esc(brief.id) + '">' +
      '<span class="queue-card-head"><span class="queue-card-project">' + esc(projectName(brief.projectId)) + '</span><span class="queue-card-badges">' + statusBadge(brief.status) + (brief.openSessions ? '<span class="badge">' + esc(brief.openSessions) + ' phiên mở</span>' : '') + '</span></span>' +
      '<span class="queue-card-title">' + esc(brief.task) + '</span>' +
      '<span class="queue-card-why">' + esc(brief.why) + '</span>' +
      '<span class="queue-card-foot"><span class="slug">' + esc(brief.slug) + '</span><span class="time">Cập nhật ' + esc(fmtShort(brief.updatedAt)) + '</span><span class="queue-card-cta">Mở brief ' + icon("arrowRight") + '</span></span>' +
    '</button>';
  }

  function screenHtmlToken() {
    return '<div class="token-screen">' +
      '<div class="token-top">' + brandHtml() + '</div>' +
      '<main class="token-card" id="main">' +
        '<p class="eyebrow">Bước 1 / Xác thực</p>' +
        '<h1 class="token-title">Nhập token human</h1>' +
        '<p class="token-lead">Panel đọc token human từ <code>~/.local/share/runemark/human.token</code>. Token được lưu trong trình duyệt của máy này.</p>' +
        '<form class="token-form" data-form="token" novalidate>' +
          '<label class="field"><span class="field-label">Human token</span>' +
            '<input class="input mono" type="password" name="token" autocomplete="off" placeholder="Dán token...">' +
          '</label>' +
          '<p class="form-error" data-form-error role="alert">' + esc(state.tokenError) + '</p>' +
          '<button class="btn primary lg" type="button" data-act="form-submit" title="Lưu token" aria-label="Lưu token">' + icon("lock") + '<span class="btn-text">Lưu token</span></button>' +
        '</form>' +
      '</main>' +
    '</div>';
  }

  function khungQueueHtml() {
    let counts = { draft: 0, ready: 0, dropped: 0 };
    state.briefs.forEach(function (b) { if (counts[b.status] != null) counts[b.status] += 1; });
    const mainHtml = '<main class="panes-scroll-body" id="main">' +
      '<div class="queue-intro"><h1 class="page-title">Hàng đợi</h1></div>' +
      errorBannerHtml() +
      (state.briefs.length
        ? '<div class="queue-cards khung-queue-cards">' + state.briefs.map(queueCardHtml).join("") + '</div>'
        : emptyBlock("Chưa có brief nào.", "Tạo brief mới bằng CLI hoặc để agent soạn khi mở phiên.")) +
    '</main>';
    const sideHtml = '<section class="side-block"><div class="side-label">Tổng quan</div><dl class="side-facts">' +
      sideFactHtml("Brief", '<span class="mono">' + state.briefs.length + '</span>') +
      sideFactHtml("Project", '<span class="mono">' + state.projects.length + '</span>') +
      sideFactHtml("Chờ chạy", '<span class="mono">' + counts.ready + '</span>') +
      sideFactHtml("Nháp", '<span class="mono">' + counts.draft + '</span>') +
      '</dl></section>';
    return khungFrameHtml("queue", mainHtml, sideHtml, null);
  }

  // ---------- Khung: header gộp, khung giữa, khung phải ----------
  function khungHeaderActionsHtml(brief) {
    let html = "";
    if (brief.status === "draft") {
      html += '<button class="btn primary" type="button" data-act="approve" data-id="' + esc(brief.id) + '" title="Duyệt brief" aria-label="Duyệt brief">' + icon("check") + '<span class="btn-text">Duyệt brief</span></button>';
    }
    const runs = runsOf();
    const canMarkDone = brief.status === "ready" && runs.length > 0 && runs.every(function (r) { return r.outcome === "wrapped"; });
    if (canMarkDone) {
      html += '<button class="btn primary" type="button" data-act="done" data-id="' + esc(brief.id) + '" title="Đánh dấu brief done" aria-label="Đánh dấu brief done">' + icon("checkCircle") + '<span class="btn-text">Done</span></button>';
    }
    if (brief.status !== "dropped" && brief.status !== "done") {
      html += '<button class="btn danger-ghost" type="button" data-act="drop" data-id="' + esc(brief.id) + '" title="Bỏ brief" aria-label="Bỏ brief">' + icon("trash") + '<span class="btn-text">Bỏ brief</span></button>';
    }
    return html;
  }

  function khungHeaderHtml(opts) {
    const brief = opts.brief;
    const open = !!state.infoWidgetOpen;
    const toggleLabel = open ? "Đóng thông tin brief" : "Mở thông tin brief";
    return '<header class="pane-hero khung-hero khung-header"><div class="khung-header-inner">' +
      '<div class="khung-header-left"><button class="btn ghost khung-back-btn" type="button" data-act="' + opts.backAct + '"' + (opts.backId ? ' data-id="' + esc(opts.backId) + '"' : '') + ' title="' + esc(opts.backLabel) + '" aria-label="' + esc(opts.backLabel) + '">' + icon("arrowLeft") + '<span class="btn-text">' + esc(opts.backLabel) + '</span></button></div>' +
      '<div class="khung-header-center"><span class="khung-session-name mono" title="' + esc(brief.slug) + '">' + esc(brief.slug) + '</span>' +
        '<button class="btn ghost khung-expand-btn' + (open ? " is-active" : "") + '" type="button" data-act="toggle-info" title="' + toggleLabel + '" aria-label="' + toggleLabel + '" aria-expanded="' + open + '">' + icon("chevronDown") + '<span class="btn-text">' + toggleLabel + '</span></button>' +
      '</div>' +
      '<div class="khung-header-right">' + (opts.actionsHtml || "") + (opts.statusHtml || "") + '</div>' +
    '</div></header>';
  }

  function khungBriefHeaderHtml(brief) {
    return khungHeaderHtml({
      brief: brief,
      backAct: "go-queue",
      backLabel: "Về hàng đợi",
      actionsHtml: khungHeaderActionsHtml(brief),
      statusHtml: statusBadge(brief.status)
    });
  }

  function khungRunHeaderHtml(brief, run) {
    return khungHeaderHtml({
      brief: brief,
      backAct: "back-brief",
      backId: brief.id,
      backLabel: "Quay lại brief",
      actionsHtml: "",
      statusHtml: outcomeBadge(run.wrappedAt ? run.outcome : null)
    });
  }

  function khungInfoSections(brief) {
    return [
      { key: "context", label: "Context", sub: "Bối cảnh", icon: "file", text: brief.context || "" },
      { key: "out", label: "Out", sub: "Ngoài phạm vi", icon: "minusCircle", text: brief.out || "" },
      { key: "open", label: "Open", sub: "Câu hỏi mở", icon: "help", text: brief.open || "" }
    ];
  }

  function kiwSectionHtml(sec, brief) {
    const targetKey = "field:" + sec.key;
    return '<section class="kiw-section' + pickableClass(targetKey) + '" data-section="' + sec.key + '" data-comment-target="' + esc(targetKey) + '"' + pickTargetAttrs(targetKey, "Trường " + sec.key) + '>' +
      '<div class="kiw-sec-head"><span class="kiw-sec-icon">' + icon(sec.icon) + '</span>' +
        '<span class="kiw-sec-name"><span class="kiw-sec-title">' + sec.label + '</span><span class="kiw-sec-sub">' + sec.sub + '</span></span>' +
        '<span class="kiw-sec-count">' + sectionCount(sec.text) + '</span>' + pickSessionBadgeHtml(targetKey) + '</div>' +
      '<div class="kiw-sec-body md-body" data-quote-target="' + esc(targetKey) + '">' + renderMarkdown(sec.text) + '</div>' +
    '</section>';
  }

  function khungInfoInnerHtml(brief) {
    const sections = khungInfoSections(brief);
    const active = ["context", "out", "open"].indexOf(state.innerTab) >= 0 ? state.innerTab : "context";
    const activeSec = sections.find(function (s) { return s.key === active; }) || sections[0];
    const head = '<div class="kiw-head">' +
      '<span class="kiw-kicker">' + esc(projectName(brief.projectId)) + '</span>' +
      '<span class="kiw-slug mono">' + esc(brief.slug) + '</span>' +
      '<button class="btn ghost sm" type="button" data-act="toggle-info" title="Đóng thông tin brief" aria-label="Đóng thông tin brief">' + icon("close") + '<span class="btn-text">Đóng</span></button>' +
    '</div>';
    const meta = '<div class="kiw-meta">' + statusBadge(brief.status) +
      '<span class="kiw-meta-item">' + esc(projectName(brief.projectId)) + '</span>' +
      '<span class="kiw-meta-item">cập nhật ' + esc(fmtShort(brief.updatedAt)) + '</span>' +
      (brief.readyAt ? '<span class="kiw-meta-item">duyệt ' + esc(fmtShort(brief.readyAt)) + '</span>' : '') +
    '</div>';
    const taskKey = "field:task";
    const whyKey = "field:why";
    const main = '<div class="kiw-main">' + meta +
      '<h2 class="kiw-title' + pickableClass(taskKey) + '" data-target-context="field:task" data-quote-target="field:task" data-comment-target="' + esc(taskKey) + '"' + pickTargetAttrs(taskKey, "Trường task") + '>' + esc(brief.task) + pickSessionBadgeHtml(taskKey) + '</h2>' +
      '<div class="kiw-why md-body' + pickableClass(whyKey) + '" data-target-context="field:why" data-quote-target="field:why" data-comment-target="' + esc(whyKey) + '"' + pickTargetAttrs(whyKey, "Trường why") + '>' + renderMarkdown(brief.why) + pickSessionBadgeHtml(whyKey) + '</div>' +
    '</div>';
    const tabs = '<div class="kiw-tabs" role="tablist" aria-label="Các phần của brief">' + sections.map(function (s) {
      return '<button class="kiw-tab ' + (s.key === active ? "is-active" : "") + '" type="button" role="tab" aria-selected="' + (s.key === active) + '" data-act="set-inner-tab" data-tab="' + s.key + '">' +
        icon(s.icon) + '<span class="kiw-tab-label">' + s.label + '</span><span class="kiw-tab-sub">' + s.sub + '</span><span class="kiw-tab-count">' + sectionCount(s.text) + '</span>' +
      '</button>';
    }).join("") + '</div>';
    return head + '<div class="kiw-body inner-tabs">' + (state.pickMode ? pickBarHtml() : "") + main + tabs +
      '<div class="kiw-tab-panel" role="tabpanel">' + kiwSectionHtml(activeSec, brief) + '</div>' +
    '</div>';
  }

  function khungInfoWidgetHtml(brief) {
    return '<aside class="khung-info-widget" role="dialog" aria-label="Thông tin brief">' + khungInfoInnerHtml(brief) + '</aside>';
  }

  function khungFrameHtml(mode, mainHtml, sideHtml, brief) {
    const open = !!(brief && state.infoWidgetOpen);
    const widget = open ? khungInfoWidgetHtml(brief) : "";
    const scrim = open ? '<div class="kiw-scrim" data-act="close-info" aria-hidden="true"></div>' : "";
    const railHandle = mode === "queue" ? "" : '<div class="pane-resize pane-resize-rail" data-resize="rail" role="separator" aria-orientation="vertical" aria-label="Kéo đổi bề rộng hàng đợi" title="Kéo đổi bề rộng hàng đợi" tabindex="0"></div>';
    const sideHandle = '<div class="pane-resize pane-resize-side" data-resize="side" role="separator" aria-orientation="vertical" aria-label="Kéo đổi bề rộng cột phụ" title="Kéo đổi bề rộng cột phụ" tabindex="0"></div>';
    return '<div class="app-frame app-frame-khung khung-' + mode + '">' + topbarHtml() + (mode === "queue" ? "" : queueRailHtml()) +
      '<div class="panes-main">' + scrim + railHandle + sideHandle + '<div class="panes-main-col">' + mainHtml + '</div>' + widget + '</div>' +
      '<aside class="panes-side" aria-label="' + (mode === "run" ? "Wrap và run" : "Tóm tắt") + '">' + sideHtml + '</aside>' +
    '</div>';
  }

  // ---------- Brief: banner, form sửa, thông tin ----------
  function droppedBanner(brief) {
    if (brief.status !== "dropped") return "";
    return '<div class="dropped-banner" role="status">' + icon("alert") + '<div><strong>Brief đã bị bỏ.</strong> Brief dropped từ chối mọi sửa brief và verify; dữ liệu vẫn đọc được.</div></div>';
  }
  function factHtml(label, valueHtml, wide) {
    return '<div class="fact' + (wide ? " span-2" : "") + '"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  function editHint(brief) {
    if (brief.status === "draft") return "Brief đang draft: lưu vẫn giữ draft và ghi journal brief_changed.";
    if (brief.status === "ready") {
      return activeRunOf()
        ? "Brief đang có run mở: lưu giữ nguyên ready, không đổi snapshot của run, và ghi brief_changed."
        : "Brief ready chưa có run active: lưu sẽ đưa brief về draft và readyAt thành null.";
    }
    if (brief.status === "done") return "Brief done không sửa được.";
    return "Brief dropped không sửa được.";
  }
  function briefEditFormHtml(brief) {
    return '<form class="inline-form brief-edit-form" data-form="brief-edit" data-id="' + esc(brief.id) + '" novalidate>' +
      '<div class="inline-form-head"><span class="inline-form-title">Sửa brief</span><span class="section-hint">Mọi thay đổi cần reason</span></div>' +
      '<div class="inline-form-grid">' +
        '<label class="field"><span class="field-label">slug</span><input class="input mono" name="slug" autocomplete="off" value="' + esc(brief.slug) + '"></label>' +
        '<label class="field"><span class="field-label">task</span><input class="input" name="task" autocomplete="off" value="' + esc(brief.task) + '"></label>' +
        '<label class="field span-2"><span class="field-label">why</span><textarea class="input" name="why" rows="2">' + esc(brief.why) + '</textarea></label>' +
        '<label class="field span-2"><span class="field-label">context</span><textarea class="input" name="context" rows="2">' + esc(brief.context) + '</textarea></label>' +
        '<label class="field span-2"><span class="field-label">out (ngoài phạm vi)</span><textarea class="input" name="out" rows="2">' + esc(brief.out) + '</textarea></label>' +
        '<label class="field span-2"><span class="field-label">open (câu hỏi mở)</span><textarea class="input" name="open" rows="2">' + esc(brief.open) + '</textarea></label>' +
        '<label class="field span-2"><span class="field-label">Lý do (bắt buộc)</span><input class="input" name="reason" autocomplete="off" placeholder="Vì sao sửa brief?"></label>' +
      '</div>' +
      '<p class="form-hint">' + esc(editHint(brief)) + '</p>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Lưu brief" aria-label="Lưu brief">' + icon("check") + '<span class="btn-text">Lưu brief</span></button><button class="btn ghost sm" type="button" data-act="brief-edit-cancel" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function briefInfoBlockHtml(brief) {
    const facts = [
      factHtml("slug", '<span class="mono">' + esc(brief.slug) + '</span>'),
      factHtml("status", statusBadge(brief.status)),
      factHtml("project", esc(projectName(brief.projectId))),
      factHtml("projectId", '<span class="mono">' + esc(brief.projectId) + '</span>'),
      factHtml("createdAt", esc(fmtFull(brief.createdAt))),
      factHtml("updatedAt", esc(fmtFull(brief.updatedAt))),
      factHtml("readyAt", brief.readyAt ? esc(fmtFull(brief.readyAt)) : "null"),
      factHtml("id", '<span class="mono">' + esc(brief.id) + '</span>', true)
    ].join("");
    let editor;
    if (brief.status === "dropped") {
      editor = '<p class="note-block">Brief dropped từ chối mọi sửa brief và verify. Dữ liệu bên trên vẫn đọc được.</p>';
    } else if (brief.status === "done") {
      editor = '<p class="note-block">Brief done là read-only: không sửa được brief, verify hay tạo run mới.</p>';
    } else if (state.briefEditOpen) {
      editor = briefEditFormHtml(brief);
    } else {
      editor = '<div class="info-actions"><button class="btn ghost sm" type="button" data-act="brief-edit-open" title="Sửa brief" aria-label="Sửa brief">' + icon("edit") + '<span class="btn-text">Sửa brief</span></button><span class="section-hint">' + esc(editHint(brief)) + '</span></div>';
    }
    return '<div class="info-block"><dl class="facts-grid">' + facts + '</dl>' + editor + '</div>';
  }
  function infoSectionHtml(brief, opts) {
    const head = '<div class="section-head"><div><h2 class="section-title">Thông tin brief</h2><p class="section-sub">Metadata và các trường của brief. Sửa brief cần reason và ghi journal brief_changed.</p></div></div>';
    return (opts && opts.hideHead ? "" : head) + briefInfoBlockHtml(brief);
  }

  // ---------- Verify: thẻ, form, section ----------
  function verifyStats(items) {
    if (!items.length) return "Chưa có tiêu chí nào.";
    const count = function (s) { return items.filter(function (i) { return i.state === s; }).length; };
    const locked = items.filter(function (i) { return i.lockedAt && i.group === "agent"; }).length;
    const parts = [count("đạt") + " đạt", count("chờ-human") + " chờ human", count("chưa-làm") + " chưa làm", count("chưa-đạt") + " chưa đạt"];
    if (count("chưa-kiểm")) parts.push(count("chưa-kiểm") + " chưa kiểm");
    if (locked) parts.push(locked + " đang khóa");
    return parts.join(" / ");
  }
  function resultFormHtml(item) {
    const selected = HUMAN_RESULT_STATES.indexOf(item.state) >= 0 ? item.state : "";
    const needsEvidence = selected === "đạt" || selected === "chưa-đạt";
    const needsReason = selected === "chưa-đạt" || selected === "chưa-kiểm";
    return '<form class="inline-form" data-form="result" data-id="' + esc(item.id) + '" novalidate>' +
      '<div class="inline-form-head"><span class="inline-form-title">Sửa kết quả ' + esc(item.code) + '</span><span class="section-hint">Đang là ' + esc(item.state) + '</span></div>' +
      '<div class="inline-form-grid">' +
        '<label class="field"><span class="field-label">Trạng thái</span><select class="input" name="to" data-result-to>' +
          '<option value=""' + (selected === "" ? " selected" : "") + '>Chọn trạng thái</option>' +
          '<option value="đạt"' + (selected === "đạt" ? " selected" : "") + '>Đạt</option>' +
          '<option value="chưa-đạt"' + (selected === "chưa-đạt" ? " selected" : "") + '>Chưa đạt</option>' +
          '<option value="chưa-kiểm"' + (selected === "chưa-kiểm" ? " selected" : "") + '>Chưa kiểm</option>' +
        '</select></label>' +
        '<label class="field"' + (needsEvidence ? "" : " hidden") + ' data-evidence-field><span class="field-label">Bằng chứng (bắt buộc cho Đạt và Chưa đạt)</span><input class="input" name="evidence" autocomplete="off" value="' + esc(needsEvidence ? (item.evidence || "") : "") + '" placeholder="Lệnh chạy hoặc kết quả kiểm"' + (needsEvidence ? "" : " disabled") + '></label>' +
        '<label class="field span-2"' + (needsReason ? "" : " hidden") + ' data-reason-field><span class="field-label">Lý do (bắt buộc cho Chưa đạt và Chưa kiểm)</span><input class="input" name="reason" autocomplete="off" value="' + esc(needsReason ? (item.reason || "") : "") + '" placeholder="Vì sao bạn đổi kết quả này?"' + (needsReason ? "" : " disabled") + '></label>' +
      '</div>' +
      '<p class="form-hint">Đạt cần evidence, không bắt buộc reason; Chưa đạt cần evidence và reason; Chưa kiểm cần reason.</p>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Lưu kết quả" aria-label="Lưu kết quả">' + icon("check") + '<span class="btn-text">Lưu kết quả</span></button><button class="btn ghost sm" type="button" data-act="form-cancel" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function transitionModalHtml() {
    const t = state.transition;
    if (!t) return "";
    const item = findVerifyItem(t.itemId);
    if (!item) return "";
    const needsEvidence = t.to === "đạt" || t.to === "chưa-đạt";
    const needsReason = t.to === "chưa-đạt" || t.to === "chưa-kiểm";
    const label = "Chuyển " + item.code + " sang " + t.to;
    return '<div class="reader-scrim" data-act="transition-close" aria-hidden="true"></div>' +
      '<section class="reader-modal" role="dialog" aria-modal="true" aria-label="' + esc(label) + '">' +
        '<div class="reader-head"><span class="reader-label">' + esc(item.code) + ' → ' + esc(t.to) + '</span>' +
          '<button class="btn ghost sm" type="button" data-act="transition-close" title="Đóng" aria-label="Đóng">' + icon("close") + '<span class="btn-text">Đóng</span></button></div>' +
        '<div class="reader-body">' +
          '<form class="inline-form" data-form="transition" data-id="' + esc(item.id) + '" novalidate>' +
            '<input type="hidden" name="to" value="' + esc(t.to) + '">' +
            (needsEvidence ? '<label class="field"><span class="field-label">Bằng chứng (bắt buộc)</span><input class="input" name="evidence" autocomplete="off" value="' + esc(item.evidence || "") + '" placeholder="Lệnh chạy hoặc kết quả kiểm"></label>' : "") +
            (needsReason ? '<label class="field"><span class="field-label">Lý do (bắt buộc)</span><input class="input" name="reason" autocomplete="off" value="' + esc(item.reason || "") + '" placeholder="Vì sao đổi kết quả này?"></label>' : "") +
            '<p class="form-hint">Đây là chuyển trạng thái của ' + esc(item.code) + ': ' + esc(item.state) + ' → ' + esc(t.to) + '.</p>' +
            '<p class="form-error" data-form-error role="alert"></p>' +
            '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Lưu kết quả" aria-label="Lưu kết quả">' + icon("check") + '<span class="btn-text">Lưu kết quả</span></button><button class="btn ghost sm" type="button" data-act="transition-close" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
          '</form>' +
        '</div>' +
      '</section>';
  }
  function syncResultFields(form) {
    const select = form.querySelector("[data-result-to]");
    if (!select) return;
    const to = select.value;
    const needsEvidence = to === "đạt" || to === "chưa-đạt";
    const needsReason = to === "chưa-đạt" || to === "chưa-kiểm";
    const evidenceField = form.querySelector("[data-evidence-field]");
    const reasonField = form.querySelector("[data-reason-field]");
    if (evidenceField) {
      evidenceField.hidden = !needsEvidence;
      const input = evidenceField.querySelector("input");
      if (input) input.disabled = !needsEvidence;
    }
    if (reasonField) {
      reasonField.hidden = !needsReason;
      const input = reasonField.querySelector("input");
      if (input) input.disabled = !needsReason;
    }
  }
  function definitionFormHtml(item) {
    return '<form class="inline-form" data-form="definition" data-id="' + esc(item.id) + '" novalidate>' +
      '<div class="inline-form-head"><span class="inline-form-title">Sửa định nghĩa ' + esc(item.code) + '</span><span class="section-hint">Mã ' + esc(item.code) + ' không đổi</span></div>' +
      '<label class="field"><span class="field-label">Nội dung tiêu chí</span><textarea class="input" name="text" rows="2">' + esc(item.text) + '</textarea></label>' +
      '<div class="inline-form-grid">' +
        '<label class="field"><span class="field-label">Nhóm</span><select class="input" name="group">' +
          '<option value="agent"' + (item.group === "agent" ? " selected" : "") + '>agent</option>' +
          '<option value="human"' + (item.group === "human" ? " selected" : "") + '>human</option>' +
        '</select></label>' +
        '<label class="field"><span class="field-label">Lý do (bắt buộc)</span><input class="input" name="reason" autocomplete="off" placeholder="Vì sao sửa định nghĩa?"></label>' +
      '</div>' +
      '<p class="form-hint">Mục chờ-human không đổi sang nhóm agent được (invalid_group_state). Lưu thành công ghi brief_changed với action verify_edited.</p>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Lưu định nghĩa" aria-label="Lưu định nghĩa">' + icon("check") + '<span class="btn-text">Lưu định nghĩa</span></button><button class="btn ghost sm" type="button" data-act="form-cancel" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function deleteFormHtml(item) {
    return '<form class="inline-form" data-form="delete" data-id="' + esc(item.id) + '" novalidate>' +
      '<div class="inline-form-head"><span class="inline-form-title">Xóa tiêu chí ' + esc(item.code) + '</span></div>' +
      '<p class="form-prompt">Xóa mục này khỏi brief? Thao tác ghi journal brief_changed với action verify_deleted.</p>' +
      '<label class="field"><span class="field-label">Lý do (bắt buộc)</span><input class="input" name="reason" autocomplete="off" placeholder="Vì sao xóa tiêu chí này?"></label>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn danger sm" type="button" data-act="form-submit" title="Xác nhận xóa" aria-label="Xác nhận xóa">' + icon("trash") + '<span class="btn-text">Xác nhận xóa</span></button><button class="btn ghost sm" type="button" data-act="form-cancel" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function unlockFormHtml(item) {
    return '<form class="inline-form" data-form="unlock" data-id="' + esc(item.id) + '" novalidate>' +
      '<div class="inline-form-head"><span class="inline-form-title">Mở khóa tiêu chí ' + esc(item.code) + '</span><span class="section-hint">Khóa từ ' + esc(fmtShort(item.lockedAt)) + '</span></div>' +
      '<p class="form-prompt">Khóa chỉ chặn agent; human vẫn sửa trực tiếp được và lần sửa tự gỡ khóa. Mở khóa ở đây để agent được thử lại; cần reason và ghi journal verify_unlocked.</p>' +
      '<label class="field"><span class="field-label">Lý do mở khóa (bắt buộc)</span><input class="input" name="reason" autocomplete="off" placeholder="Vì sao bạn mở khóa mục này?"></label>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Xác nhận mở khóa" aria-label="Xác nhận mở khóa">' + icon("unlock") + '<span class="btn-text">Xác nhận mở khóa</span></button><button class="btn ghost sm" type="button" data-act="form-cancel" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function addVerifyFormHtml() {
    return '<form class="inline-form" data-form="add-verify" novalidate>' +
      '<div class="inline-form-head"><span class="inline-form-title">Thêm tiêu chí kiểm</span><button class="icon-btn" type="button" data-act="add-cancel" aria-label="Đóng form thêm tiêu chí">' + icon("close") + '</button></div>' +
      '<div class="inline-form-grid">' +
        '<label class="field"><span class="field-label">Mã</span><input class="input mono" name="code" autocomplete="off" placeholder="V6"></label>' +
        '<label class="field"><span class="field-label">Nhóm</span><select class="input" name="group"><option value="agent">agent</option><option value="human">human</option></select></label>' +
        '<label class="field span-2"><span class="field-label">Nội dung tiêu chí</span><input class="input" name="text" autocomplete="off" placeholder="Điều kiện kiểm được, viết để phán đúng hoặc sai"></label>' +
        '<label class="field span-2"><span class="field-label">Lý do (bắt buộc)</span><input class="input" name="reason" autocomplete="off" placeholder="Vì sao thêm tiêu chí này?"></label>' +
      '</div>' +
      '<p class="form-hint">Mã trùng trong brief bị từ chối (verify_code_duplicate). Mục mới bắt đầu ở chưa-làm; lưu ghi brief_changed với action verify_added.</p>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Thêm tiêu chí" aria-label="Thêm tiêu chí">' + icon("plus") + '<span class="btn-text">Thêm tiêu chí</span></button><button class="btn ghost sm" type="button" data-act="add-cancel" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function verifyActionsHtml(brief, item, opts) {
    const canEdit = opts.canEdit && brief.status !== "dropped" && brief.status !== "done";
    if (!canEdit) return "";
    const locked = !!item.lockedAt && item.group === "agent";
    const form = state.form && state.form.itemId === item.id ? state.form : null;
    if (form) {
      if (form.kind === "result") return resultFormHtml(item);
      if (form.kind === "definition") return definitionFormHtml(item);
      if (form.kind === "delete") return deleteFormHtml(item);
      if (form.kind === "unlock") return unlockFormHtml(item);
    }
    let actions = "";
    if (locked) {
      actions += '<span class="action-label">Mục đang khóa</span>' +
        '<button class="btn sm" type="button" data-act="unlock-open" data-id="' + esc(item.id) + '" title="Mở khóa cho agent thử lại" aria-label="Mở khóa">' + icon("unlock") + '<span class="btn-text">Mở khóa</span></button>';
    }
    if (opts.canEditResult) {
      const decided = HUMAN_RESULT_STATES.indexOf(item.state) >= 0;
      actions += '<span class="action-label">Chuyển</span>' +
        '<button class="btn primary sm" type="button" data-act="transition-open" data-id="' + esc(item.id) + '" data-to="đạt" title="Chuyển sang Đạt" aria-label="Chuyển sang Đạt">' + icon("check") + '<span class="btn-text">Đạt</span></button>' +
        '<button class="btn ghost sm" type="button" data-act="transition-open" data-id="' + esc(item.id) + '" data-to="chưa-đạt" title="Chuyển sang Chưa đạt" aria-label="Chuyển sang Chưa đạt">' + icon("alert") + '<span class="btn-text">Chưa đạt</span></button>' +
        '<button class="btn ghost sm" type="button" data-act="transition-open" data-id="' + esc(item.id) + '" data-to="chưa-kiểm" title="Chuyển sang Chưa kiểm" aria-label="Chuyển sang Chưa kiểm">' + icon("clock") + '<span class="btn-text">Chưa kiểm</span></button>';
      if (decided) {
        actions += '<button class="btn ghost sm" type="button" data-act="result-edit-open" data-id="' + esc(item.id) + '" title="Sửa kết quả" aria-label="Sửa kết quả">' + icon("edit") + '<span class="btn-text">Sửa</span></button>';
      }
    }
    actions += '<button class="btn ghost sm" type="button" data-act="definition-open" data-id="' + esc(item.id) + '" title="Sửa định nghĩa" aria-label="Sửa định nghĩa">' + icon("sliders") + '<span class="btn-text">Sửa định nghĩa</span></button>' +
      '<button class="btn ghost sm" type="button" data-act="delete-open" data-id="' + esc(item.id) + '" title="Xóa" aria-label="Xóa">' + icon("trash") + '<span class="btn-text">Xóa</span></button>';
    return '<div class="verify-actions">' + actions + '</div>';
  }
  function verifyCardHtml(brief, item, opts) {
    const locked = !!item.lockedAt && item.group === "agent";
    const pendingHuman = item.group === "human" && (item.state === "chưa-làm" || item.state === "chờ-human");
    const targetKey = "item:" + item.id;
    const badges = [];
    const pickBadge = pickSessionBadgeHtml(targetKey);
    if (pickBadge) badges.push(pickBadge);
    if (pendingHuman) badges.push('<span class="badge no-dot need-badge" style="background:var(--accent-soft);color:var(--accent);border:1px solid var(--accent-line)">' + icon("clock") + ' cần bạn chốt</span>');
    if (locked) badges.push('<span class="badge state-locked no-dot">' + icon("lock") + ' đang khóa</span>');
    badges.push(stateBadge(item.state));
    let html = '<article class="verify-card' + (pendingHuman ? " needs-human" : "") + (locked ? " is-locked" : "") + pickableClass(targetKey) + '" data-verify-code="' + esc(item.code) + '" data-verify-id="' + esc(item.id) + '" data-comment-target="' + esc(targetKey) + '"' + pickTargetAttrs(targetKey, item.code) + '>' +
      '<div class="verify-head">' +
        '<div class="verify-code-wrap"><span class="code-badge">' + esc(item.code) + '</span><span class="group-tag ' + esc(item.group) + '">nhóm ' + esc(item.group) + '</span>' +
          '<span class="verify-meta"><span class="dot-sep"></span><span>cập nhật ' + esc(fmtShort(item.updatedAt)) + '</span></span>' +
        '</div>' +
        '<div class="verify-badges">' + badges.join("") + '</div>' +
      '</div>' +
      mdBlockHtml(item.text, "Tiêu chí " + item.code, "verify-text", ' data-quote-target="item:' + esc(item.id) + '"');
    const detail = [];
    if (item.reason) detail.push('<div class="verify-detail-row md-stack"><span class="verify-detail-label">Lý do</span>' + mdBlockHtml(item.reason, "Lý do " + item.code) + '</div>');
    if (item.evidence) detail.push('<div class="verify-detail-row md-stack"><span class="verify-detail-label">Bằng chứng</span>' + mdBlockHtml(item.evidence, "Bằng chứng " + item.code) + '</div>');
    if (locked) detail.push('<div class="verify-detail-row"><span class="verify-detail-label">Khóa lúc</span><span class="verify-reason">' + esc(fmtShort(item.lockedAt)) + '. Agent bị chặn; human vẫn sửa được, lần sửa tự gỡ khóa.</span></div>');
    if (detail.length) html += '<div class="verify-detail">' + detail.join("") + '</div>';
    html += verifyActionsHtml(brief, item, opts);
    html += '</article>';
    return html;
  }
  function verifySectionHtml(brief, items, opts) {
    const canAdd = opts.canEdit && brief.status !== "dropped" && brief.status !== "done";
    const list = items.length
      ? '<div class="verify-list">' + items.map(function (item) { return verifyCardHtml(brief, item, opts); }).join("") + '</div>'
      : emptyBlock("Chưa có tiêu chí kiểm.", "Thêm tiêu chí để brief có điều kiện chốt rõ ràng.");
    const hideHead = opts && opts.hideHead;
    const addButton = canAdd ? '<div class="section-head-actions"><button class="btn ghost sm" type="button" data-act="add-open" title="Thêm tiêu chí" aria-label="Thêm tiêu chí">' + icon("plus") + '<span class="btn-text">Thêm tiêu chí</span></button></div>' : "";
    const head = hideHead
      ? (canAdd ? '<div class="section-tools">' + addButton + '</div>' : "")
      : '<div class="section-head"><div><h2 class="section-title">Tiêu chí kiểm <span class="title-count">' + items.length + '</span></h2><p class="section-sub">' + esc(verifyStats(items)) + '</p></div>' + addButton + '</div>';
    return head +
      (state.addOpen && canAdd ? '<div class="add-verify-wrap">' + addVerifyFormHtml() + '</div>' : "") +
      list +
      (items.length && canAdd ? '<p class="section-foot">Mọi thao tác sửa của human cần reason khác rỗng và ghi journal. Mục đang khóa chỉ mở khóa được, không sửa hay xóa.</p>' : "");
  }

  // ---------- Runs, journal, wrap ----------
  function runCardHtml(brief, run) {
    return '<div class="run-card">' +
      '<button class="run-card-main" type="button" data-act="open-run" data-id="' + esc(run.id) + '" data-brief="' + esc(brief.id) + '">' +
        '<span class="run-title-row">Attempt #' + run.attempt + ' ' + outcomeBadge(run.wrappedAt ? run.outcome : null) + '</span>' +
        '<span class="run-meta"><span class="mono">' + esc(run.id) + '</span><span>bắt đầu ' + esc(fmtShort(run.startedAt)) + '</span>' + (run.branch ? '<span class="mono">' + esc(run.branch) + '</span>' : "") + (run.wrappedAt ? '<span>đóng ' + esc(fmtShort(run.wrappedAt)) + '</span>' : "") + '</span>' +
      '</button>' +
      '<button class="btn ' + (run.wrappedAt ? "ghost" : "primary") + ' sm" type="button" data-act="open-run" data-id="' + esc(run.id) + '" data-brief="' + esc(brief.id) + '" title="Mở run" aria-label="Mở run">' + icon("play") + '<span class="btn-text">Mở run</span></button>' +
    '</div>';
  }
  function runsSectionHtml(brief, runs, opts) {
    const head = '<div class="section-head"><div><h2 class="section-title">Lượt chạy <span class="title-count">' + runs.length + '</span></h2><p class="section-sub">' + (runs.length ? "Mỗi run giữ snapshot brief lúc bắt đầu." : "Chưa có run nào cho brief này.") + '</p></div></div>';
    return (opts && opts.hideHead ? "" : head) +
      (runs.length
        ? '<div class="run-list">' + runs.map(function (r) { return runCardHtml(brief, r); }).join("") + '</div>'
        : emptyBlock("Chưa có lượt chạy.", "Duyệt brief rồi mở run để bắt đầu ghi journal và chốt tiêu chí."));
  }
  function journalCategory(type) {
    if (AGENT_JOURNAL_TYPES.indexOf(type) >= 0) return "decisions";
    if (type === "wrap_rejected" || type === "tool_failed") return "errors";
    return "actions";
  }
  function journalView(j) {
    const ev = parseJson(j.evidence);
    let title = j.decision || JOURNAL_LABELS[j.type] || j.type;
    let why = j.why || "";
    let rejected = j.rejected || "";
    let evidenceText = "";
    if (j.type === "verify_changed" && ev && typeof ev === "object" && !Array.isArray(ev)) {
      title = findItemCode(ev.itemId) + " chuyển sang " + (ev.to || "?");
      why = j.why || j.decision || "";
      evidenceText = "itemId: " + (ev.itemId || "?") + ", to: " + (ev.to || "?");
    } else if (j.type === "brief_changed" && ev && typeof ev === "object" && !Array.isArray(ev)) {
      if (ev.action === "verify_added") title = "Thêm tiêu chí " + (ev.code || findItemCode(ev.itemId)) + " (" + (ev.group || "?") + ")";
      else if (ev.action === "verify_edited") title = "Sửa định nghĩa " + findItemCode(ev.itemId);
      else if (ev.action === "verify_deleted") title = "Xóa tiêu chí " + (ev.code || findItemCode(ev.itemId));
      else title = "Sửa brief";
      why = j.decision || j.why || "";
      if (Array.isArray(ev.fields) && ev.fields.length) evidenceText = "Trường đã sửa: " + ev.fields.join(", ");
      else if (ev.code) evidenceText = "action: " + (ev.action || "?") + ", code: " + ev.code + ", group: " + (ev.group || "?");
    } else if (j.type === "verify_unlocked" && ev && typeof ev === "object" && !Array.isArray(ev)) {
      title = "Mở khóa tiêu chí " + findItemCode(ev.itemId);
      why = j.decision || j.why || "";
      evidenceText = "itemId: " + (ev.itemId || "?");
    } else if (j.type === "gate_approved") {
      title = "Brief đã được duyệt";
    } else if (j.type === "run_started") {
      title = "Bắt đầu lượt chạy" + (j.decision ? " (" + j.decision + ")" : "");
    } else if ((j.type === "session_attached" || j.type === "session_resumed") && ev && typeof ev === "object") {
      title = (j.type === "session_attached" ? "Gắn session " : "Tiếp tục session ") + (ev.sessionId || "") + " vào run";
    } else if (j.type === "wrap_rejected") {
      const issues = Array.isArray(ev) ? ev : (ev && ev.issues ? ev.issues : []);
      title = issues[0] && issues[0].message ? "Đóng run bị từ chối: " + issues[0].message : "Đóng run bị từ chối";
      evidenceText = issues.map(function (i) { return (i.code || "issue") + " (" + (i.kind || "?") + "): " + (i.message || ""); }).join("\\n");
    } else if (j.type === "run_wrapped") {
      title = "Run đã đóng";
    } else if (j.type === "run_abandoned") {
      title = "Run bị bỏ";
    } else if (j.type === "wrap_declared_empty") {
      title = "Xác nhận không có quyết định đáng ghi";
    } else if (j.type === "tool_failed") {
      title = j.decision || "Tool lỗi";
    } else if (AGENT_JOURNAL_TYPES.indexOf(j.type) >= 0) {
      title = j.decision || title;
      why = j.why || "";
      rejected = j.rejected || "";
      evidenceText = j.evidence || "";
    } else if (j.type === "brief_changed") {
      title = "Brief được sửa";
      why = j.decision || j.why || "";
    } else if (j.type === "verify_changed") {
      title = "Trạng thái tiêu chí thay đổi";
      why = j.why || j.decision || "";
    }
    return { title: title, why: why, rejected: rejected, evidence: evidenceText, refs: j.refs || [], stale: j.stale || [] };
  }
  function journalCardHtml(j) {
    const category = journalCategory(j.type);
    const view = journalView(j);
    const fields = [];
    if (view.rejected) fields.push('<div class="journal-field"><dt>Đã loại</dt><dd>' + mdBlockHtml(view.rejected, "Đã loại") + '</dd></div>');
    if (view.evidence) fields.push('<div class="journal-field"><dt>Bằng chứng</dt><dd>' + mdBlockHtml(view.evidence, "Bằng chứng") + '</dd></div>');
    const refs = view.refs.length
      ? '<div class="journal-refs"><span class="ref-label">Refs</span>' + view.refs.map(function (r) {
          return '<button class="ref-chip ref-link" type="button" data-act="ref-open" data-id="' + esc(j.id) + '" data-ref="' + esc(r) + '" title="Xem ref ' + esc(r) + '">' + esc(r) + '</button>';
        }).join("") + '</div>'
      : "";
    return '<article class="journal-card type-' + category + '">' +
      '<div class="journal-top"><span class="type-chip">' + esc(j.type) + '</span><span class="origin-chip origin-' + esc(j.origin) + '">' + esc(j.origin) + '</span><time class="journal-time" datetime="' + esc(j.createdAt) + '">' + esc(fmtShort(j.createdAt)) + '</time></div>' +
      mdBlockHtml(view.title, "Quyết định", "journal-title") +
      (view.why ? mdBlockHtml(view.why, "Why", "journal-why") : "") +
      (fields.length ? '<dl class="journal-fields">' + fields.join("") + '</dl>' : "") +
      refs +
    '</article>';
  }
  function journalBlockHtml(entries, scope) {
    if (!entries.length) {
      return emptyBlock("Chưa có quyết định nào.", "Journal sẽ xuất hiện ở đây khi agent ghi quyết định hoặc khi human sửa dữ liệu.");
    }
    const counts = { all: entries.length, decisions: 0, actions: 0, errors: 0 };
    entries.forEach(function (entry) { counts[journalCategory(entry.type)] += 1; });
    const filter = state.journalFilter[scope] || "all";
    const options = [
      { key: "all", label: "Tất cả" },
      { key: "decisions", label: "Quyết định" },
      { key: "actions", label: "Hành động" },
      { key: "errors", label: "Lỗi" }
    ];
    const filtered = filter === "all" ? entries : entries.filter(function (entry) { return journalCategory(entry.type) === filter; });
    return '<div class="journal-filter" role="group" aria-label="Lọc journal theo loại">' +
        options.map(function (o) {
          return '<button class="filter-btn ' + (filter === o.key ? "is-active" : "") + '" type="button" data-act="journal-filter" data-scope="' + esc(scope) + '" data-filter="' + esc(o.key) + '" aria-pressed="' + (filter === o.key) + '">' + esc(o.label) + ' <span class="filter-count">' + counts[o.key] + '</span></button>';
        }).join("") +
      '</div>' +
      (filtered.length
        ? '<div class="journal-list">' + filtered.map(journalCardHtml).join("") + '</div>'
        : '<p class="journal-empty-filter">Không có mục nào thuộc loại này.</p>');
  }
  function journalSectionHtml(entries, scope, opts) {
    const head = '<div class="section-head"><div><h2 class="section-title">Quyết định <span class="title-count">' + entries.length + '</span></h2><p class="section-sub">Journal ghi lại vì sao các lựa chọn được chốt; không sửa và không xóa.</p></div></div>';
    return (opts && opts.hideHead ? "" : head) + journalBlockHtml(entries, scope);
  }
  function runInfoBlockHtml(run, sessions) {
    const snap = parseJson(run.briefSnapshot) || {};
    const verifyStates = run.verifyStates == null
      ? "null"
      : (Array.isArray(run.verifyStates) ? run.verifyStates.map(function (x) { return x.code + ": " + x.state; }).join(", ") : String(run.verifyStates));
    const snapLabel = typeof run.briefSnapshot === "string"
      ? (snap.task ? ((snap.slug ? snap.slug + " / " : "") + snap.task) : (run.briefSnapshot || "null"))
      : "null";
    const sessionsHtml = sessions.length
      ? sessions.map(function (s) { return '<div class="info-session"><span class="mono">' + esc(s.opencodeSessionId) + '</span><span class="info-session-meta">gắn lúc ' + esc(fmtFull(s.attachedAt)) + (s.hostRef ? ' / host ' + esc(s.hostRef) : "") + '</span></div>'; }).join("")
      : '<span class="info-empty">chưa có</span>';
    const rows = [
      ["run.id", '<span class="mono">' + esc(run.id) + '</span>'],
      ["attempt", esc(run.attempt)],
      ["outcome", outcomeBadge(run.outcome)],
      ["branch", '<span class="mono">' + esc(run.branch || "không có") + '</span>'],
      ["cwd", '<span class="mono">' + esc(run.cwd || "không có") + '</span>'],
      ["host", esc(run.host || "không có")],
      ["startedAt", esc(fmtFull(run.startedAt))],
      ["wrappedAt", esc(fmtFull(run.wrappedAt))],
      ["verifyStates", '<span class="mono">' + esc(verifyStates) + '</span>'],
      ["briefSnapshot", esc(snapLabel)],
      ["sessions", sessionsHtml]
    ];
    return '<div class="info-table-wrap"><table class="info-table">' +
      '<thead><tr><th scope="col">Trường</th><th scope="col">Giá trị</th></tr></thead>' +
      '<tbody>' + rows.map(function (row) { return '<tr><th scope="row">' + esc(row[0]) + '</th><td>' + row[1] + '</td></tr>'; }).join("") + '</tbody>' +
    '</table></div>';
  }
  function issuesHtml(issues) {
    return '<div class="issues" role="alert">' +
      '<div class="issues-title">' + icon("alert") + ' Chưa đóng được run <span class="issues-count">' + issues.length + ' issue</span></div>' +
      '<ul>' + issues.map(function (i) {
        const code = i.itemId ? findItemCode(i.itemId) : "";
        return '<li><div class="issue-head"><span class="issue-code">' + esc(i.code) + '</span><span class="issue-kind">' + esc(i.kind || "needs_user") + '</span>' + (code ? '<span class="issue-item">Mục ' + esc(code) + '</span>' : "") + '</div><p>' + esc(i.message || "") + '</p></li>';
      }).join("") + '</ul>' +
    '</div>';
  }
  function wrapCardCompactHtml(run) {
    if (run.wrappedAt) {
      return '<section class="wrap-card closed compact" aria-label="Wrap">' +
        '<div class="wrap-head"><h3 class="wrap-title">' + icon("flag") + ' Wrap</h3>' + outcomeBadge(run.outcome) + '</div>' +
        '<p class="wrap-done">' + icon("check") + ' <span>' + esc(fmtShort(run.wrappedAt)) + '</span></p>' +
      '</section>';
    }
    const issues = state.wrapIssues && state.wrapIssues.length ? issuesHtml(state.wrapIssues) : "";
    return '<section class="wrap-card compact" aria-label="Wrap">' +
      '<div class="wrap-head"><h3 class="wrap-title">' + icon("flag") + ' Wrap</h3></div>' +
      '<label class="check-row"><input type="checkbox" data-change="declare-empty"' + (state.declareEmpty ? " checked" : "") + '><span>Không có quyết định đáng ghi</span></label>' +
      '<button class="btn primary full" type="button" data-act="wrap" data-id="' + esc(run.id) + '" title="Đóng run" aria-label="Đóng run">' + icon("check") + '<span class="btn-text">Đóng run</span></button>' +
      issues +
    '</section>';
  }
  function tocHtml(items) {
    return '<nav class="toc" aria-label="Mục lục trong trang">' + items.map(function (it) {
      return '<button class="toc-item ' + (state.subtab === it.key ? "is-active" : "") + '" type="button" data-act="tab" data-tab="' + esc(it.key) + '"' + (state.subtab === it.key ? ' aria-current="true"' : '') + '><span>' + esc(it.label) + '</span>' + (it.count != null ? '<span class="toc-count">' + it.count + '</span>' : "") + '</button>';
    }).join("") + '</nav>';
  }

  // ---------- Bàn luận ----------
  function commentSessionsOf() {
    return state.detail && state.detail.commentSessions ? state.detail.commentSessions : [];
  }
  function openSessionCount() {
    return commentSessionsOf().filter(function (session) { return session.status === "open"; }).length;
  }
  function sessionTargetKey(session) {
    return session.field ? "field:" + session.field : "item:" + session.verifyItemId;
  }
  function sessionTargetLabel(session) {
    if (session.field) return "Trường " + session.field;
    if (session.verifyItemId) return "Mục " + (findItemCode(session.verifyItemId) || session.verifyItemId);
    return "Chung";
  }
  function targetKeyLabel(targetKey) {
    if (targetKey.indexOf("field:") === 0) return "Trường " + targetKey.slice(6);
    return "Mục " + (findItemCode(targetKey.slice(5)) || targetKey.slice(5));
  }
  function findCommentSession(id) {
    return commentSessionsOf().find(function (session) { return session.id === id; }) || null;
  }
  function sessionsForTarget(targetKey) {
    return commentSessionsOf().filter(function (session) { return sessionTargetKey(session) === targetKey; });
  }
  function sortedSessions(sessions) {
    return sessions.slice().sort(function (a, b) {
      return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
    });
  }
  function plainExcerpt(raw, max) {
    const text = String(raw || "")
      .replace(/\\[([^\\]]+)\\]\\([^)]*\\)/g, "$1")
      .replace(/[#>*_~\\x60]+/g, " ")
      .replace(/\\s+/g, " ")
      .trim();
    if (!text) return "không có";
    return text.length > max ? text.slice(0, max).trim() + "..." : text;
  }
  function targetHref(brief, targetKey) {
    const query = new URLSearchParams();
    query.set("brief", brief.id);
    if (targetKey.indexOf("field:") === 0) {
      query.set("field", targetKey.slice(6));
    } else if (targetKey.indexOf("item:") === 0) {
      query.set("item", targetKey.slice(5));
      query.set("tab", "verify");
    }
    return "?" + query.toString();
  }
  function targetContextHtml(brief, targetKey) {
    let chip = "Component";
    let raw = "";
    let missing = false;
    if (targetKey.indexOf("field:") === 0) {
      const field = targetKey.slice(6);
      chip = "Trường " + field;
      raw = brief[field] || "";
    } else if (targetKey.indexOf("item:") === 0) {
      const item = findVerifyItem(targetKey.slice(5));
      if (item) {
        chip = item.code;
        raw = item.text || "";
      } else {
        chip = "Mục verify";
        missing = true;
      }
    }
    const excerpt = missing ? "Không tìm thấy mục verify." : plainExcerpt(raw, 160);
    const href = (targetKey.indexOf("field:") === 0 || targetKey.indexOf("item:") === 0) ? targetHref(brief, targetKey) : "";
    return '<div class="discussion-target">' +
      '<span class="code-badge">' + esc(chip) + '</span>' +
      '<div class="discussion-target-main"><div class="discussion-target-label">Component được đề cập</div>' +
      '<div class="discussion-target-text" data-quote-target="' + esc(targetKey) + '">' + esc(excerpt) + '</div></div>' +
      (href ? '<a class="btn ghost sm discussion-target-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="Mở component trong tab mới" aria-label="Mở component trong tab mới"><span class="btn-text">Xem ↗</span></a>' : "") +
    '</div>';
  }
  function quoteForTarget(targetKey) {
    return state.quotePick && state.quotePick.targetKey === targetKey ? state.quotePick.text : "";
  }
  function quoteSourceTargetKey(source) {
    if (!source) return "";
    if (source.kind === "field" && source.field) return "field:" + source.field;
    if (source.kind === "item" && source.itemId) return "item:" + source.itemId;
    return "";
  }
  function quoteSourceLabel(source) {
    if (!source) return "";
    if (source.kind === "field" && source.field) return "Trường " + source.field;
    if (source.kind === "item") return source.code || "Mục verify";
    return "";
  }
  function quotePickHtml(targetKey) {
    const text = quoteForTarget(targetKey);
    if (!text) return "";
    let label = "Quote";
    if (targetKey.indexOf("field:") === 0) label = "Quote từ Trường " + targetKey.slice(6);
    else if (targetKey.indexOf("item:") === 0) {
      const item = findVerifyItem(targetKey.slice(5));
      label = "Quote từ " + (item ? item.code : "mục verify");
    }
    return '<div class="discussion-quote-pick"><span class="ref-label">' + esc(label) + '</span><span class="discussion-quote-pick-text">' + esc(text) + '</span><button class="icon-btn" type="button" data-act="discussion-quote-clear" title="Bỏ quote" aria-label="Bỏ quote">' + icon("close") + '</button></div>';
  }
  function syncQuoteSlots() {
    const slots = document.querySelectorAll("[data-quote-slot]");
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const targetKey = slot.getAttribute("data-quote-target-key") || "";
      slot.innerHTML = quotePickHtml(targetKey);
    }
  }
  function quoteDeepHref(brief, comment) {
    const query = new URLSearchParams();
    query.set("brief", brief.id);
    if (comment.quoteSource.kind === "field") {
      query.set("field", comment.quoteSource.field);
    } else {
      query.set("item", comment.quoteSource.itemId);
      query.set("tab", "verify");
    }
    if (comment.quote) query.set("quote", comment.quote);
    if (comment.quoteStale) query.set("stale", "1");
    return "?" + query.toString();
  }
  function commentQuoteHtml(comment) {
    if (!comment.quote) return "";
    const sourceLabel = quoteSourceLabel(comment.quoteSource);
    const body = (sourceLabel ? '<span class="discussion-quote-source">' + esc(sourceLabel) + '</span>' : '') +
      '<span class="discussion-quote-text">' + esc(comment.quote) + '</span>' +
      (comment.quoteStale ? ' <span class="badge no-dot discussion-quote-stale">đoạn đã đổi</span>' : '');
    const brief = currentBrief();
    if (comment.quoteSource && brief) {
      return '<a class="discussion-quote discussion-quote-link" href="' + esc(quoteDeepHref(brief, comment)) + '" target="_blank" rel="noopener noreferrer" title="Mở đoạn quote trong tab mới">' + body + '</a>';
    }
    return '<div class="discussion-quote">' + body + '</div>';
  }
  function pickTargetSelectable(targetKey) {
    const brief = currentBrief();
    if (!brief) return false;
    const canEdit = brief.status !== "dropped" && brief.status !== "done";
    return canEdit || sessionsForTarget(targetKey).length > 0;
  }
  function pickableClass(targetKey) {
    return state.pickMode && pickTargetSelectable(targetKey) ? " is-pickable" : "";
  }
  function pickTargetAttrs(targetKey, label) {
    if (!state.pickMode || !pickTargetSelectable(targetKey)) return "";
    return ' tabindex="0" title="' + esc("Bàn luận về " + label) + '"';
  }
  function pickSessionBadgeHtml(targetKey) {
    if (!state.pickMode) return "";
    const openCount = sessionsForTarget(targetKey).filter(function (session) { return session.status === "open"; }).length;
    if (!openCount) return "";
    return '<span class="pick-session-badge">' + openCount + ' phiên mở</span>';
  }
  function topbarDiscussionBtnHtml() {
    if ((state.screen !== "brief" && state.screen !== "run") || !state.detail) return "";
    const brief = currentBrief();
    if (!brief) return "";
    const sessions = commentSessionsOf();
    const canEdit = brief.status !== "dropped" && brief.status !== "done";
    if (!canEdit && !sessions.length) return "";
    const openCount = sessions.filter(function (session) { return session.status === "open"; }).length;
    const label = state.pickMode ? "Thoát chọn component bàn luận" : (openCount ? "Bàn luận, " + openCount + " phiên đang mở" : "Bàn luận");
    const badge = openCount ? '<span class="discussion-chat-badge">' + openCount + '</span>' : "";
    return '<button class="nav-btn discussion-top-btn' + (state.pickMode ? " is-active" : "") + '" type="button" data-act="discussion-pick-toggle" title="' + esc(label) + '" aria-label="' + esc(label) + '" aria-pressed="' + (!!state.pickMode) + '">' + icon("chat") + badge + '</button>';
  }
  function pickBarHtml() {
    if (!state.pickMode) return "";
    const brief = currentBrief();
    if (!brief) return "";
    const canEdit = brief.status !== "dropped" && brief.status !== "done";
    const quote = state.quotePick && state.quotePick.text ? ' <span class="pick-bar-quote">Quote: "' + esc(state.quotePick.text.slice(0, 60)) + '"</span>' : "";
    return '<div class="pick-bar" role="status">' + icon("chat") +
      '<span class="pick-bar-text">' + (canEdit ? "Chọn component để bàn luận. Esc để thoát." : "Chọn component có phiên để xem. Esc để thoát.") + '</span>' + quote +
    '</div>';
  }
  function openPickTarget(targetKey) {
    const brief = currentBrief();
    if (!brief) { state.pickMode = false; render(); return; }
    const canStart = brief.status !== "dropped" && brief.status !== "done";
    state.pickMode = false;
    if (canStart) {
      state.discussion = { mode: "create", targetKey: targetKey, sessionId: null, replyTo: null, menuOpen: false };
    } else {
      const sessions = sortedSessions(sessionsForTarget(targetKey));
      if (!sessions.length) { render(); return; }
      state.discussion = { mode: "session", targetKey: sessionTargetKey(sessions[0]), sessionId: sessions[0].id, replyTo: null, menuOpen: false };
    }
    state.reader = null;
    state.transition = null;
    state.form = null;
    render();
  }
  function mentionSessionsSelectHtml(currentSessionId) {
    const others = commentSessionsOf().filter(function (session) { return session.id !== currentSessionId; });
    if (!others.length) return "";
    return '<label class="field"><span class="field-label">Tham chiếu phiên khác (tùy chọn)</span><select class="input" name="mentionSessions"><option value="">Chọn phiên...</option>' +
      others.map(function (session) {
        return '<option value="' + esc(session.id) + '">' + esc(session.title) + ' / ' + esc(sessionTargetLabel(session)) + ' (' + esc(session.status) + ')</option>';
      }).join("") +
    '</select></label>';
  }
  function discussionSessionItemHtml(session, activeId) {
    const active = session.id === activeId ? " is-active" : "";
    const closed = session.status === "closed" ? " is-closed" : "";
    return '<button class="discussion-session' + active + closed + '" type="button" data-act="discussion-open-session" data-id="' + esc(session.id) + '">' +
      '<span class="discussion-session-top"><span class="discussion-dot' + (session.status === "closed" ? " closed" : "") + '"></span><span class="discussion-session-title">' + esc(session.title) + '</span></span>' +
      '<span class="discussion-session-meta"><span>' + esc(sessionTargetLabel(session)) + '</span><span>' + (session.comments || []).length + ' bình luận</span><span class="discussion-session-time">' + esc(fmtShort(session.updatedAt)) + '</span></span>' +
    '</button>';
  }
  function discussionSideHtml(d, canEdit) {
    const sessions = commentSessionsOf();
    const open = sortedSessions(sessions.filter(function (session) { return session.status === "open"; }));
    const closed = sortedSessions(sessions.filter(function (session) { return session.status === "closed"; }));
    const activeId = d.mode === "session" ? d.sessionId : null;
    const newBtn = canEdit && d.targetKey
      ? '<button class="btn ghost sm" type="button" data-act="discussion-new" title="Tạo bàn luận" aria-label="Tạo bàn luận">' + icon("plus") + '</button>'
      : "";
    let html = '<div class="discussion-side-head"><span class="discussion-side-label">Phiên đang mở, ' + open.length + '</span>' + newBtn + '</div>';
    html += open.length
      ? open.map(function (session) { return discussionSessionItemHtml(session, activeId); }).join("")
      : '<p class="discussion-side-empty">Chưa có phiên đang mở.</p>';
    if (closed.length) {
      html += '<div class="discussion-side-head discussion-side-closed"><span class="discussion-side-label">Đã đóng, ' + closed.length + '</span></div>';
      html += closed.map(function (session) { return discussionSessionItemHtml(session, activeId); }).join("");
    }
    return '<aside class="discussion-side" aria-label="Danh sách phiên bàn luận">' + html + '</aside>';
  }
  function mentionChipsHtml(session, comment) {
    const mentions = comment.mentions || [];
    if (!mentions.length) return "";
    return '<div class="journal-refs"><span class="ref-label">Mention</span>' + mentions.map(function (mention) {
      if (mention.kind === "comment") {
        const target = (session.comments || []).find(function (item) { return item.id === mention.id; });
        const snippet = target ? target.body.slice(0, 48) : mention.id;
        return '<button class="ref-chip ref-link" type="button" data-act="discussion-goto-comment" data-id="' + esc(mention.id) + '" title="Tới comment">↩ ' + esc(snippet) + '</button>';
      }
      const targetSession = findCommentSession(mention.id);
      const label = targetSession ? targetSession.title + " · " + sessionTargetLabel(targetSession) : mention.id;
      return '<button class="ref-chip ref-link" type="button" data-act="discussion-open-session" data-id="' + esc(mention.id) + '" title="Mở phiên được nhắc">→ Phiên: ' + esc(label) + '</button>';
    }).join("") + '</div>';
  }
  function discussionEventHtml(event) {
    const text = event.type === "created" ? "đã tạo phiên" : event.type === "closed" ? "đã đóng phiên" : "đã mở lại phiên";
    return '<div class="discussion-event"><b>' + esc(event.origin) + '</b><span>' + esc(text) + '</span><span>' + esc(fmtShort(event.createdAt)) + '</span></div>';
  }
  function discussionCommentHtml(session, comment, canComment) {
    const initial = comment.origin === "agent" ? "A" : "H";
    const quote = commentQuoteHtml(comment);
    const reply = canComment
      ? '<button class="discussion-reply-btn" type="button" data-act="discussion-reply-to" data-id="' + esc(comment.id) + '" title="Trả lời comment" aria-label="Trả lời comment">' + icon("edit") + '<span>Trả lời</span></button>'
      : "";
    return '<article class="discussion-comment" data-comment-id="' + esc(comment.id) + '">' +
      '<span class="discussion-avatar ' + esc(comment.origin) + '">' + initial + '</span>' +
      '<div class="discussion-msg-main">' +
        '<div class="discussion-msg-head"><b>' + esc(comment.origin) + '</b><span>' + esc(fmtShort(comment.createdAt)) + '</span>' + reply + '</div>' +
        quote +
        '<div class="md-body discussion-msg-body">' + renderMarkdown(comment.body) + '</div>' +
        mentionChipsHtml(session, comment) +
      '</div>' +
    '</article>';
  }
  function discussionTimelineHtml(session, canComment) {
    const items = [];
    (session.events || []).forEach(function (event, index) {
      items.push({ at: event.createdAt || "", order: 0, index: index, html: discussionEventHtml(event) });
    });
    (session.comments || []).forEach(function (comment, index) {
      items.push({ at: comment.createdAt || "", order: 1, index: index, html: discussionCommentHtml(session, comment, canComment) });
    });
    items.sort(function (a, b) {
      if (a.at < b.at) return -1;
      if (a.at > b.at) return 1;
      return a.order - b.order || a.index - b.index;
    });
    return items.map(function (item) { return item.html; }).join("");
  }
  function discussionComposerHtml(session) {
    const replyTo = state.discussion ? state.discussion.replyTo : null;
    const replyTarget = replyTo ? (session.comments || []).find(function (comment) { return comment.id === replyTo; }) : null;
    const replyChip = replyTo
      ? '<div class="discussion-reply-chip"><span class="ref-chip">Trả lời: ' + esc(replyTarget ? replyTarget.body.slice(0, 60) : replyTo) + '</span><button class="icon-btn" type="button" data-act="discussion-reply-clear" title="Bỏ trả lời" aria-label="Bỏ trả lời">' + icon("close") + '</button></div>'
      : "";
    const mention = mentionSessionsSelectHtml(session.id);
    const extras = mention
      ? '<details class="discussion-extras"><summary class="discussion-extras-toggle" title="Mention phiên">' + icon("plus") + '<span>Mention phiên</span></summary>' +
          '<div class="discussion-extras-body">' + mention + '</div>' +
        '</details>'
      : "";
    return '<form class="discussion-composer-form" data-form="discussion-comment" data-id="' + esc(session.id) + '" novalidate>' +
      replyChip +
      '<div class="discussion-quote-slot" data-quote-slot data-quote-target-key="' + esc(sessionTargetKey(session)) + '">' + quotePickHtml(sessionTargetKey(session)) + '</div>' +
      '<textarea class="input discussion-composer-input" name="body" rows="2" placeholder="Viết bình luận..."></textarea>' +
      '<div class="form-actions">' +
        extras +
        '<span class="discussion-spacer"></span>' +
        '<button class="btn primary sm" type="button" data-act="form-submit" title="Gửi bình luận" aria-label="Gửi bình luận">' + icon("check") + '<span class="btn-text">Gửi</span></button>' +
      '</div>' +
      '<p class="form-error" data-form-error role="alert"></p>' +
    '</form>';
  }
  function discussionCreateFormHtml(targetKey) {
    return '<form class="discussion-form" data-form="discussion-create" data-target="' + esc(targetKey) + '" novalidate>' +
      '<label class="field"><span class="field-label">Tiêu đề</span><input class="input" name="title" autocomplete="off" placeholder="Vấn đề cần bàn luận"></label>' +
      '<label class="field"><span class="field-label">Nội dung</span><textarea class="input" name="body" rows="4" placeholder="Mô tả vấn đề hoặc câu hỏi cho agent..."></textarea></label>' +
      mentionSessionsSelectHtml(null) +
      '<p class="form-error" data-form-error role="alert"></p>' +
      '<div class="form-actions"><button class="btn primary sm" type="button" data-act="form-submit" title="Tạo bàn luận" aria-label="Tạo bàn luận">' + icon("check") + '<span class="btn-text">Tạo bàn luận</span></button><button class="btn ghost sm" type="button" data-act="discussion-close" title="Hủy" aria-label="Hủy">' + icon("close") + '<span class="btn-text">Hủy</span></button></div>' +
    '</form>';
  }
  function sessionInboxCardHtml(session) {
    return '<article class="verify-card" data-session-id="' + esc(session.id) + '">' +
      '<div class="verify-head"><div class="verify-code-wrap"><span class="code-badge">' + esc(sessionTargetLabel(session)) + '</span><span class="verify-meta"><span class="dot-sep"></span><span>' + esc(fmtShort(session.updatedAt)) + '</span><span class="dot-sep"></span><span>' + (session.comments || []).length + ' bình luận</span></span></div>' +
        '<div class="verify-badges"><span class="badge">' + esc(session.status) + '</span></div></div>' +
      '<p class="verify-text">' + esc(session.title) + '</p>' +
      '<p class="section-sub">' + (session.comments || []).length + ' bình luận · cập nhật ' + esc(fmtShort(session.updatedAt)) + '</p>' +
      '<div class="verify-actions"><button class="btn ghost sm" type="button" data-act="discussion-open-session" data-id="' + esc(session.id) + '" title="Mở phiên" aria-label="Mở phiên">' + icon("arrowRight") + '<span class="btn-text">Mở phiên</span></button></div>' +
    '</article>';
  }
  function commentsSectionHtml(brief) {
    const sessions = commentSessionsOf();
    const filter = state.discussionFilter || "all";
    const counts = {
      all: sessions.length,
      open: sessions.filter(function (session) { return session.status === "open"; }).length,
      closed: sessions.filter(function (session) { return session.status === "closed"; }).length
    };
    const filtered = sessions.filter(function (session) {
      if (filter === "open") return session.status === "open";
      if (filter === "closed") return session.status === "closed";
      return true;
    });
    const options = [
      { key: "all", label: "Tất cả" },
      { key: "open", label: "Đang mở" },
      { key: "closed", label: "Đã đóng" }
    ];
    const head = '<div class="section-head"><div><h2 class="section-title">Nhận xét <span class="title-count">' + sessions.length + '</span></h2><p class="section-sub">' + counts.open + ' phiên đang mở. Bấm nút bàn luận cạnh field hoặc mục verify để mở phiên mới; tab này để theo dõi và mở nhanh.</p></div></div>';
    const filters = sessions.length
      ? '<div class="journal-filter" role="group" aria-label="Lọc phiên bàn luận">' + options.map(function (option) {
          return '<button class="filter-btn ' + (filter === option.key ? "is-active" : "") + '" type="button" data-act="discussion-filter" data-filter="' + option.key + '" aria-pressed="' + (filter === option.key) + '">' + option.label + ' <span class="filter-count">' + counts[option.key] + '</span></button>';
        }).join("") + '</div>'
      : "";
    const list = filtered.length
      ? '<div class="verify-list">' + filtered.map(sessionInboxCardHtml).join("") + '</div>'
      : (sessions.length
          ? emptyBlock("Không có phiên khớp bộ lọc.", "")
          : emptyBlock("Chưa có phiên bàn luận nào.", "Bấm nút bàn luận cạnh field hoặc mục verify để mở phiên đầu tiên."));
    return head + filters + list;
  }
  function sessionTargetContextHtml(brief, session) {
    return targetContextHtml(brief, sessionTargetKey(session));
  }
  function discussionModalHtml() {
    const d = state.discussion;
    if (!d) return "";
    const brief = currentBrief();
    if (!brief) return "";
    const canEdit = brief.status !== "dropped" && brief.status !== "done";
    const creating = d.mode === "create" && canEdit && !!d.targetKey;
    const session = d.mode === "session" ? findCommentSession(d.sessionId) : null;
    const closeBtn = '<button class="btn ghost sm" type="button" data-act="discussion-close" title="Đóng" aria-label="Đóng">' + icon("close") + '</button>';
    let heading = "Bàn luận";
    let main = "";
    if (creating) {
      heading = "Tạo bàn luận";
      main = '<div class="discussion-head"><div class="discussion-head-main"><div class="discussion-title-row"><h3 class="discussion-title">Tạo bàn luận</h3></div></div>' +
        '<div class="discussion-head-actions">' + closeBtn + '</div></div>' +
        '<div class="discussion-body">' + targetContextHtml(brief, d.targetKey) +
          '<div class="discussion-quote-slot" data-quote-slot data-quote-target-key="' + esc(d.targetKey) + '">' + quotePickHtml(d.targetKey) + '</div>' +
          '<p class="discussion-hint">Bôi đen đoạn text trong component để thêm quote.</p>' +
          discussionCreateFormHtml(d.targetKey) + '</div>';
    } else if (session) {
      heading = "Bàn luận";
      const canComment = canEdit && session.status === "open";
      const statusClass = session.status === "open" ? "discussion-status-open" : "discussion-status-closed";
      const menuItem = canEdit
        ? (session.status === "open"
            ? '<button class="discussion-menu-item" type="button" role="menuitem" data-act="discussion-close-session" data-id="' + esc(session.id) + '">' + icon("lock") + 'Đóng phiên</button>'
            : '<button class="discussion-menu-item" type="button" role="menuitem" data-act="discussion-reopen-session" data-id="' + esc(session.id) + '">' + icon("unlock") + 'Mở lại phiên</button>')
        : "";
      const menu = menuItem
        ? '<div class="discussion-menu-wrap"><button class="btn ghost sm" type="button" data-act="discussion-menu" title="Thao tác phiên" aria-label="Thao tác phiên" aria-expanded="' + (!!d.menuOpen) + '">' + icon("more") + '</button>' +
          (d.menuOpen ? '<div class="discussion-menu" role="menu">' + menuItem + '</div>' : "") + '</div>'
        : "";
      main = '<div class="discussion-head"><div class="discussion-head-main">' +
          '<div class="discussion-title-row"><h3 class="discussion-title">' + esc(session.title) + '</h3><span class="badge ' + statusClass + '">' + esc(session.status) + '</span></div>' +
          '<p class="discussion-head-meta">' + esc(sessionTargetLabel(session)) + ' / ' + (session.comments || []).length + ' bình luận / cập nhật ' + esc(fmtShort(session.updatedAt)) + '</p>' +
        '</div><div class="discussion-head-actions">' + menu + closeBtn + '</div></div>' +
        '<div class="discussion-body">' + sessionTargetContextHtml(brief, session) +
          '<div class="discussion-timeline">' + discussionTimelineHtml(session, canComment) + '</div>' +
        '</div>' +
        (canComment
          ? '<div class="discussion-composer">' + discussionComposerHtml(session) + '</div>'
          : '<div class="discussion-foot-hint"><p class="section-hint">' + (canEdit ? "Phiên đã đóng; mở lại để bình luận." : "Brief đã đóng, chỉ đọc.") + '</p></div>');
    } else {
      main = '<div class="discussion-head"><div class="discussion-head-main"><div class="discussion-title-row"><h3 class="discussion-title">Bàn luận</h3></div></div>' +
        '<div class="discussion-head-actions">' + closeBtn + '</div></div>' +
        '<div class="discussion-body"><p class="section-hint">Chọn một phiên trong danh sách hoặc tạo phiên mới.</p></div>';
    }
    return '<div class="reader-scrim" data-act="discussion-close" aria-hidden="true"></div>' +
      '<section class="reader-modal discussion-modal" role="dialog" aria-modal="true" aria-label="' + esc(heading) + '">' +
        discussionSideHtml(d, canEdit) +
        '<div class="discussion-main">' + main + '</div>' +
      '</section>';
  }
  // ---------- Khung: màn brief và run ----------
  function khungBriefHtml(brief, items, runs, journal, opts) {
    const valid = ["verify", "runs", "journal", "comments", "info"];
    const tab = valid.indexOf(state.subtab) >= 0 ? state.subtab : "verify";
    let content;
    if (tab === "runs") content = runsSectionHtml(brief, runs, { hideHead: true });
    else if (tab === "journal") content = journalSectionHtml(journal, "brief", { hideHead: true });
    else if (tab === "comments") content = commentsSectionHtml(brief);
    else if (tab === "info") content = infoSectionHtml(brief, { hideHead: true });
    else content = verifySectionHtml(brief, items, Object.assign({}, opts, { hideHead: true }));
    const tabs = [
      { key: "verify", label: "Tiêu chí", count: items.length },
      { key: "runs", label: "Lượt chạy", count: runs.length },
      { key: "journal", label: "Quyết định", count: journal.length },
      { key: "comments", label: "Nhận xét", count: openSessionCount() },
      { key: "info", label: "Thông tin brief", count: null }
    ];
    const mainHtml = droppedBanner(brief) + khungBriefHeaderHtml(brief) +
      '<div class="pane-work"><div class="pane-nav-wrap">' + tocHtml(tabs) + '</div>' +
      '<div class="pane-content" id="pane-content" role="tabpanel">' + errorBannerHtml() + pickBarHtml() + content + '</div></div>';
    const done = items.filter(function (v) { return v.state === "đạt"; }).length;
    let sideHtml = '<section class="side-block"><div class="side-label">Tóm tắt</div><dl class="side-facts">' +
      sideFactHtml("Trạng thái", statusBadge(brief.status)) +
      sideFactHtml("Project", esc(projectName(brief.projectId))) +
      sideFactHtml("Tiêu chí", '<span class="mono">' + done + ' / ' + items.length + '</span> đạt') +
      sideFactHtml("Cập nhật", esc(fmtShort(brief.updatedAt))) +
      '</dl></section>';
    sideHtml += '<section class="side-block"><div class="side-label">Lượt chạy</div>' +
      (runs.length
        ? '<div class="side-runs">' + runs.map(function (r) {
            return '<button class="side-run" type="button" data-act="open-run" data-id="' + esc(r.id) + '" data-brief="' + esc(brief.id) + '" title="Mở run" aria-label="Mở run"><span class="side-run-top">Attempt #' + r.attempt + ' ' + outcomeBadge(r.wrappedAt ? r.outcome : null) + '</span><span class="side-run-meta">' + esc(fmtShort(r.startedAt)) + (r.branch ? ' / <span class="mono">' + esc(r.branch) + '</span>' : '') + '</span></button>';
          }).join("") + '</div>'
        : '<p class="side-empty">Chưa có run</p>') +
      '</section>';
    return khungFrameHtml("brief", mainHtml, sideHtml, brief);
  }

  function khungRunHtml(brief, runData) {
    const run = runData.run;
    const items = (runData.verify || []).slice().sort(compareCode);
    const runJournal = runData.journal || [];
    const sessions = runData.sessions || [];
    const runOpen = !run.wrappedAt;
    const canEdit = runOpen && brief.status !== "dropped" && brief.status !== "done";
    const opts = { canEdit: canEdit, canEditResult: canEdit };
    const valid = ["verify", "journal", "meta"];
    const tab = valid.indexOf(state.subtab) >= 0 ? state.subtab : "verify";
    let content;
    if (tab === "journal") content = journalSectionHtml(runJournal, "run", { hideHead: true });
    else if (tab === "meta") content = runInfoBlockHtml(run, sessions);
    else content = verifySectionHtml(brief, items, Object.assign({}, opts, { hideHead: true }));
    const tabs = [
      { key: "verify", label: "Tiêu chí", count: items.length },
      { key: "journal", label: "Quyết định", count: runJournal.length },
      { key: "meta", label: "Info", count: null }
    ];
    const mainHtml = droppedBanner(brief) + khungRunHeaderHtml(brief, run) +
      '<div class="pane-work"><div class="pane-nav-wrap">' + tocHtml(tabs) + '</div>' +
      '<div class="pane-content" id="pane-content" role="tabpanel">' + errorBannerHtml() + pickBarHtml() + content + '</div></div>';
    const sideHtml = wrapCardCompactHtml(run) +
      '<section class="side-block"><div class="side-label">Run</div><dl class="side-facts">' +
      sideFactHtml("Attempt", '<span class="mono">#' + run.attempt + '</span>') +
      sideFactHtml("Branch", '<span class="mono">' + esc(run.branch || "không có") + '</span>') +
      sideFactHtml("Bắt đầu", esc(fmtShort(run.startedAt))) +
      sideFactHtml("Đóng lúc", run.wrappedAt ? esc(fmtShort(run.wrappedAt)) : "chưa đóng") +
      '</dl></section>';
    return khungFrameHtml("run", mainHtml, sideHtml, brief);
  }

  function screenHtml() {
    if (state.screen === "token") return screenHtmlToken();
    if (state.screen === "queue") return khungQueueHtml();
    if (state.screen === "brief") {
      const brief = currentBrief();
      if (!brief) return khungQueueHtml();
      const items = verifyOf();
      const runs = runsOf();
      const journal = journalOf();
      const activeRun = activeRunOf();
      const canEdit = brief.status !== "dropped" && brief.status !== "done";
      const opts = { canEdit: canEdit, canEditResult: canEdit && !!activeRun };
      return khungBriefHtml(brief, items, runs, journal, opts);
    }
    if (state.screen === "run") {
      const brief = currentBrief();
      if (!brief || !state.runData) return khungQueueHtml();
      return khungRunHtml(brief, state.runData);
    }
    return khungQueueHtml();
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }
  function readWidth(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      const num = raw == null ? NaN : parseInt(raw, 10);
      return Number.isFinite(num) ? num : fallback;
    } catch (err) {
      return fallback;
    }
  }
  function saveWidths() {
    try {
      localStorage.setItem(RAIL_KEY, String(Math.round(state.railWidth)));
      localStorage.setItem(SIDE_KEY, String(Math.round(state.sideWidth)));
    } catch (err) {}
  }
  function applyWidths() {
    const frame = document.querySelector(".app-frame-khung");
    if (!frame) return;
    const vw = window.innerWidth || 1440;
    const maxSum = Math.max(RAIL_MIN + SIDE_MIN, vw - MAIN_MIN);
    let rail = clamp(clamp(state.railWidth, RAIL_MIN, RAIL_MAX), RAIL_MIN, Math.max(RAIL_MIN, maxSum - SIDE_MIN));
    let side = clamp(clamp(state.sideWidth, SIDE_MIN, SIDE_MAX), SIDE_MIN, Math.max(SIDE_MIN, maxSum - rail));
    if (rail + side > maxSum) rail = Math.max(RAIL_MIN, maxSum - side);
    const isQueue = frame.classList.contains("khung-queue");
    frame.style.gridTemplateColumns = isQueue
      ? "minmax(0, 1fr) " + side + "px"
      : rail + "px minmax(0, 1fr) " + side + "px";
  }
  function dragWidth(kind, startRail, startSide, dx) {
    const vw = window.innerWidth || 1440;
    const maxSum = Math.max(RAIL_MIN + SIDE_MIN, vw - MAIN_MIN);
    if (kind === "rail") {
      const max = Math.min(RAIL_MAX, maxSum - state.sideWidth);
      state.railWidth = clamp(startRail + dx, RAIL_MIN, Math.max(RAIL_MIN, max));
    } else {
      const max = Math.min(SIDE_MAX, maxSum - state.railWidth);
      state.sideWidth = clamp(startSide - dx, SIDE_MIN, Math.max(SIDE_MIN, max));
    }
    applyWidths();
  }

  const MORPH_KEY_ATTRS = ["id", "data-form", "data-act", "data-id", "data-target", "data-tab", "data-verify-id", "data-session-id", "data-comment-id"];
  function morphKey(node) {
    if (!node || node.nodeType !== 1) return "";
    let key = "";
    for (let i = 0; i < MORPH_KEY_ATTRS.length; i++) {
      const name = MORPH_KEY_ATTRS[i];
      const value = node.getAttribute(name);
      if (value !== null) key += "|" + name + "=" + value;
    }
    return key;
  }
  function mustReplaceNode(current, next) {
    if (current.nodeType !== next.nodeType) return true;
    if (current.nodeType === 3 || current.nodeType === 8) return false;
    if (current.nodeType !== 1) return true;
    if (current.tagName !== next.tagName) return true;
    if (current.tagName === "INPUT" || current.tagName === "TEXTAREA" || current.tagName === "SELECT") return true;
    return morphKey(current) !== morphKey(next);
  }
  function morphNode(current, next) {
    if (current.nodeType === 3 || current.nodeType === 8) {
      if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
      return;
    }
    const attrs = current.attributes;
    for (let i = attrs.length - 1; i >= 0; i--) {
      const name = attrs[i].name;
      if (!next.hasAttribute(name)) current.removeAttribute(name);
    }
    const nextAttrs = next.attributes;
    for (let i = 0; i < nextAttrs.length; i++) {
      const attr = nextAttrs[i];
      if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
    }
    morphChildren(current, next);
  }
  function morphChildren(parent, nextParent) {
    const oldNodes = Array.from(parent.childNodes);
    const nextNodes = Array.from(nextParent.childNodes);
    const used = new Set();
    for (let i = 0; i < nextNodes.length; i++) {
      const next = nextNodes[i];
      let match = null;
      const atPos = oldNodes[i];
      if (atPos && !used.has(atPos) && !mustReplaceNode(atPos, next)) match = atPos;
      if (!match) {
        const key = morphKey(next);
        if (key) {
          for (let j = 0; j < oldNodes.length; j++) {
            const candidate = oldNodes[j];
            if (used.has(candidate)) continue;
            if (morphKey(candidate) === key && !mustReplaceNode(candidate, next)) { match = candidate; break; }
          }
        }
      }
      let node;
      if (match) {
        used.add(match);
        morphNode(match, next);
        node = match;
      } else {
        node = document.importNode(next, true);
      }
      const ref = parent.childNodes[i] || null;
      if (node !== ref) parent.insertBefore(node, ref);
    }
    for (let i = 0; i < oldNodes.length; i++) {
      const old = oldNodes[i];
      if (!used.has(old) && old.parentNode === parent) parent.removeChild(old);
    }
  }
  function morphHtml(container, html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    morphChildren(container, template.content);
  }

  function render(opts) {
    opts = opts || {};
    const prevPane = document.querySelector(".pane-content");
    const prevPaneScroll = prevPane ? prevPane.scrollTop : 0;
    const prevKiwBody = document.querySelector(".khung-info-widget .kiw-body");
    const prevKiwScroll = prevKiwBody ? prevKiwBody.scrollTop : 0;
    if (document.body.dataset.fontSize !== state.fontSize) document.body.dataset.fontSize = state.fontSize;
    if (app) morphHtml(app, screenHtml() + readerModalHtml() + transitionModalHtml() + discussionModalHtml() + deepWarnHtml());
    applyWidths();
    const newPane = document.querySelector(".pane-content");
    if (newPane) newPane.scrollTop = state.paneReset ? 0 : prevPaneScroll;
    state.paneReset = false;
    const newKiwBody = document.querySelector(".khung-info-widget .kiw-body");
    if (newKiwBody) newKiwBody.scrollTop = state.pendingWidgetTop ? 0 : prevKiwScroll;
    state.pendingWidgetTop = false;
    if (toastRoot) {
      toastRoot.innerHTML = state.toast ? '<div class="toast" role="status">' + icon("check") + '<span>' + esc(state.toast) + '</span></div>' : "";
    }
    if (state.toast) {
      if (state.toastTimer) clearTimeout(state.toastTimer);
      state.toastTimer = setTimeout(function () {
        state.toast = null;
        if (toastRoot) toastRoot.innerHTML = "";
      }, 4200);
    }
    if (opts.resetScroll) window.scrollTo(0, 0);
  }

  function selectSection(tab) {
    if (state.screen !== "brief" && state.screen !== "run") return;
    const valid = state.screen === "run" ? ["verify", "journal", "meta"] : ["verify", "runs", "journal", "comments", "info"];
    if (valid.indexOf(tab) < 0) return;
    state.subtab = tab;
    state.form = null;
    state.paneReset = true;
    render();
  }

  function setFormError(form, message) {
    const el = form.querySelector("[data-form-error]");
    if (el) el.textContent = message;
  }

  // ---------- Thao tác dữ liệu ----------
  async function performApprove(briefId) {
    state.error = null;
    try {
      await api("/api/briefs/" + encodeURIComponent(briefId) + "/approve", { method: "POST", body: {} });
    } catch (error) {
      handleError(error, "Lỗi duyệt brief");
      return;
    }
    state.toast = "Đã duyệt brief.";
    await reload();
  }
  async function performSessionStatus(sessionId, action) {
    state.error = null;
    try {
      await api("/api/comment-sessions/" + encodeURIComponent(sessionId) + "/" + action, { method: "POST", body: {} });
    } catch (error) {
      handleError(error, action === "close" ? "Lỗi đóng phiên" : "Lỗi mở lại phiên");
      return;
    }
    state.toast = action === "close" ? "Đã đóng phiên bàn luận." : "Đã mở lại phiên bàn luận.";
    await reload();
  }
  async function performDrop(briefId) {
    state.error = null;
    try {
      await api("/api/briefs/" + encodeURIComponent(briefId) + "/drop", { method: "POST", body: {} });
    } catch (error) {
      handleError(error, "Lỗi bỏ brief");
      return;
    }
    state.toast = "Đã bỏ brief.";
    await reload();
  }
  async function performMarkDone(briefId) {
    state.error = null;
    try {
      await api("/api/briefs/" + encodeURIComponent(briefId) + "/done", { method: "POST", body: {} });
    } catch (error) {
      handleError(error, "Lỗi đánh dấu done");
      return;
    }
    state.toast = "Đã đánh dấu brief done.";
    await reload();
  }
  async function performWrap(runId) {
    state.error = null;
    try {
      await api("/api/runs/" + encodeURIComponent(runId) + "/wrap", { method: "POST", body: { declareEmpty: !!state.declareEmpty } });
    } catch (error) {
      if (error && error.status === 401) { handleError(error); return; }
      state.wrapIssues = error.issues && error.issues.length ? error.issues : null;
      state.declareEmpty = false;
      state.error = { title: "Chưa đóng được run", message: errorMessage(error) };
      render();
      return;
    }
    state.wrapIssues = null;
    state.declareEmpty = false;
    state.toast = "Đã đóng run. Tiêu chí và journal của run giờ chỉ đọc.";
    await reload();
  }

  async function handleFormSubmit(form) {
    const kind = form.dataset.form;
    const fd = new FormData(form);
    const val = function (name) {
      const v = fd.get(name);
      return String(v == null ? "" : v).trim();
    };
    const briefId = currentBrief() ? currentBrief().id : "";

    if (kind === "token") {
      const token = val("token");
      if (!token) { setFormError(form, TOKEN_ERROR); return; }
      state.token = token;
      state.tokenError = "";
      try { localStorage.setItem(STORAGE_KEY, token); } catch (err) {}
      try {
        await loadQueue();
      } catch (error) {
        if (error && error.status === 401) handleError(error);
        else handleError(error, "Lỗi tải hàng đợi");
      }
      return;
    }

    if (kind === "result") {
      const id = form.dataset.id || "";
      const item = findVerifyItem(id);
      if (!item) return;
      const to = val("to");
      const needsEvidence = to === "đạt" || to === "chưa-đạt";
      const needsReason = to === "chưa-đạt" || to === "chưa-kiểm";
      const evidence = needsEvidence ? val("evidence") : "";
      const reason = needsReason ? val("reason") : "";
      if (HUMAN_RESULT_STATES.indexOf(to) < 0) { setFormError(form, "Chọn trạng thái đích."); return; }
      if (needsEvidence && !evidence) { setFormError(form, "Trạng thái " + to + " cần bằng chứng khác rỗng (evidence_required)."); return; }
      if (needsReason && !reason) { setFormError(form, "Trạng thái " + to + " cần reason khác rỗng (reason_required)."); return; }
      try {
        await api("/api/verify/" + encodeURIComponent(id), { method: "POST", body: { to: to, evidence: evidence, reason: reason } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.form = null;
      state.wrapIssues = null;
      state.toast = "Đã lưu " + item.code + ": " + to + ".";
      await reload();
      return;
    }

    if (kind === "transition") {
      const id = form.dataset.id || "";
      const item = findVerifyItem(id);
      const pending = state.transition && state.transition.itemId === id ? state.transition : null;
      if (!item || !pending) return;
      const to = pending.to;
      const needsEvidence = to === "đạt" || to === "chưa-đạt";
      const needsReason = to === "chưa-đạt" || to === "chưa-kiểm";
      const evidence = needsEvidence ? val("evidence") : "";
      const reason = needsReason ? val("reason") : "";
      if (needsEvidence && !evidence) { setFormError(form, "Trạng thái " + to + " cần bằng chứng khác rỗng (evidence_required)."); return; }
      if (needsReason && !reason) { setFormError(form, "Trạng thái " + to + " cần reason khác rỗng (reason_required)."); return; }
      try {
        await api("/api/verify/" + encodeURIComponent(id), { method: "POST", body: { to: to, evidence: evidence, reason: reason } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.transition = null;
      state.wrapIssues = null;
      state.toast = "Đã chuyển " + item.code + " sang " + to + ".";
      await reload();
      return;
    }

    if (kind === "unlock") {
      const id = form.dataset.id || "";
      const item = findVerifyItem(id);
      if (!item) return;
      const reason = val("reason");
      if (!item.lockedAt) { setFormError(form, "Mục không ở trạng thái khóa."); return; }
      if (!reason) { setFormError(form, "Thiếu reason. Mở khóa cần reason khác rỗng (reason_required)."); return; }
      try {
        await api("/api/verify/" + encodeURIComponent(id) + "/unlock", { method: "POST", body: { reason: reason } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.form = null;
      state.wrapIssues = null;
      state.toast = "Đã mở khóa " + item.code + ".";
      await reload();
      return;
    }

    if (kind === "definition") {
      const id = form.dataset.id || "";
      const item = findVerifyItem(id);
      if (!item) return;
      const text = val("text");
      const group = val("group");
      const reason = val("reason");
      if (!text) { setFormError(form, "Nội dung tiêu chí không được rỗng."); return; }
      if (!reason) { setFormError(form, "Thiếu reason. Mọi thao tác của human cần reason khác rỗng (reason_required)."); return; }
      if (item.state === "chờ-human" && group === "agent") { setFormError(form, "Mục đang chờ-human không đổi sang nhóm agent được (invalid_group_state)."); return; }
      try {
        await api("/api/verify/" + encodeURIComponent(id) + "/edit", { method: "POST", body: { text: text, group: group, reason: reason } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.form = null;
      state.toast = "Đã sửa định nghĩa " + item.code + ".";
      await reload();
      return;
    }

    if (kind === "delete") {
      const id = form.dataset.id || "";
      const item = findVerifyItem(id);
      if (!item) return;
      const reason = val("reason");
      if (!reason) { setFormError(form, "Thiếu reason. Mọi thao tác của human cần reason khác rỗng (reason_required)."); return; }
      try {
        await api("/api/verify/" + encodeURIComponent(id), { method: "DELETE", body: { reason: reason } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.form = null;
      state.toast = "Đã xóa tiêu chí " + item.code + ".";
      await reload();
      return;
    }

    if (kind === "add-verify") {
      const code = val("code");
      const group = val("group") === "human" ? "human" : "agent";
      const text = val("text");
      const reason = val("reason");
      const items = verifyOf();
      if (!code) { setFormError(form, "Mã tiêu chí không được rỗng."); return; }
      if (items.some(function (x) { return x.code === code; })) { setFormError(form, "Mã " + code + " đã tồn tại trong brief (verify_code_duplicate)."); return; }
      if (!text) { setFormError(form, "Nội dung tiêu chí không được rỗng."); return; }
      if (!reason) { setFormError(form, "Thiếu reason. Mọi thao tác của human cần reason khác rỗng (reason_required)."); return; }
      try {
        await api("/api/briefs/" + encodeURIComponent(briefId) + "/verify", { method: "POST", body: { code: code, group: group, text: text, reason: reason } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.addOpen = false;
      state.toast = "Đã thêm tiêu chí " + code + " (nhóm " + group + ").";
      await reload();
      return;
    }

    if (kind === "discussion-create") {
      const target = form.dataset.target || "";
      const title = val("title");
      const quote = quoteForTarget(target);
      const body = val("body");
      const mentions = fd.getAll("mentionSessions").filter(function (x) { return String(x); }).map(function (x) { return { kind: "session", id: String(x) }; });
      if (!title) { setFormError(form, "Tiêu đề không được rỗng (comment_title_required)."); return; }
      if (!body) { setFormError(form, "Nội dung không được rỗng (comment_body_required)."); return; }
      const payload = target.indexOf("field:") === 0
        ? { field: target.slice(6), title: title, quote: quote, body: body, mentions: mentions }
        : { itemId: target.slice(5), title: title, quote: quote, body: body, mentions: mentions };
      try {
        const res = await api("/api/briefs/" + encodeURIComponent(briefId) + "/comment-sessions", { method: "POST", body: payload });
        state.discussion = { mode: "session", targetKey: target, sessionId: res.session.id, replyTo: null, menuOpen: false };
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.toast = "Đã tạo phiên bàn luận.";
      state.quotePick = null;
      await reload();
      return;
    }

    if (kind === "discussion-comment") {
      const sessionId = form.dataset.id || "";
      const session = findCommentSession(sessionId);
      const quote = session ? quoteForTarget(sessionTargetKey(session)) : "";
      const body = val("body");
      if (!body) { setFormError(form, "Nội dung không được rỗng (comment_body_required)."); return; }
      const mentions = fd.getAll("mentionSessions").filter(function (x) { return String(x); }).map(function (x) { return { kind: "session", id: String(x) }; });
      if (state.discussion && state.discussion.replyTo) mentions.push({ kind: "comment", id: state.discussion.replyTo });
      try {
        await api("/api/comment-sessions/" + encodeURIComponent(sessionId) + "/comments", { method: "POST", body: { body: body, quote: quote, mentions: mentions } });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      if (state.discussion) state.discussion.replyTo = null;
      state.quotePick = null;
      state.toast = "Đã gửi bình luận.";
      await reload();
      return;
    }

    if (kind === "brief-edit") {
      const id = form.dataset.id || briefId;
      const brief = currentBrief();
      if (!brief) return;
      if (brief.status === "dropped") { setFormError(form, "Brief dropped từ chối mọi sửa brief và verify."); return; }
      if (brief.status === "done") { setFormError(form, "Brief done là read-only, không sửa brief được."); return; }
      const patch = { slug: val("slug"), task: val("task"), why: val("why"), context: val("context"), out: val("out"), open: val("open") };
      const reason = val("reason");
      if (!patch.slug || !patch.task || !patch.why) { setFormError(form, "slug, task và why không được rỗng."); return; }
      if (!reason) { setFormError(form, "Thiếu reason. Mọi thao tác của human cần reason khác rỗng (reason_required)."); return; }
      try {
        await api("/api/briefs/" + encodeURIComponent(id) + "/edit", {
          method: "POST",
          body: {
            slug: patch.slug,
            task: patch.task,
            why: patch.why,
            context: patch.context,
            out: patch.out,
            open: patch.open,
            reason: reason
          }
        });
      } catch (error) {
        if (error && error.status === 401) { handleError(error); return; }
        setFormError(form, errorMessage(error));
        return;
      }
      state.briefEditOpen = false;
      state.toast = "Đã lưu brief.";
      await reload();
    }
  }

  // ---------- Sự kiện ----------
  document.addEventListener("click", function (e) {
    if (!state.pickMode) return;
    const targetEl = e.target && e.target.closest ? e.target : null;
    if (!targetEl) return;
    if (targetEl.closest('[data-act="discussion-pick-toggle"]')) return;
    if (targetEl.closest('[data-act="set-inner-tab"]')) return;
    const pickEl = targetEl.closest("[data-comment-target]");
    if (pickEl && pickEl.classList.contains("is-pickable")) {
      e.preventDefault();
      e.stopPropagation();
      openPickTarget(pickEl.getAttribute("data-comment-target") || "");
      return;
    }
    state.pickMode = false;
    render();
    e.preventDefault();
    e.stopPropagation();
  }, true);
  document.addEventListener("click", function (e) {
    if (state.fontMenuOpen) {
      const inMenu = e.target.closest && e.target.closest(".font-menu");
      const onTrigger = e.target.closest && e.target.closest('[data-act="toggle-font-menu"]');
      if (!inMenu && !onTrigger) {
        state.fontMenuOpen = false;
        render();
        return;
      }
    }
    if (state.discussion && state.discussion.menuOpen) {
      const inDiscussionMenu = e.target.closest && e.target.closest(".discussion-menu-wrap");
      if (!inDiscussionMenu) {
        state.discussion.menuOpen = false;
        const actEl = e.target.closest ? e.target.closest("[data-act]") : null;
        if (!actEl) {
          render();
          return;
        }
      }
    }
    const el = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!el) return;
    const act = el.dataset.act;
    if (el.tagName === "A") e.preventDefault();
    switch (act) {
      case "go-queue": loadQueue().catch(function (error) { handleError(error); }); break;
      case "go-token":
        state.screen = "token";
        state.fontMenuOpen = false;
        state.error = null;
        render();
        break;
      case "open-brief": openBrief(el.dataset.id).catch(function (error) { handleError(error); }); break;
      case "open-run": openRun(el.dataset.id).catch(function (error) { handleError(error); }); break;
      case "back-brief": openBrief(el.dataset.id || (currentBrief() ? currentBrief().id : "")).catch(function (error) { handleError(error); }); break;
      case "approve": {
        const id = el.dataset.id;
        const brief = state.briefs.find(function (b) { return b.id === id; });
        let openCount = brief && brief.openSessions ? brief.openSessions : 0;
        if (state.screen === "brief" && currentBrief() && currentBrief().id === id) openCount = openSessionCount();
        if (openCount > 0 && !window.confirm("Còn " + openCount + " phiên bàn luận đang mở. Duyệt brief luôn?")) break;
        performApprove(id).catch(function (error) { handleError(error); });
        break;
      }
      case "drop": performDrop(el.dataset.id).catch(function (error) { handleError(error); }); break;
      case "done": performMarkDone(el.dataset.id).catch(function (error) { handleError(error); }); break;
      case "add-open": state.addOpen = true; state.form = null; render(); break;
      case "add-cancel": state.addOpen = false; render(); break;
      case "brief-edit-open": state.briefEditOpen = true; state.form = null; render(); break;
      case "brief-edit-cancel": state.briefEditOpen = false; render(); break;
      case "form-cancel": state.form = null; render(); break;
      case "discussion-pick-toggle":
        state.pickMode = !state.pickMode;
        state.fontMenuOpen = false;
        render();
        break;
      case "discussion-new": {
        const brief = currentBrief();
        if (!state.discussion || !brief || brief.status === "dropped" || brief.status === "done") break;
        state.discussion.mode = "create";
        state.discussion.sessionId = null;
        state.discussion.replyTo = null;
        state.discussion.menuOpen = false;
        render();
        break;
      }
      case "discussion-open-session": {
        const found = findCommentSession(el.dataset.id || "");
        if (found) state.discussion = { mode: "session", targetKey: sessionTargetKey(found), sessionId: found.id, replyTo: null, menuOpen: false };
        state.reader = null;
        state.transition = null;
        state.form = null;
        render();
        break;
      }
      case "discussion-menu":
        if (state.discussion) state.discussion.menuOpen = !state.discussion.menuOpen;
        render();
        break;
      case "discussion-close": state.discussion = null; state.quotePick = null; render(); break;
      case "discussion-close-session":
        if (state.discussion) state.discussion.menuOpen = false;
        performSessionStatus(el.dataset.id || "", "close").catch(function (error) { handleError(error); });
        break;
      case "discussion-reopen-session":
        if (state.discussion) state.discussion.menuOpen = false;
        performSessionStatus(el.dataset.id || "", "reopen").catch(function (error) { handleError(error); });
        break;
      case "discussion-reply-to":
        if (state.discussion) state.discussion.replyTo = el.dataset.id || null;
        render();
        break;
      case "discussion-reply-clear":
        if (state.discussion) state.discussion.replyTo = null;
        render();
        break;
      case "discussion-quote-clear":
        state.quotePick = null;
        syncQuoteSlots();
        break;
      case "deep-warn-close":
        state.deepWarn = null;
        render();
        break;
      case "discussion-goto-comment": {
        const target = document.querySelector('[data-comment-id="' + (el.dataset.id || "") + '"]');
        if (target) {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
          if (target.animate) {
            target.animate(
              [{ opacity: 0.35 }, { opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }],
              { duration: 900, easing: "ease-in-out" }
            );
          }
        }
        break;
      }
      case "discussion-filter": state.discussionFilter = el.dataset.filter || "all"; render(); break;
      case "transition-open":
        state.transition = { itemId: el.dataset.id, to: el.dataset.to || "" };
        state.form = null;
        state.reader = null;
        render();
        break;
      case "transition-close":
        state.transition = null;
        render();
        break;
      case "result-edit-open":
        state.form = { kind: "result", itemId: el.dataset.id };
        state.addOpen = false;
        render();
        break;
      case "definition-open": state.form = { kind: "definition", itemId: el.dataset.id }; render(); break;
      case "delete-open": state.form = { kind: "delete", itemId: el.dataset.id }; render(); break;
      case "unlock-open": state.form = { kind: "unlock", itemId: el.dataset.id }; render(); break;
      case "tab": selectSection(el.dataset.tab); break;
      case "journal-filter":
        state.journalFilter[el.dataset.scope] = el.dataset.filter;
        render();
        break;
      case "wrap": performWrap(el.dataset.id).catch(function (error) { handleError(error); }); break;
      case "form-submit": {
        const form = el.closest("form[data-form]");
        if (form) handleFormSubmit(form).catch(function (error) { setFormError(form, errorMessage(error)); });
        break;
      }
      case "toggle-info":
        state.infoWidgetOpen = !state.infoWidgetOpen;
        state.fontMenuOpen = false;
        state.pendingWidgetTop = true;
        render();
        break;
      case "close-info":
        state.infoWidgetOpen = false;
        state.pendingWidgetTop = true;
        render();
        break;
      case "set-inner-tab":
        state.innerTab = ["context", "out", "open"].indexOf(el.dataset.tab) >= 0 ? el.dataset.tab : "context";
        state.pendingWidgetTop = true;
        render();
        break;
      case "toggle-font-menu":
        state.fontMenuOpen = !state.fontMenuOpen;
        render();
        break;
      case "read-more":
        state.reader = {
          label: el.dataset.readerLabel || "Nội dung",
          raw: el.dataset.readerRaw || ""
        };
        state.fontMenuOpen = false;
        render();
        break;
      case "ref-open":
        openRef(el.dataset.id || "", el.dataset.ref || "").catch(function (error) { handleError(error); });
        break;
      case "reader-close":
        state.reader = null;
        render();
        break;
      case "set-font": {
        const size = el.dataset.size;
        state.fontSize = FONT_SIZES.indexOf(size) >= 0 ? size : "md";
        state.fontMenuOpen = false;
        try { localStorage.setItem(FONT_KEY, state.fontSize); } catch (err) {}
        render();
        break;
      }
      default: break;
    }
  });

  document.addEventListener("change", function (e) {
    if (e.target && e.target.matches && e.target.matches('[data-change="declare-empty"]')) {
      state.declareEmpty = !!e.target.checked;
    }
    if (e.target && e.target.matches && e.target.matches("form[data-form='result'] [data-result-to]")) {
      const form = e.target.closest("form[data-form]");
      if (form) syncResultFields(form);
    }
  });

  let resizeDrag = null;
  document.addEventListener("pointerdown", function (e) {
    const handle = e.target && e.target.closest ? e.target.closest("[data-resize]") : null;
    if (!handle) return;
    e.preventDefault();
    resizeDrag = {
      kind: handle.getAttribute("data-resize"),
      x: e.clientX,
      rail: state.railWidth,
      side: state.sideWidth,
      handle: handle
    };
    handle.classList.add("is-dragging");
    try { handle.setPointerCapture(e.pointerId); } catch (err) {}
  });
  document.addEventListener("pointermove", function (e) {
    if (!resizeDrag) return;
    dragWidth(resizeDrag.kind, resizeDrag.rail, resizeDrag.side, e.clientX - resizeDrag.x);
  });
  function endResize() {
    if (!resizeDrag) return;
    resizeDrag.handle.classList.remove("is-dragging");
    resizeDrag = null;
    saveWidths();
  }
  document.addEventListener("pointerup", endResize);
  document.addEventListener("pointercancel", endResize);
  window.addEventListener("resize", function () { applyWidths(); });

  document.addEventListener("submit", function (e) {
    const form = e.target && e.target.matches && e.target.matches("form[data-form]") ? e.target : null;
    if (!form) return;
    e.preventDefault();
    handleFormSubmit(form).catch(function (error) { setFormError(form, errorMessage(error)); });
  });

  function captureQuoteSelection() {
    if (!window.getSelection) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const startNode = range.startContainer;
    const startEl = startNode.nodeType === 3 ? startNode.parentElement : startNode;
    if (!startEl || !startEl.closest) return;
    const holder = startEl.closest("[data-quote-target]");
    if (!holder || !holder.contains(range.endContainer)) return;
    const targetKey = holder.getAttribute("data-quote-target") || "";
    const text = String(sel.toString() || "").trim().slice(0, 600);
    if (!targetKey || !text) return;
    const prev = state.quotePick;
    if (prev && prev.targetKey === targetKey && prev.text === text) return;
    state.quotePick = { targetKey: targetKey, text: text };
    syncQuoteSlots();
  }
  function scheduleQuoteCapture() {
    setTimeout(captureQuoteSelection, 0);
  }
  document.addEventListener("mouseup", scheduleQuoteCapture);
  document.addEventListener("touchend", scheduleQuoteCapture);
  document.addEventListener("keyup", function (e) {
    if (e.shiftKey || e.key === "Shift") scheduleQuoteCapture();
  });

  document.addEventListener("keydown", function (e) {
    const resizeHandle = e.target && e.target.getAttribute ? e.target.getAttribute("data-resize") : null;
    if (resizeHandle && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 16 : -16;
      dragWidth(resizeHandle, state.railWidth, state.sideWidth, step);
      saveWidths();
      return;
    }
    if (e.key === "Escape" && state.pickMode) {
      state.pickMode = false;
      render();
      return;
    }
    if (state.pickMode && (e.key === "Enter" || e.key === " ") && e.target && e.target.matches && e.target.matches("[data-comment-target].is-pickable")) {
      e.preventDefault();
      openPickTarget(e.target.getAttribute("data-comment-target") || "");
      return;
    }
    if (e.key === "Escape" && state.discussion) {
      state.discussion = null;
      state.quotePick = null;
      render();
      return;
    }
    if (e.key === "Escape" && state.transition) {
      state.transition = null;
      render();
      return;
    }
    if (e.key === "Escape" && state.reader) {
      state.reader = null;
      render();
      return;
    }
    if (e.key === "Escape" && state.fontMenuOpen) {
      state.fontMenuOpen = false;
      render();
      return;
    }
    if (e.key === "Escape" && state.infoWidgetOpen) {
      state.infoWidgetOpen = false;
      state.pendingWidgetTop = true;
      render();
      return;
    }
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    const target = e.target;
    if (!target || !target.closest) return;
    const form = target.closest("form[data-form]");
    if (!form) return;
    const tag = target.tagName;
    if (tag === "TEXTAREA" || tag === "BUTTON") return;
    if (tag === "INPUT" && (target.type === "checkbox" || target.type === "radio")) return;
    if (tag === "INPUT" || tag === "SELECT") {
      e.preventDefault();
      handleFormSubmit(form).catch(function (error) { setFormError(form, errorMessage(error)); });
    }
  });

  function flashElement(el) {
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    if (el.animate) {
      el.animate(
        [{ opacity: 0.35 }, { opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }],
        { duration: 900, easing: "ease-in-out" }
      );
    }
  }
  function quoteRangeFor(el, quote) {
    if (!el || !quote) return null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let full = "";
    let node = walker.nextNode();
    while (node) {
      const value = node.nodeValue || "";
      if (value) {
        nodes.push({ node: node, start: full.length, end: full.length + value.length });
        full += value;
      }
      node = walker.nextNode();
    }
    const index = full.indexOf(quote);
    if (index < 0) return null;
    const end = index + quote.length;
    let startNode = null;
    let startOffset = 0;
    let endNode = null;
    let endOffset = 0;
    for (let i = 0; i < nodes.length; i++) {
      const part = nodes[i];
      if (!startNode && index >= part.start && index < part.end) {
        startNode = part.node;
        startOffset = index - part.start;
      }
      if (end <= part.end && end > part.start) {
        endNode = part.node;
        endOffset = end - part.start;
        break;
      }
    }
    if (!startNode || !endNode) return null;
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
  }
  function highlightQuoteText(el, quote) {
    const range = quoteRangeFor(el, quote);
    if (!range) return false;
    try {
      if (window.CSS && CSS.highlights && typeof Highlight !== "undefined") {
        CSS.highlights.set("rm-quote", new Highlight(range));
      }
    } catch (err) {}
    return true;
  }
  function deepWarnHtml() {
    const warn = state.deepWarn;
    if (!warn) return "";
    const snippet = warn.quote.length > 80 ? warn.quote.slice(0, 80) + "..." : warn.quote;
    return '<div class="deep-warn" role="alert">' + icon("alert") +
      '<div class="deep-warn-text"><strong>Nội dung đích đã thay đổi</strong>' +
      '<span>Nội dung đích của ' + esc(warn.component) + ' đã thay đổi; không còn tìm thấy đoạn quote "' + esc(snippet) + '".</span></div>' +
      '<button class="icon-btn" type="button" data-act="deep-warn-close" title="Đóng cảnh báo" aria-label="Đóng cảnh báo">' + icon("close") + '</button></div>';
  }
  async function openDeepLink() {
    const query = new URLSearchParams(location.search);
    const briefId = query.get("brief");
    if (!briefId || state.deepLinkDone) return;
    state.deepLinkDone = true;
    const tab = query.get("tab") || "verify";
    await openBrief(briefId, tab);
    const field = query.get("field") || "";
    const item = query.get("item") || "";
    const quote = query.get("quote") || "";
    const stale = query.get("stale") === "1";
    let targetKey = "";
    if (field) {
      targetKey = "field:" + field;
      if (["context", "out", "open"].indexOf(field) >= 0) {
        state.infoWidgetOpen = true;
        state.innerTab = field;
        state.pendingWidgetTop = true;
      } else if (["task", "why"].indexOf(field) >= 0) {
        state.infoWidgetOpen = true;
        state.pendingWidgetTop = true;
      }
      render();
    } else if (item) {
      targetKey = "item:" + item;
    }
    const foundItem = item ? findVerifyItem(item) : null;
    const componentLabel = field ? "Trường " + field : (foundItem ? foundItem.code : "Mục verify");
    let targetEl = targetKey ? document.querySelector('[data-quote-target="' + targetKey + '"]') : null;
    if (!targetEl && item) targetEl = document.querySelector('[data-verify-id="' + item + '"]');
    let quoteFound = false;
    if (quote && targetEl && !stale) quoteFound = !!quoteRangeFor(targetEl, quote);
    if (quote && (stale || !quoteFound)) {
      state.deepWarn = { component: componentLabel, quote: quote };
      render();
      targetEl = targetKey ? document.querySelector('[data-quote-target="' + targetKey + '"]') : null;
      if (!targetEl && item) targetEl = document.querySelector('[data-verify-id="' + item + '"]');
      flashElement(targetEl);
      return;
    }
    if (quote && quoteFound && targetEl) {
      targetEl.scrollIntoView({ block: "center" });
      highlightQuoteText(targetEl, quote);
      return;
    }
    flashElement(targetEl);
  }

  // ---------- Khởi động ----------
  (function init() {
    try {
      const savedFont = localStorage.getItem(FONT_KEY);
      if (FONT_SIZES.indexOf(savedFont) >= 0) state.fontSize = savedFont;
    } catch (err) {}
    state.railWidth = readWidth(RAIL_KEY, 236);
    state.sideWidth = readWidth(SIDE_KEY, 304);
    document.body.dataset.fontSize = state.fontSize;
    if (state.token) {
      state.screen = "queue";
      const query = new URLSearchParams(location.search);
      if (query.get("brief")) openDeepLink().catch(function (error) { handleError(error); });
      else loadQueue().catch(function (error) { handleError(error); });
    } else {
      render();
    }
  })();
})();
</script>
</body>
</html>`;
