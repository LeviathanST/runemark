export const PANEL_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>runemark</title>
<style>
  :root { color-scheme: light; font-family: system-ui, sans-serif; }
  body { margin: 0; background: #f6f7f9; color: #17202a; }
  header { display: flex; justify-content: space-between; align-items: center; padding: 12px 20px; background: #17202a; color: #fff; }
  header h1 { font-size: 16px; margin: 0; letter-spacing: 0.04em; }
  main { max-width: 920px; margin: 0 auto; padding: 20px; }
  .card { background: #fff; border: 1px solid #d9dee5; border-radius: 8px; padding: 14px 16px; margin-bottom: 12px; }
  .row { display: flex; gap: 10px; align-items: center; justify-content: space-between; }
  .muted { color: #64748b; font-size: 13px; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; background: #e8edf3; }
  .pill.ready { background: #d9f2e3; }
  .pill.draft { background: #fff1c9; }
  .pill.dropped { background: #f3d9d9; }
  button { border: 1px solid #c3ccd6; background: #fff; border-radius: 6px; padding: 6px 10px; cursor: pointer; font: inherit; }
  button.primary { background: #1f6feb; border-color: #1f6feb; color: #fff; }
  button.danger { border-color: #d9534f; color: #b02a26; }
  button:disabled { opacity: 0.5; cursor: default; }
  input, textarea { font: inherit; padding: 6px 8px; border: 1px solid #c3ccd6; border-radius: 6px; }
  pre { white-space: pre-wrap; word-break: break-word; background: #f8fafc; padding: 10px; border-radius: 6px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; border-bottom: 1px solid #eef1f5; padding: 8px 6px; vertical-align: top; }
  .topbar { display: flex; gap: 12px; align-items: center; justify-content: space-between; margin-bottom: 16px; }
  .hidden { display: none; }
</style>
</head>
<body>
<header>
  <h1>runemark</h1>
  <span class="muted" id="token-status">chưa có token</span>
</header>
<main>
  <div id="token-box" class="card">
    <div class="row">
      <div>
        <strong>Human token</strong>
        <div class="muted">Lấy ở <code>~/.local/share/runemark/human.token</code>. Panel chỉ đọc và chốt.</div>
      </div>
    </div>
    <div class="row" style="margin-top:10px">
      <input id="token-input" type="password" placeholder="dán human token" style="flex:1">
      <button id="token-save" class="primary">Lưu token</button>
    </div>
  </div>
  <div id="app"></div>
</main>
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
    .replace(/"/g, "&quot;");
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

function tokenStatus() {
  const el = document.getElementById("token-status");
  if (el) el.textContent = state.token ? "token đã lưu" : "chưa có token";
}

async function loadQueue() {
  state.detail = null;
  state.run = null;
  const data = await api("/api/state");
  state.briefs = data.briefs || [];
  render();
}

async function openBrief(id) {
  const data = await api("/api/briefs/" + encodeURIComponent(id));
  state.detail = data;
  state.run = null;
  render();
}

async function openRun(id) {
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
  const data = await api("/api/runs/" + encodeURIComponent(id) + "/wrap", { method: "POST", body: { declareEmpty } });
  state.run = { run: data.run, sessions: state.run ? state.run.sessions : [] };
  try { await openRun(id); } catch (error) { setError(error); }
}

function hVerifyTable(items) {
  const rows = items.map(function (item) {
    const human = item.group === "human";
    const buttons = human
      ? '<button onclick="humanVerify(\\'' + esc(item.id) + '\\', \\'đạt\\')">Đạt</button> ' +
        '<button onclick="humanVerify(\\'' + esc(item.id) + '\\', \\'chưa-kiểm\\')">Chưa kiểm</button> ' +
        '<button onclick="humanVerify(\\'' + esc(item.id) + '\\', \\'chưa-đạt\\')">Chưa đạt</button>'
      : "";
    return '<tr><td><strong>' + esc(item.code) + '</strong> ' + esc(item.group) + '</td><td>' +
      esc(item.text) + '<div class="muted">' + esc(item.state) + (item.reason ? ' - ' + esc(item.reason) : '') +
      (item.evidence ? '<br>' + esc(item.evidence) : '') + '</div></td><td>' + buttons + '</td></tr>';
  }).join("");
  return '<table><thead><tr><th>Mục</th><th>Trạng thái</th><th>Chốt</th></tr></thead><tbody>' + rows + '</tbody></table>';
}

function humanVerify(id, to) {
  const evidence = prompt("Bằng chứng (evidence)") || "";
  let reason = "";
  if (to === "chưa-kiểm" || to === "chưa-đạt") reason = prompt("Lý do (reason)") || "";
  verifyItem(id, to, evidence, reason).catch(setError);
}

function hJournal(entries) {
  if (!entries || !entries.length) return '<p class="muted">Chưa có journal.</p>';
  return entries.map(function (entry) {
    return '<div class="card"><div class="row"><strong>' + esc(entry.type) + '</strong><span class="muted">' +
      esc(entry.origin) + ' - ' + esc(entry.createdAt) + '</span></div>' +
      (entry.decision ? '<p><strong>Decision:</strong> ' + esc(entry.decision) + '</p>' : '') +
      (entry.why ? '<p><strong>Why:</strong> ' + esc(entry.why) + '</p>' : '') +
      (entry.rejected ? '<p><strong>Rejected:</strong> ' + esc(entry.rejected) + '</p>' : '') +
      (entry.evidence ? '<p class="muted">' + esc(entry.evidence) + '</p>' : '') +
      (entry.refs && entry.refs.length ? '<p class="muted">refs: ' + esc(entry.refs.join(", ")) + '</p>' : '') +
      (entry.stale && entry.stale.length ? '<p class="muted">stale: ' + esc(JSON.stringify(entry.stale)) + '</p>' : '') +
      '</div>';
  }).join("");
}

function render() {
  tokenStatus();
  document.getElementById("token-box").className = state.token ? "card hidden" : "card";
  const app = document.getElementById("app");
  if (state.error) {
    app.innerHTML += '<div class="card" style="border-color:#d9534f"><strong>Lỗi:</strong> ' + esc(state.error) + '</div>';
  }
  if (state.run) {
    const run = state.run.run;
    const sessions = state.run.sessions || [];
    const items = state.run.verify || (state.detail && state.detail.verify) || [];
    app.innerHTML =
      '<div class="topbar"><button onclick="openBrief(\\'' + esc(run.briefId) + '\\')">Quay lại brief</button>' +
      '<span class="pill">' + esc(run.outcome || "open") + '</span></div>' +
      '<div class="card"><h2>Run ' + esc(run.id) + '</h2><p class="muted">attempt ' + esc(run.attempt) +
      ' - started ' + esc(run.startedAt) + (run.wrappedAt ? ' - wrapped ' + esc(run.wrappedAt) : '') + '</p>' +
      (run.verifyStates ? '<pre>' + esc(run.verifyStates) + '</pre>' : '') + '</div>' +
      '<div class="card"><h3>Verify</h3>' + hVerifyTable(items) + '</div>' +
      '<div class="card"><h3>Sessions</h3>' + (sessions.length ? sessions.map(function (s) {
        return '<div>' + esc(s.opencodeSessionId) + ' <span class="muted">' + esc(s.attachedAt) + '</span></div>';
      }).join("") : '<p class="muted">Chưa có session.</p>') + '</div>' +
      '<div class="card"><h3>Wrap</h3><label><input type="checkbox" id="declare-empty"> Không có quyết định đáng ghi</label> ' +
      '<button class="primary" onclick="doWrap(\\'' + esc(run.id) + '\\')">Wrap run</button></div>' +
      '<div class="card"><h3>Journal</h3>' + hJournal(state.run.journal || (state.detail && state.detail.journal) || []) + '</div>';
    return;
  }
  if (state.detail) {
    const brief = state.detail.brief;
    const runs = state.detail.runs || [];
    app.innerHTML =
      '<div class="topbar"><button onclick="loadQueue()">Quay lại hàng đợi</button>' +
      '<span class="pill ' + esc(brief.status) + '">' + esc(brief.status) + '</span></div>' +
      '<div class="card"><h2>' + esc(brief.slug) + '</h2><p>' + esc(brief.task) + '</p><p class="muted">' + esc(brief.why) + '</p>' +
      '<p class="muted">context: ' + esc(brief.context || "(trống)") + '</p>' +
      '<p class="muted">out: ' + esc(brief.out || "(trống)") + '</p>' +
      (brief.status === "draft" ? '<button class="primary" onclick="approveBrief(\\'' + esc(brief.id) + '\\')">Duyệt gate</button> ' : '') +
      '<button class="danger" onclick="dropBrief(\\'' + esc(brief.id) + '\\')">Drop</button></div>' +
      '<div class="card"><h3>Verify</h3>' + hVerifyTable(state.detail.verify || []) + '</div>' +
      '<div class="card"><h3>Runs</h3>' + (runs.length ? runs.map(function (run) {
        return '<div class="row"><span>attempt ' + esc(run.attempt) + ' <span class="muted">' + esc(run.outcome || "open") + '</span></span>' +
          '<button onclick="openRun(\\'' + esc(run.id) + '\\')">Mở run</button></div>';
      }).join("") : '<p class="muted">Chưa có run.</p>') + '</div>' +
      '<div class="card"><h3>Journal</h3>' + hJournal(state.detail.journal || []) + '</div>';
    return;
  }
  app.innerHTML = '<div class="card"><div class="row"><strong>Hàng đợi brief</strong>' +
    '<button onclick="loadQueue()">Tải lại</button></div>' +
    (state.briefs.length ? state.briefs.map(function (brief) {
      return '<div class="row" style="border-top:1px solid #eef1f5;padding:10px 0"><div><strong>' + esc(brief.slug) +
        '</strong><div class="muted">' + esc(brief.task) + '</div></div><div>' +
        '<span class="pill ' + esc(brief.status) + '">' + esc(brief.status) + '</span> ' +
        '<button onclick="openBrief(\\'' + esc(brief.id) + '\\')">Mở</button></div></div>';
    }).join("") : '<p class="muted">Chưa có brief.</p>') + '</div>';
}

document.getElementById("token-save").onclick = function () {
  state.token = document.getElementById("token-input").value.trim();
  localStorage.setItem("runemark-token", state.token);
  state.error = "";
  loadQueue().catch(setError);
};

async function doWrap(id) {
  const el = document.getElementById("declare-empty");
  wrapRun(id, Boolean(el && el.checked)).catch(setError);
}

window.loadQueue = function () { loadQueue().catch(setError); };
window.openBrief = function (id) { openBrief(id).catch(setError); };
window.openRun = function (id) { openRun(id).catch(setError); };
window.approveBrief = function (id) { approveBrief(id).catch(setError); };
window.dropBrief = function (id) { dropBrief(id).catch(setError); };
window.humanVerify = humanVerify;
window.doWrap = doWrap;

if (state.token) {
  loadQueue().catch(setError);
} else {
  render();
}
</script>
</body>
</html>`;
