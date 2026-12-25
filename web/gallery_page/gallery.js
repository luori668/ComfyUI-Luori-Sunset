const $ = (id) => document.getElementById(id);
const state = {
  view: "main",
  page: 1,
  pages: 1,
  size: 60,
  q: "",
  starOnly: false,
  dupOnly: false,
  model: "",
  sort: "new",
  settings: null,
  selectedId: null,
  detail: null,
  detailDirty: false,
  editMode: false,
  curImgIdx: 0,
  checked: new Set(),
  items: [],
  modelListSig: "",
};

const BADGE_OPTIONS = [
  ["K2", "Krea 2"], ["MI", "MOSS"], ["ANI", "Anima"], ["IL", "Illustrious"],
  ["ZIT", "ZImageTurbo"], ["ZIB", "ZImageBase"], ["QWEN", "Qwen"], ["QWN2", "Qwen 2"],
  ["NAI", "NoobAI"], ["PONY", "Pony"], ["PNY7", "Pony V7"],
  ["XL", "SDXL 1.0"], ["SD1", "SD 1.4 / 1.5"], ["SD2", "SD 2.0 / 2.1"], ["SD3", "SD 3 / 3.5"],
  ["F1D", "Flux.1 D"], ["F1S", "Flux.1 S"], ["F1KR", "Flux.1 Krea"], ["F1KX", "Flux.1 Kontext"],
  ["F2D", "Flux.2 D"], ["FK9", "Flux.2 Klein 9B"], ["FK9B", "Flux.2 Klein 9B-base"], ["FK4", "Flux.2 Klein 4B"], ["FK4B", "Flux.2 Klein 4B-base"],
  ["AF", "AuraFlow"], ["CHR", "Chroma"], ["PXA", "PixArt a"], ["PXE", "PixArt E"],
  ["HY", "Hunyuan 1"], ["L", "Lumina"], ["KLR", "Kolors"], ["HID", "HiDream"], ["HIO1", "HiDream-O1"],
  ["SVD", "SVD"], ["LTXV", "LTXV"], ["LTV2", "LTXV2"], ["LTX", "LTXV 2.3"],
  ["CVX", "CogVideoX"], ["MCHI", "Mochi"], ["WAN", "Wan Video"], ["WI27", "Wan Image 2.7"], ["HYV", "Hunyuan Video"],
  ["ACE", "ACE Audio"], ["BOOG", "Boogu"], ["ERNI", "Ernie"], ["ETRB", "Ernie Turbo"], ["GROK", "Grok"],
  ["HAPP", "HappyHorse"], ["ID40", "Ideogram 4.0"], ["LENS", "Lens"], ["MAI", "MAI"], ["NUCL", "Nucleus"],
  ["UPSC", "Upscaler"], ["SDR", "Seedream"], ["NB", "Nano Banana"], ["GPTI", "GPT Image"], ["OTH", "Other"],
];

function initBadgePicker() {
  $("badgeChips").innerHTML = BADGE_OPTIONS.map(([code, label]) =>
    `<button type="button" data-qbadge="${esc(code)}" title="${esc(label)} (${esc(code)})">${esc(code)}</button>`
  ).join("");
  $("badgeList").innerHTML = BADGE_OPTIONS.map(([code, label]) =>
    `<option value="${esc(code)}">${esc(label)}</option>`
  ).join("");
}

function highlightBadgeChips(tag) {
  const cur = String(tag || "").trim().toUpperCase();
  for (const b of $("badgeChips").querySelectorAll("[data-qbadge]")) {
    b.classList.toggle("on", !!cur && b.dataset.qbadge.toUpperCase() === cur);
  }
}

function markDetailDirty(on = true) {
  state.detailDirty = !!on;
  $("dirtyTip1").classList.toggle("hidden", !on);
  $("btnSaveAll1").classList.toggle("dirty", !!on);
  $("btnSaveAll2").classList.toggle("dirty", !!on);
}

const esc = (v) => String(v == null ? "" : v)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

let toastTimer = null;
function toast(msg, ms = 3200) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

function fmtBytes(n) {
  n = Number(n) || 0;
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
  if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
  if (n >= 1024) return (n / 1024).toFixed(0) + " KB";
  return n + " B";
}

async function apiFetch(url, opts) {
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || ("HTTP " + res.status);
    throw new Error(msg);
  }
  return data;
}

function postJSON(url, body) {
  return apiFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
}

const bcName = "luori_gallery_bridge";
let bc = null;
try { if (typeof BroadcastChannel !== "undefined") bc = new BroadcastChannel(bcName); } catch (e) { bc = null; }
let bridgeAlive = false;
let bridgeLastPong = 0;
const pendingAcks = new Map();

function setBridgeState(on) {
  bridgeAlive = on;
  const pill = $("bridgePill");
  pill.classList.remove("on", "off");
  if (on) {
    pill.classList.add("on");
    pill.textContent = "画布：已连接";
    pill.title = "已连接到 ComfyUI 画布标签页，可在画布一键新建提示词节点";
  } else {
    pill.classList.add("off");
    pill.textContent = "画布：未连接（将复制提示词）";
    pill.title = "未检测到开着的 ComfyUI 主标签页（或主页面还没刷新加载新版脚本）。新建提示词节点会自动改为复制提示词到剪贴板。";
  }
}

function handleBridgeMsg(data) {
  if (!data || typeof data !== "object") return;
  if (data.type === "luori_pong") {
    bridgeLastPong = Date.now();
    setBridgeState(true);
  } else if (data.type === "luori_ack" && data.reqId) {
    const fn = pendingAcks.get(data.reqId);
    if (fn) {
      pendingAcks.delete(data.reqId);
      fn(!!data.ok);
    }
  }
}

if (bc) {
  bc.addEventListener("message", (ev) => handleBridgeMsg(ev.data));
} else {
  window.addEventListener("storage", (ev) => {
    if (ev.key === "luori_gallery_res" && ev.newValue) {
      try { handleBridgeMsg(JSON.parse(ev.newValue)); } catch (e) { }
    }
  });
}

function bridgeSend(msg, timeoutMs = 1800) {
  return new Promise((resolve) => {
    const reqId = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const payload = Object.assign({}, msg, { reqId });
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      pendingAcks.delete(reqId);
      resolve(false);
    }, timeoutMs);
    pendingAcks.set(reqId, (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    });
    if (bc) {
      try { bc.postMessage(payload); return; } catch (e) { }
    }
    try { localStorage.setItem("luori_gallery_cmd", JSON.stringify(payload)); } catch (e) { resolve(false); }
  });
}

function pingBridge() {
  if (bc) {
    try { bc.postMessage({ type: "luori_ping" }); } catch (e) { }
  } else {
    try { localStorage.setItem("luori_gallery_cmd", JSON.stringify({ type: "luori_ping", reqId: "p" + Date.now() })); } catch (e) { }
  }
  setTimeout(() => {
    if (!bridgeLastPong || Date.now() - bridgeLastPong > 7000) setBridgeState(false);
  }, 1600);
}

setBridgeState(false);
pingBridge();
setInterval(pingBridge, 5000);

function applySettingsUI(st) {
  if (!st) return;
  state.settings = st;
  $("chkAutoCollect").checked = !!st.auto_collect;
  for (const b of document.querySelectorAll("#modeSeg button")) {
    b.classList.toggle("active", b.dataset.mode === st.mode);
  }
  const inTrash = st.use_trash !== false;
  for (const b of document.querySelectorAll('[data-act="trash_selected"]')) {
    b.textContent = inTrash ? "删除选中（进回收站）" : "直接删除选中（不进回收站）";
  }
  for (const b of document.querySelectorAll('[data-act="clear_staged"]')) {
    b.textContent = inTrash ? "清空暂存池（移入回收站）" : "清空暂存池（直接删除）";
  }
}

function renderCounts(d) {
  $("cntMain").textContent = d.counts.main;
  $("cntStaged").textContent = d.counts.staged;
  $("cntTrash").textContent = d.counts.trash;
  $("statText").textContent = "筛选出 " + d.total_filtered + " 张 · 落日图库占用 " + fmtBytes(d.bytes);
  applySettingsUI(d.settings);
}

function renderModelOptions(list) {
  const sig = JSON.stringify(list);
  if (sig === state.modelListSig) return;
  state.modelListSig = sig;
  const sel = $("selModel");
  const cur = state.model;
  sel.innerHTML = '<option value="">全部模型</option>' + list.map(([m, n]) =>
    `<option value="${esc(m)}">${esc(m)} (${n})</option>`).join("");
  sel.value = cur;
}

function renderCards() {
  const grid = $("grid");
  if (!state.items.length) {
    grid.innerHTML = "";
    $("emptyState").classList.remove("hidden");
    const tips = {
      main: "正式库还没有图片。开启右上角「自动收图」后跑一次图，或切到「暂存池」查看待挑选的图。",
      staged: "暂存池是空的。把顶部模式切到「先放暂存池」，新出的图会先到这里供你挑选。",
      trash: "回收站是空的。删除的词条会先放在这里，可以随时恢复。",
    };
    $("emptyState").textContent = tips[state.view] || "这里还没有图片";
    return;
  }
  $("emptyState").classList.add("hidden");
  grid.innerHTML = state.items.map((it) => {
    const chked = state.checked.has(it.id);
    const active = state.selectedId === it.id;
    const badges = [];
    if (it.n_images > 1) badges.push(`<span class="badge nimg">${it.n_images}图</span>`);
    if (state.view === "staged") badges.push(`<span class="badge staged-tag">待挑选</span>`);
    else if (it.stage_labels && it.stage_labels.length > 1) badges.push(`<span class="badge stg">${esc(it.stage_labels.join("/"))}</span>`);
    const modelTag = it.model_tag || "";
    const modelName = it.model_clean || (it.model ? it.model.split(/[\\/]/).pop() : (it.source || ""));
    const sizeTxt = it.w && it.h ? `${it.w}×${it.h}` : "";
    return `<div class="card ${active ? "active" : ""} ${chked ? "checked" : ""}" data-id="${esc(it.id)}">
      <div class="thumb-wrap ${modelTag ? "has-mtag" : ""}">
        ${it.thumb_url ? `<img loading="lazy" src="${esc(it.thumb_url)}" alt="">` : `<span style="color:#665b80">无缩略图</span>`}
        <button class="star-btn ${it.star ? "starred" : ""}" data-star="${esc(it.id)}" title="星标">${it.star ? "★" : "☆"}</button>
        ${modelTag ? `<span class="badge model-tag" title="${esc(it.model || modelTag)}">${esc(modelTag)}</span>` : ""}
        ${badges.join("")}
        <input type="checkbox" class="pick-chk" data-pick="${esc(it.id)}" ${chked ? "checked" : ""} title="勾选以便批量操作">
      </div>
      <div class="card-info">
        <div class="card-model">${esc(modelName)}</div>
        <div class="card-snippet">${esc(it.snippet || "（无提示词）")}</div>
        <div class="card-foot"><span>${esc(sizeTxt)}</span><span>${esc(String(it.created || "").slice(5, 16))}</span></div>
      </div>
    </div>`;
  }).join("");
  updateSelCount();
}

async function loadList(silent = false) {
  const params = new URLSearchParams({
    view: state.view, page: String(state.page), size: String(state.size),
    q: state.q, star: state.starOnly ? "1" : "0", dup: state.dupOnly ? "1" : "0",
    model: state.model, sort: state.sort,
  });
  try {
    const d = await apiFetch("/luori/api/list?" + params.toString());
    state.page = d.page;
    state.pages = d.pages;
    state.items = d.items;
    renderCounts(d);
    renderModelOptions(d.models || []);
    renderCards();
    $("pageInfo").textContent = `第 ${d.page} / ${d.pages} 页`;
    $("btnPrev").disabled = d.page <= 1;
    $("btnNext").disabled = d.page >= d.pages;
  } catch (e) {
    if (!silent) toast("读取落日图库失败：" + e.message);
  }
}

function updateSelCount() {
  $("selCount").textContent = "已选 " + state.checked.size + " 项";
  const pageIds = state.items.map((x) => x.id);
  const allIn = pageIds.length > 0 && pageIds.every((id) => state.checked.has(id));
  $("chkSelectPage").checked = allIn;
}

function switchView(view) {
  state.view = view;
  state.page = 1;
  state.checked.clear();
  for (const b of document.querySelectorAll(".navtab")) b.classList.toggle("active", b.dataset.view === view);
  $("batchMain").classList.toggle("hidden", view !== "main");
  $("batchStaged").classList.toggle("hidden", view !== "staged");
  $("batchTrash").classList.toggle("hidden", view !== "trash");
  loadList();
}

$("grid").addEventListener("click", async (e) => {
  const starBtn = e.target.closest("[data-star]");
  if (starBtn) {
    e.stopPropagation();
    const id = starBtn.dataset.star;
    const cur = state.items.find((x) => x.id === id);
    const next = cur ? !cur.star : true;
    try {
      await postJSON("/luori/api/star", { id, star: next });
      if (cur) { cur.star = next; renderCards(); }
      if (state.detail && state.detail.id === id) {
        state.detail.star = next;
        $("btnStar").textContent = next ? "★ 已加星标（点击取消）" : "☆ 加星标";
      }
      if (state.starOnly) loadList(true);
    } catch (err) { toast("星标失败：" + err.message); }
    return;
  }
  const pick = e.target.closest("[data-pick]");
  if (pick) {
    e.stopPropagation();
    const id = pick.dataset.pick;
    if (pick.checked) state.checked.add(id); else state.checked.delete(id);
    renderCards();
    return;
  }
  const card = e.target.closest(".card");
  if (card) {
    if (state.detailDirty && card.dataset.id !== state.selectedId && !confirm("当前详情有未保存的修改，切换卡片会丢弃这些修改。仍要切换吗？")) return;
    openDetail(card.dataset.id);
  }
});

$("chkSelectPage").addEventListener("change", (e) => {
  for (const it of state.items) {
    if (e.target.checked) state.checked.add(it.id); else state.checked.delete(it.id);
  }
  renderCards();
});

for (const b of document.querySelectorAll(".navtab")) {
  b.addEventListener("click", () => switchView(b.dataset.view));
}

let searchTimer = null;
$("inpSearch").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; loadList(); }, 280);
});
$("chkStarOnly").addEventListener("change", (e) => { state.starOnly = e.target.checked; state.page = 1; loadList(); });
$("chkDupOnly").addEventListener("change", (e) => { state.dupOnly = e.target.checked; state.page = 1; loadList(); });
$("selModel").addEventListener("change", (e) => { state.model = e.target.value; state.page = 1; loadList(); });
$("selSort").addEventListener("change", (e) => { state.sort = e.target.value; state.page = 1; loadList(); });
$("selSize").addEventListener("change", (e) => { state.size = Number(e.target.value) || 60; state.page = 1; loadList(); });
$("btnPrev").addEventListener("click", () => { if (state.page > 1) { state.page--; loadList(); } });
$("btnNext").addEventListener("click", () => { if (state.page < state.pages) { state.page++; loadList(); } });

function kvHTML(pairs) {
  return pairs.filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join("");
}

function shortModelName(v) {
  let s = String(v || "").replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || "";
  for (const ext of [".safetensors", ".ckpt", ".gguf", ".pth", ".pt", ".bin", ".pkl"]) {
    if (s.toLowerCase().endsWith(ext)) { s = s.slice(0, s.length - ext.length); break; }
  }
  return s;
}

function renderKvParams(stageOverride) {
  const d = state.detail;
  if (!d) return;
  const p = d.params || {};
  const st = stageOverride || {};
  const cover = d.images[0] || {};
  const rows = [
    ["model", shortModelName(p.model) || "", "模型"],
    ["size", p.size || (cover.w && cover.h ? cover.w + "x" + cover.h : ""), "尺寸参数"],
    ["seed", st.seed ?? p.seed ?? d.seed ?? "", "Seed"],
    ["steps", st.steps ?? p.steps ?? "", "Steps"],
    ["cfg", st.cfg ?? p.cfg ?? "", "CFG"],
    ["sampler", st.sampler ?? p.sampler ?? "", "采样器"],
    ["scheduler", st.scheduler ?? p.scheduler ?? "", "调度器"],
    ["denoise", st.denoise ?? p.denoise ?? "", "Denoise"],
  ];
  if (!state.editMode) {
    $("kvParams").innerHTML = kvHTML(rows.map(([key, val, label]) => [label, val]));
    return;
  }
  $("kvParams").innerHTML = rows.map(([key, val, label]) =>
    `<div class="kv kv-edit"><span class="k">${esc(key === "model" ? "模型（只写名字即可）" : label)}</span><input class="kv-inp" data-pkey="${key}" value="${esc(val)}" spellcheck="false"></div>`
  ).join("");
}

function renderLoraEditor(loraDetails) {
  const list = Array.isArray(loraDetails) ? loraDetails : [];
  $("loraList").innerHTML = "";
  if (!list.length) {
    $("loraList").innerHTML = `<div class="lora-empty">暂无 LoRA，点上方「＋ 添加 LoRA」手动填写名称和权重</div>`;
    return;
  }
  for (const l of list) appendLoraRow(l, false);
}

function appendLoraRow(l, mark = true) {
  const empty = $("loraList").querySelector(".lora-empty");
  if (empty) empty.remove();
  const row = document.createElement("div");
  row.className = "lora-edit-row";
  const sm = l.model_strength == null ? "" : l.model_strength;
  const sc = l.clip_strength == null ? sm : l.clip_strength;
  row.innerHTML = `<input data-lname type="text" placeholder="LoRA 名称 / 文件名" value="${esc(l.name || "")}" title="${esc(l.name || "")}">` +
    `<input data-lsm type="number" step="0.05" placeholder="模型" title="模型权重 strength_model" value="${esc(sm)}">` +
    `<input data-lsc type="number" step="0.05" placeholder="CLIP" title="CLIP 权重 strength_clip" value="${esc(sc)}">` +
    `<button type="button" class="l-del" title="移除这条 LoRA">✕</button>`;
  row.querySelector(".l-del").addEventListener("click", () => {
    row.remove();
    if (!$("loraList").querySelector(".lora-edit-row")) renderLoraEditor([]);
    markDetailDirty(true);
  });
  $("loraList").appendChild(row);
  if (mark) markDetailDirty(true);
}

function readLoraRows() {
  const out = [];
  for (const row of $("loraList").querySelectorAll(".lora-edit-row")) {
    const name = row.querySelector("[data-lname]").value.trim();
    if (!name) continue;
    out.push({
      name,
      model_strength: row.querySelector("[data-lsm]").value,
      clip_strength: row.querySelector("[data-lsc]").value,
    });
  }
  return out;
}

function detailLoraList(d) {
  const p = (d && d.params) || {};
  if (Array.isArray(p.lora_details) && p.lora_details.length) return p.lora_details;
  if (p.loras) return String(p.loras).split(",").map((n) => ({ name: n.trim() })).filter((x) => x.name);
  return Array.isArray(p.lora_details) ? p.lora_details : [];
}

function renderLoraView(loraDetails) {
  const list = Array.isArray(loraDetails) ? loraDetails : [];
  if (!list.length) {
    $("loraViewList").innerHTML = `<div class="lora-empty">未记录 LoRA（点右上角「✏️ 编辑」可手动添加）</div>`;
    return;
  }
  $("loraViewList").innerHTML = list.map((l) => {
    const sm = l.model_strength == null || l.model_strength === "" ? "-" : l.model_strength;
    const sc = l.clip_strength == null || l.clip_strength === "" ? sm : l.clip_strength;
    return `<div class="lora-item">${esc(l.name || "")}<span class="w">模型 ${esc(sm)} · CLIP ${esc(sc)}</span></div>`;
  }).join("");
}

function updateBadgeViewText() {
  const d = state.detail;
  if (!d) return;
  if (d.badge) $("dBadgeViewText").textContent = d.badge + "（自定义）";
  else if (d.model_tag) $("dBadgeViewText").textContent = d.model_tag + "（自动识别）";
  else $("dBadgeViewText").textContent = "未识别";
}

function applyDetailModeUI() {
  const on = !!state.editMode;
  for (const id of ["badgeEditBar", "paramsTitleEdit", "sSyncStagesWrap", "loraWrap", "promptPosTitleEdit", "promptNegTitleEdit", "btnSaveAll2", "editModeBar"]) {
    $(id).classList.toggle("hidden", !on);
  }
  for (const id of ["badgeViewBar", "paramsTitleView", "loraViewWrap", "promptPosTitleView", "promptNegTitleView", "btnEditDetail"]) {
    $(id).classList.toggle("hidden", on);
  }
  $("dPrompt").readOnly = !on;
  $("dNeg").readOnly = !on;
  if (!on) updateBadgeViewText();
}

function fillDetailEditors() {
  const d = state.detail;
  if (!d) return;
  const curImg = (d.images || []).find((im) => im.idx === state.curImgIdx);
  $("dBadgeInput").value = d.badge || "";
  highlightBadgeChips(d.badge || d.model_tag);
  $("dPrompt").value = d.prompt || "";
  $("dNeg").value = d.negative || "";
  renderKvParams(curImg ? (curImg.stage || {}) : {});
  renderLoraEditor(detailLoraList(d));
  renderLoraView(detailLoraList(d));
  updateBadgeViewText();
}

function setEditMode(on, opts = {}) {
  if (!state.detail) return false;
  if (on && state.editMode) return true;
  if (!on && !state.editMode) return true;
  if (!on && !opts.force && state.detailDirty && !confirm("当前有未保存的修改，退出编辑模式会丢弃这些修改。确定退出吗？")) {
    return false;
  }
  state.editMode = !!on;
  markDetailDirty(false);
  fillDetailEditors();
  applyDetailModeUI();
  return true;
}

function renderStageTable() {
  const st = (state.detail && state.detail.stages) || [];
  $("stagesWrap").classList.toggle("hidden", !st.length);
  if (st.length) {
    $("stageTable").innerHTML = "<tr><th>阶段</th><th>Seed</th><th>Steps</th><th>CFG</th><th>Denoise</th><th>起止步数</th></tr>" +
      st.map((s) => `<tr><td>${esc(s.label || "")}</td><td>${esc(s.seed ?? "-")}</td><td>${esc(s.steps ?? "-")}</td><td>${esc(s.cfg ?? "-")}</td><td>${esc(s.denoise ?? "-")}</td><td>${s.start != null || s.end != null ? esc((s.start ?? "") + "~" + (s.end ?? "")) : "-"}</td></tr>`).join("");
  }
}

function renderDetailImage(idx) {
  const d = state.detail;
  if (!d) return;
  if (!d.images.length) {
    $("dImg").removeAttribute("src");
    $("imgTabs").innerHTML = "";
    $("imgMeta").textContent = "";
    $("curStageWrap").classList.add("hidden");
    return;
  }
  const img = d.images[idx] || d.images[0];
  state.curImgIdx = img.idx;
  if (!state.detailDirty) renderKvParams(img.stage || {});
  $("dImg").src = img.url;
  $("btnDownload").href = img.url;
  $("imgMissing").classList.toggle("hidden", !!img.available);
  for (const b of $("imgTabs").children) {
    b.classList.toggle("active", Number(b.dataset.idx) === img.idx);
  }
  $("imgMeta").innerHTML = `文件：${esc(img.filename)} ${img.subfolder ? "(" + esc(img.subfolder) + ")" : ""}<br>` +
    `尺寸：${img.w && img.h ? esc(img.w + " × " + img.h) : "读取中"} · 大小：${fmtBytes(img.bytes)} · ` +
    (img.has_stored ? '<span style="color:#6ee7a8">已存落日图库副本</span>' : '<span style="color:#f5c469">引用原路径</span>');
  const st = img.stage || {};
  if (Object.keys(st).length) {
    $("curStageWrap").classList.remove("hidden");
    $("curStageTitle").textContent = `当前图对应采样阶段（${img.tab}${img.label ? " · " + img.label : ""}）`;
    $("kvCurStage").innerHTML = kvHTML([
      ["阶段", st.label || ""], ["采样节点号", st.node || ""],
      ["起始步数", st.start], ["结束步数", st.end],
    ]);
  } else {
    $("curStageWrap").classList.add("hidden");
  }
}

async function openDetail(id) {
  state.selectedId = id;
  renderCards();
  try {
    const d = await apiFetch("/luori/api/detail?id=" + encodeURIComponent(id));
    if (state.selectedId !== id) return;
    state.detail = d;
    state.curImgIdx = 0;
    state.editMode = false;
    markDetailDirty(false);
    $("detailEmpty").classList.add("hidden");
    $("detailBody").classList.remove("hidden");
    $("dTitle").textContent = "#" + String(d.id).slice(-10);
    $("dSub").textContent = detailSubText(d);
    $("btnLoadWf").title = d.has_workflow ? "已检测到图内工作流。点击载入当前画布（会替换当前画布节点，重要画布请先另存）" : "这张图暂未检测到内嵌工作流（点击会提示未查到图内工作流）";
    $("btnStar").textContent = d.star ? "★ 已加星标（点击取消）" : "☆ 加星标";
    applyDetailModeUI();
    fillDetailEditors();
    const tabs = $("imgTabs");
    tabs.innerHTML = "";
    d.images.forEach((im) => {
      const b = document.createElement("button");
      b.className = "img-tab";
      b.dataset.idx = im.idx;
      b.textContent = im.tab + (im.label && im.tab !== im.label + "图" ? `(${im.label})` : "");
      b.addEventListener("click", () => renderDetailImage(im.idx));
      tabs.appendChild(b);
    });
    renderStageTable();
    renderDetailImage(0);
  } catch (e) {
    toast("读取详情失败：" + e.message);
  }
}

$("detailBody").addEventListener("input", (e) => {
  const t = e.target;
  if (t && state.editMode && (t.classList.contains("kv-inp") || t.classList.contains("prompt-box") || t.closest(".lora-edit-row") || t.id === "dBadgeInput")) {
    if (t.id === "dBadgeInput") highlightBadgeChips(t.value);
    markDetailDirty(true);
  }
});

$("btnAddLora").addEventListener("click", () => {
  appendLoraRow({ name: "", model_strength: 1, clip_strength: 1 });
});

$("btnEditDetail").addEventListener("click", () => setEditMode(true));
$("btnCancelEdit").addEventListener("click", () => setEditMode(false));

$("btnCloseDetail").addEventListener("click", () => {
  if (state.detailDirty && !confirm("当前详情有未保存的修改，关闭会丢弃这些修改。仍要关闭吗？")) return;
  state.detail = null;
  state.selectedId = null;
  state.editMode = false;
  markDetailDirty(false);
  $("detailBody").classList.add("hidden");
  $("detailEmpty").classList.remove("hidden");
  renderCards();
});

$("btnStar").addEventListener("click", async () => {
  const d = state.detail;
  if (!d) return;
  const next = !d.star;
  try {
    await postJSON("/luori/api/star", { id: d.id, star: next });
    d.star = next;
    $("btnStar").textContent = next ? "★ 已加星标（点击取消）" : "☆ 加星标";
    const row = state.items.find((x) => x.id === d.id);
    if (row) row.star = next;
    renderCards();
  } catch (e) { toast("操作失败：" + e.message); }
});

async function copyText(text, label) {
  if (!text) { toast("没有可复制的" + label); return; }
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制" + label);
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("已复制" + label); } catch (err) { toast("复制失败，请手动选中复制"); }
    document.body.removeChild(ta);
  }
}

$("btnCopyPos").addEventListener("click", () => state.detail && copyText($("dPrompt").value, "正面提示词"));
$("btnCopyNeg").addEventListener("click", () => state.detail && copyText($("dNeg").value, "负面提示词"));

function detailSubText(d) {
  return `${d.created || ""} · 来源：${d.source || "未知"}${d.model_tag ? " · 角标 " + d.model_tag : ""}${d.has_workflow ? " · 含工作流" : " · 无内嵌工作流"}${d.trashed ? " · 在回收站" : ""}`;
}

function stageBadgeValue(val) {
  if (!state.detail || !state.editMode) return;
  const clean = String(val || "").replace(/\s+/g, "").slice(0, 16);
  $("dBadgeInput").value = clean;
  highlightBadgeChips(clean);
  markDetailDirty(true);
}

$("btnBadgeClear").addEventListener("click", () => stageBadgeValue(""));
$("badgeChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-qbadge]");
  if (b) stageBadgeValue(b.dataset.qbadge);
});
$("dBadgeInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); $("dBadgeInput").blur(); }
});

async function saveDetailAll() {
  const d = state.detail;
  if (!d || !state.editMode) return;
  const params = {};
  for (const inp of $("kvParams").querySelectorAll("[data-pkey]")) {
    params[inp.dataset.pkey] = inp.value;
  }
  const payload = {
    id: d.id,
    prompt: $("dPrompt").value,
    negative: $("dNeg").value,
    badge: $("dBadgeInput").value.trim(),
    params,
    lora_details: readLoraRows(),
    sync_stages: $("sSyncStages").checked,
  };
  try {
    const r = await postJSON("/luori/api/update", payload);
    state.detail = Object.assign({}, d, r);
    state.detail.badge = payload.badge;
    markDetailDirty(false);
    state.editMode = false;
    fillDetailEditors();
    applyDetailModeUI();
    renderStageTable();
    renderDetailImage(state.curImgIdx);
    $("dSub").textContent = detailSubText(state.detail);
    const it = state.items.find((x) => x.id === d.id);
    if (it) {
      it.prompt = state.detail.prompt || "";
      it.snippet = (state.detail.prompt || "").slice(0, 220);
      it.model = (state.detail.params || {}).model || "";
      it.model_clean = state.detail.model_clean || "";
      it.model_tag = state.detail.model_tag || "";
      it.badge = state.detail.badge || "";
    }
    renderCards();
    toast("已保存全部修改（正面词 / 负面词 / 参数 / LoRA / 角标）");
  } catch (e) {
    toast("保存失败：" + e.message);
  }
}
$("btnSaveAll1").addEventListener("click", saveDetailAll);
$("btnSaveAll2").addEventListener("click", saveDetailAll);

function downloadText(name, content) {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

$("btnLoadWf").addEventListener("click", async () => {
  const d = state.detail;
  if (!d) return;
  toast("正在读取图内工作流…", 1500);
  try {
    const res = await apiFetch(`/luori/api/workflow?id=${encodeURIComponent(d.id)}&idx=${state.curImgIdx}`);
    const wf = res && res.workflow;
    const valid = wf && typeof wf === "object" && !Array.isArray(wf) && (Array.isArray(wf.nodes) || typeof wf.nodes === "object" || wf.version || wf.links);
    if (!valid) {
      toast("未查到图内工作流", 3800);
      return;
    }
    const ok = await bridgeSend({ type: "luori_load_workflow", workflow: wf }, 2500);
    if (ok) {
      toast("已把图内工作流恢复到 ComfyUI 画布，切回画布标签页即可看到", 4500);
    } else {
      downloadText(`luori_workflow_${d.id}.json`, JSON.stringify(wf, null, 2));
      toast("图内已读出工作流，但未连上画布标签页，已下载 JSON（直接拖进画布即可恢复）", 6000);
    }
  } catch (e) {
    toast("读取工作流失败：" + e.message);
  }
});

$("btnToNode").addEventListener("click", async () => {
  const d = state.detail;
  if (!d) return;
  const text = $("dPrompt").value;
  if (!text.trim()) { toast("正面提示词为空"); return; }
  const ok = await bridgeSend({ type: "luori_add_text_node", text }, 2000);
  if (ok) {
    toast("已在 ComfyUI 画布新建一个 CLIPTextEncode 提示词节点并填入正面词");
  } else {
    await copyText(text, "正面提示词");
    toast("未连上画布标签页，已把正面提示词复制到剪贴板");
  }
});

$("btnOpenFolder").addEventListener("click", async () => {
  if (!state.detail) return;
  try {
    await postJSON("/luori/api/open_folder", { id: state.detail.id, idx: state.curImgIdx });
  } catch (e) { toast("打开文件夹失败：" + e.message); }
});

$("btnOpenOutput").addEventListener("click", async () => {
  try {
    await postJSON("/luori/api/open_output", {});
  } catch (e) { toast("打开 output 失败：" + e.message); }
});

$("chkAutoCollect").addEventListener("change", async (e) => {
  try {
    const r = await postJSON("/luori/api/settings", { auto_collect: e.target.checked });
    applySettingsUI(r.settings);
    toast(e.target.checked ? "已开启后端自动收图：跑完图会自动进落日图库" : "已关闭后端自动收图");
  } catch (err) { toast("设置失败：" + err.message); }
});

for (const b of document.querySelectorAll("#modeSeg button")) {
  b.addEventListener("click", async () => {
    const mode = b.dataset.mode;
    try {
      const r = await postJSON("/luori/api/settings", { mode });
      applySettingsUI(r.settings);
      toast(mode === "staged" ? "已切换：之后新出的图先放【暂存池】，挑中的再入库" : "已切换：之后新出的图直接进【正式库】");
    } catch (err) { toast("设置失败：" + err.message); }
  });
}

$("btnSettings").addEventListener("click", () => {
  const st = state.settings || {};
  $("sAutoCollect").checked = !!st.auto_collect;
  $("sMode").value = st.mode || "auto";
  $("sLimit").value = st.limit == null ? 10000 : st.limit;
  $("sCopyOrig").checked = st.copy_original !== false;
  $("sIncludePreview").checked = !!st.include_preview;
  $("sUseTrash").checked = st.use_trash !== false;
  $("sDeleteOutput").checked = !!st.delete_output;
  $("modalSettings").classList.remove("hidden");
});

$("btnSaveSettings").addEventListener("click", async () => {
  const patch = {
    auto_collect: $("sAutoCollect").checked,
    mode: $("sMode").value,
    limit: Math.max(0, parseInt($("sLimit").value || "0", 10) || 0),
    copy_original: $("sCopyOrig").checked,
    include_preview: $("sIncludePreview").checked,
    use_trash: $("sUseTrash").checked,
    delete_output: $("sDeleteOutput").checked,
  };
  try {
    const r = await postJSON("/luori/api/settings", patch);
    applySettingsUI(r.settings);
    $("modalSettings").classList.add("hidden");
    toast("设置已保存");
    loadList(true);
  } catch (e) { toast("保存设置失败：" + e.message); }
});

$("btnManualAdd").addEventListener("click", () => $("modalManual").classList.remove("hidden"));
$("btnDoManual").addEventListener("click", async () => {
  const f = $("mFile").files && $("mFile").files[0];
  const text = $("mPrompt").value.trim();
  if (!f) { toast("请先选择一张图片"); return; }
  if (!text) { toast("请填写提示词"); return; }
  const fd = new FormData();
  fd.append("image", f);
  fd.append("prompt", text);
  fd.append("badge", $("mBadge").value.trim());
  try {
    await apiFetch("/luori/k2/gallery/manual", { method: "POST", body: fd });
    $("modalManual").classList.add("hidden");
    $("mPrompt").value = "";
    $("mFile").value = "";
    $("mBadge").value = "";
    toast("已手动添加到正式库");
    if (state.view !== "main") switchView("main"); else loadList();
  } catch (e) { toast("添加失败：" + e.message); }
});

for (const b of document.querySelectorAll("[data-close]")) {
  b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden"));
}

$("batchBar").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  const ids = Array.from(state.checked);
  try {
    if (act === "trash_selected") {
      if (!ids.length) { toast("请先勾选要删除的词条"); return; }
      const st = state.settings || {};
      if (st.use_trash === false) {
        const extra = st.delete_output
          ? "\n\n【警告】你还开启了「清理 output 原图」：本次会把未被其他卡引用的 output 原图一并永久删除！"
          : "\n（不会动 output 里的原图。）";
        if (!confirm(`回收站已关闭，确定直接彻底删除选中的 ${ids.length} 个词条吗？\n将删除库内副本且不可恢复。${extra}`)) return;
      }
      const r = await postJSON("/luori/api/trash", { ids });
      if (r.trashed) {
        toast(`已把 ${r.moved} 个词条移入回收站（可随时恢复）${r.output_moved ? `，其中 ${r.output_moved} 张 output 原图也已移入隔离区` : ""}`, 4200);
      } else {
        toast(`已直接删除 ${r.purged} 个词条${r.output_deleted ? `（含 ${r.output_deleted} 张 output 原图）` : ""}，未进回收站`, 4200);
      }
      state.checked.clear();
      if (state.detail && ids.includes(state.detail.id)) $("btnCloseDetail").click();
      loadList();
    } else if (act === "export_selected") {
      const chosen = state.items.filter((x) => ids.includes(x.id));
      const src = chosen.length ? chosen : state.items;
      const lines = src.map((x) => String(x.prompt || "").replace(/\n/g, " ").trim()).filter(Boolean);
      if (!lines.length) { toast("当前列表没有可导出的提示词"); return; }
      const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "luori_prompts.txt";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast("已导出提示词 txt");
    } else if (act === "stage_in_selected") {
      if (!ids.length) { toast("请先勾选要入库的图"); return; }
      const r = await postJSON("/luori/api/stage_in", { ids });
      state.checked.clear();
      toast(`已正式入库 ${r.moved} 张`);
      loadList();
    } else if (act === "stage_in_all") {
      const r = await postJSON("/luori/api/stage_in", { all: true });
      state.checked.clear();
      toast(`暂存池已全部入库（${r.moved} 张）`);
      loadList();
    } else if (act === "clear_staged") {
      const st = state.settings || {};
      const msg = st.use_trash === false
        ? "回收站已关闭，确定直接删除暂存池里的全部图片吗？（不可恢复，不动 output 原图）"
        : `确定把暂存池里的全部图片移入回收站吗？（之后还能从回收站恢复）${st.delete_output ? "\n已开启清理 output 原图：对应原图也会一并移入隔离区。" : ""}`;
      if (!confirm(msg)) return;
      const r = await postJSON("/luori/api/trash", { all_staged: true });
      state.checked.clear();
      toast(r.trashed ? "暂存池已清空（图片在回收站里可恢复）" : `暂存池已清空并直接删除 ${r.purged} 项`);
      loadList();
    } else if (act === "restore_selected") {
      if (!ids.length) { toast("请先勾选要恢复的词条"); return; }
      const r = await postJSON("/luori/api/trash/restore", { ids });
      state.checked.clear();
      toast(`已恢复到落日图库${r.output_restored ? `，并还原了 ${r.output_restored} 张 output 原图` : ""}`);
      loadList();
    } else if (act === "restore_all") {
      const r = await postJSON("/luori/api/trash/restore", { all: true });
      state.checked.clear();
      toast(`回收站已全部恢复${r.output_restored ? `，并还原了 ${r.output_restored} 张 output 原图` : ""}`);
      loadList();
    } else if (act === "purge_selected") {
      if (!ids.length) { toast("请先勾选要彻底删除的词条"); return; }
      if (!confirm(`确定彻底删除回收站中选中的 ${ids.length} 个词条吗？\n会永久删除它们的库内副本及已移入回收站隔离区的 output 原图（不会动 output 目录里现存的其他文件），且不可撤销。`)) return;
      await postJSON("/luori/api/trash/empty", { ids });
      state.checked.clear();
      toast("已彻底删除选中词条的库内副本");
      loadList();
    } else if (act === "empty_trash") {
      if (!confirm("确定清空整个回收站吗？\n会永久删除回收站内所有词条的库内副本及已移入隔离区的 output 原图（不会动 output 目录里现存的其他文件），且不可撤销。")) return;
      await postJSON("/luori/api/trash/empty", { all: true });
      state.checked.clear();
      toast("回收站已清空");
      loadList();
    }
  } catch (err) {
    toast("操作失败：" + err.message);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("modalSettings").classList.add("hidden");
    $("modalManual").classList.add("hidden");
    if (state.editMode) setEditMode(false);
  }
});

initBadgePicker();
loadList().then(() => {
  const m = location.hash.match(/item=([^&]+)/);
  if (m) openDetail(decodeURIComponent(m[1]));
});
setInterval(() => {
  if (document.hidden) return;
  if (document.activeElement === $("inpSearch")) return;
  if (!$("modalSettings").classList.contains("hidden") || !$("modalManual").classList.contains("hidden")) return;
  loadList(true);
}, 12000);
