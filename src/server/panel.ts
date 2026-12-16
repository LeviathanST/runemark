export const PANEL_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>runemark</title>
<style>
  :root {
    --bg: #0a1114;
    --rail: #0d171b;
    --panel: #111c20;
    --panel-dark: #0b1417;
    --line: #223238;
    --line-soft: #1a282d;
    --text: #e7e1d5;
    --muted: #8d9c9b;
    --accent: #d8a25b;
    --accent-ink: #1a140b;
    --ready: #7fae96;
    --draft: #c9ad75;
    --danger: #c97b6e;
    --focus: #e8c38a;
    --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
    --sans: "Avenir Next", "Segoe UI", system-ui, sans-serif;
    --mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
    color-scheme: dark;
  }

  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 15px;
    line-height: 1.55;
  }
  button, input { font: inherit; }
  button { cursor: pointer; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

  .shell { display: grid; grid-template-columns: 320px minmax(0, 1fr); min-height: 100vh; }
  .rail {
    position: sticky; top: 0; height: 100vh; overflow: auto;
    padding: 30px 18px 24px;
    background: var(--rail);
    border-right: 1px solid var(--line);
  }
  .brand {
    font-family: var(--serif);
    font-size: 27px;
    letter-spacing: 0.015em;
    line-height: 1;
  }
  .brand::after {
    content: "";
    display: inline-block;
    width: 6px; height: 6px;
    margin-left: 7px;
    vertical-align: 0.35em;
    background: var(--accent);
    border-radius: 50%;
  }
  .rail-sub { margin: 9px 0 30px; color: var(--muted); font-size: 13px; }
  .rail-title {
    margin: 0 10px 10px;
    font-family: var(--serif);
    font-style: italic;
    font-size: 15px;
    color: var(--muted);
  }
  .queue { display: flex; flex-direction: column; gap: 2px; }
  .q-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 10px;
    width: 100%;
    padding: 10px 10px 11px;
    text-align: left;
    color: var(--text);
    background: transparent;
    border: 0;
    border-left: 2px solid transparent;
    border-radius: 3px;
  }
  .q-item:hover { background: var(--panel); }
  .q-item.active { background: var(--panel); border-left-color: var(--accent); }
  .q-slug { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--serif); font-size: 17px; }
  .q-status {
    align-self: start;
    padding: 1px 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    font-size: 11px;
    color: var(--muted);
  }
  .q-status.s-ready { color: var(--ready); border-color: #345146; }
  .q-status.s-draft { color: var(--draft); border-color: #4f4430; }
  .q-status.s-dropped { color: var(--danger); border-color: #4b302e; }
  .q-task { grid-column: 1 / -1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 12.5px; }
  .rail-foot { margin: 28px 10px 0; padding-top: 16px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; }

  .main { width: 100%; max-width: 1020px; padding: 36px 48px 64px; }
  .topbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; }
  .crumbs { display: flex; align-items: center; gap: 10px; color: var(--muted); font-size: 13px; }
  .crumbs button { padding: 4px 8px; color: var(--muted); }

  h1 { margin: 0 0 8px; font-family: var(--serif); font-size: clamp(28px, 3.2vw, 36px); font-weight: 500; line-height: 1.14; letter-spacing: -0.005em; }
  h2 { margin: 0; font-family: var(--serif); font-size: 21px; font-weight: 500; }
  .lead { margin: 0 0 8px; font-size: 17px; }
  .muted { color: var(--muted); font-size: 13px; }
  .empty { margin: 0; color: var(--muted); font-style: italic; font-family: var(--serif); }
  .hidden { display: none; }

  .btn, .btn-mini {
    color: var(--text);
    background: transparent;
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 7px 11px;
  }
  .btn:hover, .btn-mini:hover { border-color: var(--accent); }
  .btn.primary { color: var(--accent-ink); background: var(--accent); border-color: var(--accent); font-weight: 600; }
  .btn.danger { color: var(--danger); border-color: #4b302e; }
  .btn-mini { padding: 3px 7px; font-size: 12px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; }

  .meta-grid {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 28px;
    margin: 24px 0 0; padding: 18px 0;
    border-top: 1px solid var(--line); border-bottom: 1px solid var(--line);
  }
  .meta-label { margin-bottom: 4px; color: var(--muted); font-size: 12px; }
  .meta-value { font-size: 14px; }

  .section { margin-top: 34px; }
  .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; }
  th { padding: 0 8px 8px; color: var(--muted); font-size: 12px; font-weight: 500; text-align: left; }
  td { padding: 11px 8px; border-top: 1px solid var(--line-soft); vertical-align: top; font-size: 14px; }
  td:first-child { width: 92px; }
  .code { font-family: var(--mono); font-size: 12.5px; }
  .item-code { font-family: var(--serif); font-size: 16px; }
  .item-group { display: block; color: var(--muted); font-size: 11.5px; }
  .evidence { margin-top: 4px; color: var(--muted); font-size: 12.5px; }
  .state { display: inline-block; margin-right: 6px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 3px; font-family: var(--mono); font-size: 11.5px; }
  .state.done { color: var(--ready); border-color: #345146; }
  .state.bad { color: var(--danger); border-color: #4b302e; }
  .state.wait { color: var(--draft); border-color: #4f4430; }

  .run-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-top: 1px solid var(--line-soft); }
  .run-meta { color: var(--muted); font-size: 12.5px; }

  .timeline { border-top: 1px solid var(--line-soft); }
  .entry { padding: 14px 0 15px; border-bottom: 1px solid var(--line-soft); }
  .entry-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 5px; }
  .entry-type { font-family: var(--serif); font-style: italic; font-size: 16px; color: var(--accent); }
  .entry p { margin: 5px 0; font-size: 14px; }
  .label { margin-right: 5px; color: var(--muted); font-size: 12px; }

  .alert {
    margin-bottom: 20px; padding: 11px 14px;
    color: #f0c5bb; background: #1d1414;
    border-left: 2px solid var(--danger);
    font-size: 13.5px;
    white-space: pre-wrap;
  }
  .welcome { padding-top: 12vh; max-width: 520px; }
  .welcome h1 { margin-bottom: 10px; }

  .token-box {
    max-width: 540px; margin: 12vh 0 0; padding: 25px 26px;
    background: var(--panel); border: 1px solid var(--line); border-radius: 5px;
  }
  .token-box h2 { margin-bottom: 6px; }
  .token-row { display: flex; gap: 8px; margin-top: 16px; }
  .token-row input {
    flex: 1; min-width: 0; padding: 9px 11px;
    color: var(--text); background: var(--panel-dark);
    border: 1px solid var(--line); border-radius: 4px;
  }
  code { padding: 1px 4px; color: #d5c9b5; background: var(--panel-dark); border-radius: 3px; font-family: var(--mono); font-size: 12.5px; }
  .wrap-box { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 13px 0; border-top: 1px solid var(--line-soft); border-bottom: 1px solid var(--line-soft); }
  .wrap-box label { color: var(--muted); font-size: 13px; }

  @media (max-width: 760px) {
    .shell { grid-template-columns: 1fr; }
    .rail { position: static; height: auto; padding: 22px 18px 16px; border-right: 0; border-bottom: 1px solid var(--line); }
    .rail-sub { margin-bottom: 20px; }
    .queue { max-height: 32vh; overflow: auto; }
    .rail-foot { margin-top: 16px; }
    .main { padding: 24px 18px 48px; }
    .meta-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="shell">
  <aside class="rail">
    <div class="brand">runemark</div>
    <div class="rail-sub">brief và quyết định cho agent</div>
    <div class="rail-title">Hàng đợi</div>
    <div id="queue" class="queue"></div>
    <div id="token-status" class="rail-foot">chưa có token</div>
  </aside>
  <main class="main">
    <div id="token-box" class="token-box">
      <h2>Vào panel</h2>
      <p class="muted">Dán token human trong <code>~/.local/share/runemark/human.token</code>.</p>
      <div class="token-row">
        <input id="token-input" type="password" placeholder="human token" aria-label="Human token">
        <button id="token-save" class="btn primary">Lưu token</button>
      </div>
    </div>
    <div id="app"></div>
  </main>
</div>
<script>
const state = {
  token: localStorage.getItem("runemark-token") || new URLSearchParams(location.search).get("token") || "",
  briefs: [],
  detail: null,
  run: null,
  error: "",
};
if (state.token) localStorage.setItem("runemark-token", state.token);

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fdate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (isNaN(date.getTime())) return String(value);
  return date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}

async function api(path, options) {
  const opts = options || {};
  const response = await fetch(path, {
    method: opts.method || "GET",
    headers: { "content-type": "application/json", "authorization": "Bearer " + state.token },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await response.json();
  if (!response.ok || data.ok === false) {
    const error = new Error(data.message || ("HTTP " + response.status));
    error.issues = data.issues || [];
    throw error;
  }
  return data;
}

function setError(error) {
  let message = error ? String(error.message || error) : "";
  if (error && error.issues && error.issues.length) message += " " + JSON.stringify(error.issues);
  state.error = message;
  render();
}

function outcomeLabel(outcome) {
  if (outcome === "wrapped") return "đã đóng";
  if (outcome === "abandoned") return "đã bỏ";
  return "đang mở";
}

function stateClass(value) {
  if (value === "đạt") return "done";
  if (value === "chưa-đạt") return "bad";
  if (value === "chờ-human" || value === "chưa-kiểm") return "wait";
  return "";
}

async function loadQueue() {
  state.error = "";
  state.detail = null;
  state.run = null;
  const data = await api("/api/state");
  state.briefs = data.briefs || [];
  render();
}

async function openBrief(id) {
  state.error = "";
  const data = await api("/api/briefs/" + encodeURIComponent(id));
  state.detail = data;
  state.run = null;
  render();
}

async function openRun(id) {
  state.error = "";
  const data = await api("/api/runs/" + encodeURIComponent(id));
  state.run = data;
  render();
}

async function approveBrief(id) {
  await api("/api/briefs/" + encodeURIComponent(id) + "/approve", { method: "POST", body: {} });
  await openBrief(id);
}

async function dropBrief(id) {
  await api("/api/briefs/" + encodeURIComponent(id) + "/drop", { method: "POST", body: {} });
  await loadQueue();
}

async function verifyItem(id, to, evidence, reason) {
  await api("/api/verify/" + encodeURIComponent(id), { method: "POST", body: { to, evidence, reason } });
  if (state.run) await openRun(state.run.run.id);
  else if (state.detail) await openBrief(state.detail.brief.id);
}

async function wrapRun(id, declareEmpty) {
  await api("/api/runs/" + encodeURIComponent(id) + "/wrap", { method: "POST", body: { declareEmpty } });
  await openRun(id);
}

function hVerifyTable(items) {
  if (!items || !items.length) return '<p class="empty">Chưa có tiêu chí kiểm.</p>';
  const rows = items.map(function (item) {
    const actions = item.group === "human"
      ? '<button class="btn-mini" data-act="verify" data-id="' + esc(item.id) + '" data-to="đạt">Đạt</button> ' +
        '<button class="btn-mini" data-act="verify" data-id="' + esc(item.id) + '" data-to="chưa-kiểm">Chưa kiểm</button> ' +
        '<button class="btn-mini" data-act="verify" data-id="' + esc(item.id) + '" data-to="chưa-đạt">Chưa đạt</button>'
      : '<span class="muted">agent</span>';
    return '<tr><td><span class="item-code">' + esc(item.code) + '</span><span class="item-group">' + esc(item.group) + '</span></td>' +
      '<td>' + esc(item.text) + '<div class="evidence"><span class="state ' + stateClass(item.state) + '">' + esc(item.state) + '</span>' +
      (item.reason ? ' ' + esc(item.reason) : '') + (item.evidence ? '<br>' + esc(item.evidence) : '') + '</div></td>' +
      '<td>' + actions + '</td></tr>';
  }).join("");
  return '<table><thead><tr><th>Mục</th><th>Mong muốn và bằng chứng</th><th>Chốt</th></tr></thead><tbody>' + rows + '</tbody></table>';
}

function hJournal(entries) {
  if (!entries || !entries.length) return '<p class="empty">Chưa có quyết định nào.</p>';
  return '<div class="timeline">' + entries.map(function (entry) {
    return '<article class="entry"><div class="entry-head"><span class="entry-type">' + esc(entry.type) + '</span>' +
      '<span class="muted">' + esc(entry.origin) + ' - ' + esc(fdate(entry.createdAt)) + '</span></div>' +
      (entry.decision ? '<p><span class="label">Quyết định</span>' + esc(entry.decision) + '</p>' : '') +
      (entry.why ? '<p><span class="label">Vì sao</span>' + esc(entry.why) + '</p>' : '') +
      (entry.rejected ? '<p><span class="label">Đã loại</span>' + esc(entry.rejected) + '</p>' : '') +
      (entry.evidence ? '<p class="muted">' + esc(entry.evidence) + '</p>' : '') +
      (entry.refs && entry.refs.length ? '<p class="muted code">refs: ' + esc(entry.refs.join(", ")) + '</p>' : '') +
      (entry.stale && entry.stale.length ? '<p class="muted">stale: ' + esc(JSON.stringify(entry.stale)) + '</p>' : '') +
      '</article>';
  }).join("") + '</div>';
}

function renderQueue() {
  const queue = document.getElementById("queue");
  if (!state.briefs.length) {
    queue.innerHTML = '<p class="empty">Chưa có brief.</p>';
    return;
  }
  queue.innerHTML = state.briefs.map(function (brief) {
    const active = state.detail && state.detail.brief.id === brief.id ? " active" : "";
    return '<button class="q-item' + active + '" data-act="open-brief" data-id="' + esc(brief.id) + '">' +
      '<span class="q-slug">' + esc(brief.slug) + '</span>' +
      '<span class="q-status s-' + esc(brief.status) + '">' + esc(brief.status) + '</span>' +
      '<span class="q-task">' + esc(brief.task) + '</span></button>';
  }).join("");
}

function renderBrief() {
  const brief = state.detail.brief;
  const runs = state.detail.runs || [];
  const actions = (brief.status === "draft"
    ? '<button class="btn primary" data-act="approve" data-id="' + esc(brief.id) + '">Duyệt brief</button> '
    : "") +
    '<button class="btn danger" data-act="drop" data-id="' + esc(brief.id) + '">Bỏ brief</button>';
  return '<div class="topbar"><div class="crumbs"><button class="btn-mini" data-act="back-queue">Hàng đợi</button><span>/</span><span>' + esc(brief.slug) + '</span></div>' +
    '<span class="q-status s-' + esc(brief.status) + '">' + esc(brief.status) + '</span></div>' +
    '<h1>' + esc(brief.slug) + '</h1>' +
    '<p class="lead">' + esc(brief.task) + '</p>' +
    '<p class="muted">' + esc(brief.why) + '</p>' +
    '<div class="actions">' + actions + '</div>' +
    '<div class="meta-grid">' +
      '<div><div class="meta-label">Context</div><div class="meta-value">' + esc(brief.context || "không có") + '</div></div>' +
      '<div><div class="meta-label">Ngoài phạm vi</div><div class="meta-value">' + esc(brief.out || "không có") + '</div></div>' +
      '<div><div class="meta-label">Câu hỏi mở</div><div class="meta-value">' + esc(brief.open || "không có") + '</div></div>' +
      '<div><div class="meta-label">Tạo lúc</div><div class="meta-value">' + esc(fdate(brief.createdAt)) + '</div></div>' +
    '</div>' +
    '<section class="section"><div class="section-head"><h2>Tiêu chí kiểm</h2></div>' + hVerifyTable(state.detail.verify || []) + '</section>' +
    '<section class="section"><div class="section-head"><h2>Lượt chạy</h2></div>' +
      (runs.length ? runs.map(function (run) {
        return '<div class="run-row"><span>Lượt ' + esc(run.attempt) + ' <span class="run-meta">' + esc(outcomeLabel(run.outcome)) + '</span></span>' +
          '<button class="btn-mini" data-act="open-run" data-id="' + esc(run.id) + '">Mở run</button></div>';
      }).join("") : '<p class="empty">Chưa có lượt chạy.</p>') + '</section>' +
    '<section class="section"><div class="section-head"><h2>Quyết định</h2></div>' + hJournal(state.detail.journal || []) + '</section>';
}

function renderRun() {
  const run = state.run.run;
  const sessions = state.run.sessions || [];
  const items = state.run.verify || (state.detail && state.detail.verify) || [];
  const journal = state.run.journal || [];
  return '<div class="topbar"><div class="crumbs"><button class="btn-mini" data-act="back-brief" data-id="' + esc(run.briefId) + '">Quay lại brief</button>' +
    '<span>/</span><span>Lượt ' + esc(run.attempt) + '</span></div><span class="q-status s-' + (run.outcome ? "ready" : "draft") + '">' + esc(outcomeLabel(run.wrappedAt ? run.outcome : null)) + '</span></div>' +
    '<h1>Lượt ' + esc(run.attempt) + '</h1>' +
    '<p class="muted code">' + esc(run.id) + '</p>' +
    '<div class="meta-grid">' +
      '<div><div class="meta-label">Bắt đầu</div><div class="meta-value">' + esc(fdate(run.startedAt)) + '</div></div>' +
      '<div><div class="meta-label">Đóng lúc</div><div class="meta-value">' + esc(fdate(run.wrappedAt) || "chưa đóng") + '</div></div>' +
      '<div><div class="meta-label">Branch</div><div class="meta-value">' + esc(run.branch || "không có") + '</div></div>' +
      '<div><div class="meta-label">Session</div><div class="meta-value">' + (sessions.length ? sessions.map(function (s) {
        return '<div class="code">' + esc(s.opencodeSessionId) + '</div>';
      }).join("") : "chưa có") + '</div></div>' +
    '</div>' +
    '<section class="section"><div class="section-head"><h2>Tiêu chí kiểm</h2></div>' + hVerifyTable(items) + '</section>' +
    '<section class="section"><div class="section-head"><h2>Đóng run</h2></div>' +
      '<div class="wrap-box"><label><input type="checkbox" id="declare-empty"> Không có quyết định đáng ghi</label>' +
      '<button class="btn primary" data-act="wrap" data-id="' + esc(run.id) + '">Đóng run</button></div></section>' +
    '<section class="section"><div class="section-head"><h2>Quyết định</h2></div>' + hJournal(journal) + '</section>';
}

function render() {
  const tokenStatus = document.getElementById("token-status");
  tokenStatus.textContent = state.token ? "token đã lưu" : "chưa có token";
  document.getElementById("token-box").className = state.token ? "token-box hidden" : "token-box";
  renderQueue();
  const app = document.getElementById("app");
  if (!state.token) { app.innerHTML = ""; return; }
  let html = "";
  if (state.error) html += '<div class="alert">' + esc(state.error) + '</div>';
  if (state.run) html += renderRun();
  else if (state.detail) html += renderBrief();
  else html += '<div class="welcome"><h1>Chọn một brief</h1><p class="muted">Hàng đợi ở bên trái. Panel chỉ đọc và chốt.</p></div>';
  app.innerHTML = html;
}

function humanVerify(id, to) {
  const evidence = prompt("Bằng chứng (evidence)") || "";
  let reason = "";
  if (to === "chưa-kiểm" || to === "chưa-đạt") reason = prompt("Lý do (reason)") || "";
  return verifyItem(id, to, evidence, reason);
}

function doWrap(id) {
  const box = document.getElementById("declare-empty");
  return wrapRun(id, Boolean(box && box.checked));
}

document.addEventListener("click", function (event) {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const act = button.getAttribute("data-act");
  const id = button.getAttribute("data-id") || "";
  const to = button.getAttribute("data-to") || "";
  if (act === "open-brief") openBrief(id).catch(setError);
  else if (act === "open-run") openRun(id).catch(setError);
  else if (act === "back-queue") loadQueue().catch(setError);
  else if (act === "back-brief") openBrief(id).catch(setError);
  else if (act === "approve") approveBrief(id).catch(setError);
  else if (act === "drop") dropBrief(id).catch(setError);
  else if (act === "wrap") doWrap(id).catch(setError);
  else if (act === "verify") humanVerify(id, to).catch(setError);
});

document.getElementById("token-save").addEventListener("click", function () {
  state.token = document.getElementById("token-input").value.trim();
  localStorage.setItem("runemark-token", state.token);
  state.error = "";
  loadQueue().catch(setError);
});

if (state.token) loadQueue().catch(setError);
else render();
</script>
</body>
</html>`;
