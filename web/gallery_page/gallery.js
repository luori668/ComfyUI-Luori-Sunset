const $ = (id) => document.getElementById(id);
const state = {
  view: "main",
  page: 1,
  pages: 1,
  size: 60,
  q: "",
  starOnly: false,
  dupOnly: false,
  nsfwFilter: "",
  model: "",
  sort: "new",
  settings: null,
  selectedId: null,
  detail: null,
  detailDirty: false,
  editMode: false,
  curImgIdx: 0,
  detailUnblur: false,
  unblurIds: new Set(),
  checked: new Set(),
  batchMode: false,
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
function positionToast(el) {
  const pager = document.querySelector(".pager");
  if (pager) {
    const r = pager.getBoundingClientRect();
    if (r.width > 0) {
      el.style.left = Math.round(r.left + r.width / 2) + "px";
      el.style.bottom = Math.max(12, Math.round(window.innerHeight - r.top + 12)) + "px";
      return;
    }
  }
  el.style.left = "50%";
  el.style.bottom = "72px";
}

function toast(msg, ms = 3200) {
  const el = $("toast");
  el.textContent = msg;
  positionToast(el);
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
  $("chkNsfwBlur").checked = !!st.nsfw_blur;
  for (const b of document.querySelectorAll("#modeSeg button")) {
    b.classList.toggle("active", b.dataset.mode === st.mode);
  }
  const inTrash = st.use_trash !== false;
  for (const b of document.querySelectorAll('[data-act="clear_staged"]')) {
    b.textContent = inTrash ? "清空暂存池（移入回收站）" : "清空暂存池（直接删除）";
  }
  updateBatchButtons();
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
    `<option value="${esc(m)}" title="${esc(shortModelName(m) || m)}">${esc(shortModelName(m) || m)} (${n})</option>`).join("");
  sel.value = cur;
}

function isGlobalNsfwBlurOn() {
  return !!(state.settings && state.settings.nsfw_blur);
}

function isItemBlurred(it) {
  return !!(it && it.nsfw && isGlobalNsfwBlurOn() && !state.unblurIds.has(it.id));
}

function detailIsBlurred() {
  return !!(state.detail && state.detail.nsfw && isGlobalNsfwBlurOn() && !state.detailUnblur);
}

function applyDetailBlur() {
  const on = detailIsBlurred();
  $("viewer").classList.toggle("nsfw-blurred", on);
  $("viewerBlurTip").classList.toggle("hidden", !on);
  $("btnDetailUnblur").classList.toggle("hidden", !(state.detail && state.detail.nsfw && isGlobalNsfwBlurOn()));
  $("btnDetailUnblur").textContent = state.detailUnblur ? "恢复模糊遮挡" : "临时查看清晰原图（刷新或切换后恢复模糊）";
  if (state.detail) {
    $("btnToggleNsfw").textContent = state.detail.nsfw ? "取消 NSFW 标记" : "标记为 NSFW";
    $("btnToggleNsfw").classList.toggle("nsfw-on", !!state.detail.nsfw);
  }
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
    const modelName = it.model_clean || (it.model ? shortModelName(it.model) : (it.source || ""));
    const sizeTxt = it.w && it.h ? `${it.w}×${it.h}` : "";
    const blurred = isItemBlurred(it);
    const tagHtml = modelTag
      ? `<span class="badge model-tag" title="${esc(it.model || modelTag)}">${esc(modelTag)}</span>`
      : `<span class="badge model-tag manual-model-tag" title="未识别到模型角标：手动添加的图可在添加时或详情编辑里指定 K2 / MI">手动</span>`;
    const nsfwTag = it.nsfw && !blurred ? `<span class="badge nsfw-mini">NSFW</span>` : "";
    const eyeSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
    const eyeBtn = it.nsfw && isGlobalNsfwBlurOn() ? `<button type="button" class="eye-btn" data-unblur="${esc(it.id)}" title="${blurred ? "临时查看清晰缩略图（刷新页面恢复模糊）" : "恢复模糊遮挡"}">${eyeSvg}</button>` : "";
    return `<div class="card ${active ? "active" : ""} ${chked ? "checked" : ""} ${state.batchMode ? "batch-on" : ""}" data-id="${esc(it.id)}">
      <div class="thumb-wrap ${modelTag ? "has-mtag" : ""} ${blurred ? "nsfw-blurred" : ""}">
        ${it.thumb_url ? `<img loading="lazy" draggable="false" src="${esc(it.thumb_url)}" alt="">` : `<span style="color:#665b80">无缩略图</span>`}
        <button class="star-btn ${it.star ? "starred" : ""}" data-star="${esc(it.id)}" title="星标">${it.star ? "★" : "☆"}</button>
        ${tagHtml}
        ${nsfwTag}
        ${eyeBtn}
        ${badges.join("")}
        ${state.batchMode ? `<input type="checkbox" class="pick-chk" data-pick="${esc(it.id)}" ${chked ? "checked" : ""} title="勾选以便批量操作">` : ""}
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
    nsfw_filter: state.nsfwFilter,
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
  updateBatchButtons();
}

function updateBatchButtons() {
  const n = state.checked.size;
  const useTrash = !state.settings || state.settings.use_trash !== false;
  const inTrashView = state.view === "trash";
  for (const b of document.querySelectorAll('[data-act="trash_selected"]')) {
    b.textContent = useTrash ? `删除选中 (${n})（进回收站）` : `直接删除选中 (${n})`;
    b.disabled = n === 0;
    b.classList.toggle("hidden", inTrashView);
  }
  for (const b of document.querySelectorAll('[data-act="purge_selected"]')) {
    b.textContent = `彻底删除选中 (${n})`;
    b.disabled = n === 0;
    b.classList.toggle("hidden", !inTrashView);
  }
  for (const act of ["export_selected", "stage_in_selected", "restore_selected"]) {
    for (const b of document.querySelectorAll(`[data-act="${act}"]`)) {
      b.disabled = n === 0;
    }
  }
}

function setBatchMode(on) {
  state.batchMode = !!on;
  state.checked.clear();
  thumbClickTrack.id = null;
  thumbClickTrack.at = 0;
  $("batchIdleBar").classList.toggle("hidden", state.batchMode);
  $("batchActiveBar").classList.toggle("hidden", !state.batchMode);
  renderCards();
  updateSelCount();
}

$("btnEnterBatch").addEventListener("click", () => setBatchMode(true));
$("btnExitBatch").addEventListener("click", () => setBatchMode(false));

function switchView(view) {
  state.view = view;
  state.page = 1;
  setBatchMode(false);
  for (const b of document.querySelectorAll(".navtab")) b.classList.toggle("active", b.dataset.view === view);
  $("batchMain").classList.toggle("hidden", view !== "main");
  $("batchStaged").classList.toggle("hidden", view !== "staged");
  $("batchTrash").classList.toggle("hidden", view !== "trash");
  $("idleStaged").classList.toggle("hidden", view !== "staged");
  $("idleTrash").classList.toggle("hidden", view !== "trash");
  updateBatchButtons();
  loadList();
}

const thumbClickTrack = { id: null, at: 0, prevChecked: false };

$("grid").addEventListener("click", async (e) => {
  const eyeBtn = e.target.closest("[data-unblur]");
  if (eyeBtn) {
    e.stopPropagation();
    e.preventDefault();
    const uid = eyeBtn.dataset.unblur;
    if (state.unblurIds.has(uid)) state.unblurIds.delete(uid); else state.unblurIds.add(uid);
    if (state.detail && state.detail.id === uid) {
      state.detailUnblur = state.unblurIds.has(uid);
      applyDetailBlur();
    }
    renderCards();
    return;
  }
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
    if (state.batchMode) {
      const bid = card.dataset.id;
      const now = Date.now();
      const inPic = !e.target.closest("button,input,.badge");
      const wasChecked = state.checked.has(bid);
      const isDbl = inPic && thumbClickTrack.id === bid && now - thumbClickTrack.at < 350;
      if (isDbl) {
        thumbClickTrack.id = null;
        thumbClickTrack.at = 0;
        if (thumbClickTrack.prevChecked) state.checked.add(bid); else state.checked.delete(bid);
        e.preventDefault();
        renderCards();
        openLightboxForId(bid, 0);
        return;
      }
      thumbClickTrack.id = inPic ? bid : null;
      thumbClickTrack.at = inPic ? now : 0;
      thumbClickTrack.prevChecked = wasChecked;
      if (wasChecked) state.checked.delete(bid); else state.checked.add(bid);
      renderCards();
      return;
    }
    const id = card.dataset.id;
    const now = Date.now();
    const inThumb = !e.target.closest("button,input,.badge");
    const isThumbDbl = inThumb && thumbClickTrack.id === id && now - thumbClickTrack.at < 350;
    thumbClickTrack.id = inThumb ? id : null;
    thumbClickTrack.at = isThumbDbl ? 0 : now;
    if (isThumbDbl) {
      e.preventDefault();
      openLightboxForId(id, 0);
      return;
    }
    if (state.detailDirty && id !== state.selectedId && !confirm("当前详情有未保存的修改，切换卡片会丢弃这些修改。仍要切换吗？")) {
      thumbClickTrack.id = null;
      thumbClickTrack.at = 0;
      return;
    }
    openDetail(id);
  }
});

$("grid").addEventListener("contextmenu", (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  e.preventDefault();
  showCardCtxMenu(card.dataset.id, e.clientX, e.clientY);
});

$("viewer").addEventListener("contextmenu", (e) => {
  if (!state.detail) return;
  e.preventDefault();
  showCardCtxMenu(state.detail.id, e.clientX, e.clientY);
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
$("selNsfwFilter").addEventListener("change", (e) => { state.nsfwFilter = e.target.value; state.page = 1; loadList(); });
$("chkNsfwBlur").addEventListener("change", async (e) => {
  try {
    const r = await postJSON("/luori/api/settings", { nsfw_blur: e.target.checked });
    applySettingsUI(r.settings);
    renderCards();
    applyDetailBlur();
    toast(e.target.checked ? "已开启模糊 NSFW：带 NSFW 标记的图会自动打码" : "已关闭模糊 NSFW：所有图片正常显示");
  } catch (err) {
    e.target.checked = !e.target.checked;
    toast("设置模糊开关失败：" + err.message);
  }
});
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
  $("btnDownload").dataset.url = img.url;
  applyDetailBlur();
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
    if (state.selectedId !== id) return false;
    state.detail = d;
    state.curImgIdx = 0;
    state.detailUnblur = state.unblurIds.has(d.id);
    state.editMode = false;
    applyDetailBlur();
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
    return true;
  } catch (e) {
    toast("读取详情失败：" + e.message);
    return false;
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
$("btnDownload").addEventListener("click", () => {
  if (state.detail) openLightboxForDetail(state.detail, state.curImgIdx);
});
$("dImg").addEventListener("dblclick", (e) => {
  e.preventDefault();
  if (state.detail) openLightboxForDetail(state.detail, state.curImgIdx);
});

function detailSubText(d) {
  return `${d.created || ""} · 来源：${d.source || "未知"}${d.model_tag ? " · 角标 " + d.model_tag : ""}${d.has_workflow ? " · 含工作流" : " · 无内嵌工作流"}${d.nsfw ? " · NSFW" : ""}${d.trashed ? " · 在回收站" : ""}`;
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

$("btnOpenGalleryDir").addEventListener("click", async () => {
  try {
    const r = await postJSON("/luori/api/open_dir", { target: "root" });
    toast("已打开图库目录：" + (r.path || ""));
  } catch (e) { toast("打开图库目录失败：" + e.message); }
});
$("btnGalleryDirArrow").addEventListener("click", (e) => {
  e.stopPropagation();
  $("galleryDirMenu").classList.toggle("hidden");
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".dir-menu-wrap")) $("galleryDirMenu").classList.add("hidden");
});
for (const b of document.querySelectorAll("#galleryDirMenu [data-dir]")) {
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    $("galleryDirMenu").classList.add("hidden");
    try {
      const r = await postJSON("/luori/api/open_dir", { target: b.dataset.dir });
      toast("已打开：" + (r.path || ""));
    } catch (err) { toast("打开目录失败：" + err.message); }
  });
}

$("btnToggleNsfw").addEventListener("click", async () => {
  const d = state.detail;
  if (!d) return;
  const next = !d.nsfw;
  try {
    await postJSON("/luori/api/nsfw", { id: d.id, nsfw: next });
    d.nsfw = next;
    if (next) { state.detailUnblur = false; state.unblurIds.delete(d.id); }
    const it = state.items.find((x) => x.id === d.id);
    if (it) it.nsfw = next;
    applyDetailBlur();
    renderCards();
    $("dSub").textContent = detailSubText(d);
    toast(next ? "已标记为 NSFW（开启「模糊 NSFW」时会被打码）" : "已取消 NSFW 标记");
  } catch (e) { toast("设置 NSFW 失败：" + e.message); }
});

$("btnDetectNsfw").addEventListener("click", async () => {
  const d = state.detail;
  if (!d) return;
  const btn = $("btnDetectNsfw");
  if (btn.disabled) return;
  btn.disabled = true;
  const oldTxt = btn.textContent;
  btn.textContent = "AI 识别中…";
  nsfwMon.inFlight++;
  kickNsfwMonitor();
  const slowTip = setTimeout(() => { if (btn.disabled && btn.textContent === "AI 识别中…") btn.textContent = "准备模型中…"; }, 2500);
  try {
    const r = await postJSON("/luori/api/detect_nsfw", { id: d.id });
    if (!state.detail || state.detail.id !== d.id) return;
    d.nsfw = !!r.nsfw;
    d.nsfw_score = r.score;
    if (d.nsfw) { state.detailUnblur = false; state.unblurIds.delete(d.id); }
    const it = state.items.find((x) => x.id === d.id);
    if (it) { it.nsfw = d.nsfw; it.nsfw_score = r.score; }
    applyDetailBlur();
    renderCards();
    $("dSub").textContent = detailSubText(d);
    const pct = (Number(r.score || 0) * 100).toFixed(1) + "%";
    toast(d.nsfw ? `AI 判定为 NSFW（把握 ${pct}），已自动打标` : `AI 判定为正常图（安全 ${pct}），未标 NSFW`, 4200);
  } catch (e) {
    toast("AI 识别失败：" + e.message, 6000);
  } finally {
    clearTimeout(slowTip);
    nsfwMon.inFlight = Math.max(0, nsfwMon.inFlight - 1);
    btn.disabled = false;
    btn.textContent = oldTxt;
    kickNsfwMonitor();
  }
});

$("btnDetailUnblur").addEventListener("click", () => {
  if (!state.detail) return;
  state.detailUnblur = !state.detailUnblur;
  if (state.detailUnblur) state.unblurIds.add(state.detail.id); else state.unblurIds.delete(state.detail.id);
  applyDetailBlur();
  renderCards();
});

$("btnRescanMeta").addEventListener("click", async () => {
  const d = state.detail;
  if (!d) return;
  if (state.detailDirty && !confirm("重新扫描会用图内元数据覆盖提示词与参数，当前未保存的修改会丢弃。继续扫描吗？")) return;
  const btn = $("btnRescanMeta");
  btn.disabled = true;
  const oldTxt = btn.textContent;
  btn.textContent = "扫描中…";
  try {
    const r = await postJSON("/luori/api/rescan", { id: d.id, idx: state.curImgIdx });
    if (!r.found) {
      toast("未找到元数据，请自行添加（可点右上角「✏️ 编辑」手动填写）", 5000);
      return;
    }
    const keepEdit = state.editMode;
    state.detail = r.detail;
    state.editMode = keepEdit;
    state.detailUnblur = false;
    markDetailDirty(false);
    fillDetailEditors();
    applyDetailModeUI();
    renderStageTable();
    renderDetailImage(state.curImgIdx);
    $("btnLoadWf").title = state.detail.has_workflow ? "已检测到图内工作流。点击载入当前画布" : "这张图暂未检测到内嵌工作流";
    $("dSub").textContent = detailSubText(state.detail);
    await loadList(true);
    const srcLabel = r.meta && r.meta.source_type === "a1111" ? "WebUI/A1111 参数" : (r.meta && r.meta.source_type === "comfy" ? "ComfyUI 工作流/参数" : "图内元数据");
    toast(`重新扫描完成：已录入${srcLabel}${state.detail.has_workflow ? "（含工作流，可恢复）" : ""}`, 4200);
  } catch (e) {
    toast("重新扫描失败：" + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = oldTxt;
  }
});

function closeDetailAfterPurge() {
  state.detail = null;
  state.selectedId = null;
  state.editMode = false;
  markDetailDirty(false);
  $("detailBody").classList.add("hidden");
  $("detailEmpty").classList.remove("hidden");
}

$("btnPurgeDetail").addEventListener("click", () => {
  const d = state.detail;
  if (!d) return;
  const mask = document.createElement("div");
  mask.className = "modal-mask";
  mask.id = "modalPurge";
  mask.innerHTML = `<div class="modal" style="width:470px">
    <div class="modal-title" style="color:#ff6b8b">彻底删除这条链路（不可恢复）</div>
    <div style="line-height:1.8;color:#e8e0f5;font-size:12px;margin-bottom:10px">
      将永久删除编号 <b>#${esc(String(d.id).slice(-10))}</b> 的全部数据：<br>
      · 图库记录（提示词、参数、LoRA、内嵌工作流索引）<br>
      · 图库目录里的图片副本（uploads）与缩略图（thumbs）及附带元数据文件
    </div>
    <label class="row-line" style="background:#2a1420;border:1px solid #7e314b;border-radius:8px;padding:10px">
      <input type="checkbox" id="pDelOutput" checked>
      <span><b class="warn-text">同时永久删除 output 里的原图文件</b><br><small style="color:#c9a3b0">仅限这张图自身的正式 output 原图；若被其他卡片共用会自动保留。不勾则只删图库数据，保留 output 原图。</small></span>
    </label>
    <div class="modal-foot">
      <button class="btn" type="button" id="pConfirmNo">取消</button>
      <button class="btn danger-solid" type="button" id="pConfirmYes">确认永久删除</button>
    </div>
  </div>`;
  document.body.appendChild(mask);
  $("pConfirmNo").addEventListener("click", () => mask.remove());
  $("pConfirmYes").addEventListener("click", async () => {
    const delOut = $("pDelOutput").checked;
    $("pConfirmYes").disabled = true;
    try {
      const r = await postJSON("/luori/api/purge", { id: d.id, delete_output: delOut });
      mask.remove();
      closeDetailAfterPurge();
      await loadList(true);
      renderCards();
      toast(`已彻底删除：清理库内文件 ${r.files_deleted} 个` + (delOut ? `，永久删除 output 原图 ${r.output_deleted} 张` : "（已保留 output 原图）"), 4800);
    } catch (e) {
      $("pConfirmYes").disabled = false;
      toast("彻底删除失败：" + e.message);
    }
  });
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
  $("sManualBadge").value = st.manual_default_badge || "";
  $("sAutoNsfwDetect").checked = !!st.auto_nsfw_detect;
  $("sNsfwThreshold").value = st.nsfw_score_threshold == null ? 0.9 : st.nsfw_score_threshold;
  $("modalSettings").classList.remove("hidden");
  pollNsfwModelStatus();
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
    manual_default_badge: $("sManualBadge").value.trim(),
    auto_nsfw_detect: $("sAutoNsfwDetect").checked,
    nsfw_score_threshold: Math.min(0.99, Math.max(0.5, parseFloat($("sNsfwThreshold").value) || 0.9)),
  };
  try {
    const r = await postJSON("/luori/api/settings", patch);
    applySettingsUI(r.settings);
    $("modalSettings").classList.add("hidden");
    toast("设置已保存");
    if (patch.auto_nsfw_detect) kickNsfwMonitor();
    loadList(true);
  } catch (e) { toast("保存设置失败：" + e.message); }
});

let mQueue = [];
let mCurIdx = 0;
let mSavedTotal = 0;
const M_FIELDS = ["mPrompt", "mNeg", "mModel", "mSize", "mSeed", "mSteps", "mCfg", "mSampler", "mScheduler", "mDenoise", "mLoras", "mBadge"];

const DRAFT_MAP = {
  mPrompt: "prompt", mNeg: "negative", mModel: "model", mSize: "size", mSeed: "seed",
  mSteps: "steps", mCfg: "cfg", mSampler: "sampler", mScheduler: "scheduler", mDenoise: "denoise",
  mLoras: "loras", mBadge: "badge",
};

function currentQItem() {
  return mQueue[mCurIdx] || null;
}

function highlightMBadgeChips(tag) {
  const cur = String(tag || "").trim().toUpperCase();
  for (const b of $("mBadgeChips").querySelectorAll("[data-mbadge]")) {
    b.classList.toggle("on", !!cur && b.dataset.mbadge.toUpperCase() === cur);
  }
}

function initManualBadgeChips() {
  $("mBadgeChips").innerHTML = BADGE_OPTIONS.map(([code, label]) =>
    `<button type="button" data-mbadge="${esc(code)}" title="${esc(label)}（${esc(code)}）">${esc(code)}</button>`
  ).join("");
}

function lorasToText(loras) {
  if (!Array.isArray(loras)) return "";
  return loras.map((l) => {
    const sm = l.model_strength == null ? 1 : l.model_strength;
    const sc = l.clip_strength == null ? sm : l.clip_strength;
    return `${l.name || ""} | ${sm} | ${sc}`;
  }).join("\n");
}

function textToLoras(text) {
  const out = [];
  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split("|").map((x) => x.trim());
    const name = parts[0];
    if (!name) continue;
    const sm = Number(parts[1]);
    const sc = Number(parts[2]);
    out.push({
      name,
      model_strength: Number.isFinite(sm) && parts[1] !== "" ? sm : 1,
      clip_strength: Number.isFinite(sc) && parts[2] !== "" ? sc : (Number.isFinite(sm) && parts[1] !== "" ? sm : 1),
    });
  }
  return out.slice(0, 64);
}

function captureManualDraft() {
  const cur = currentQItem();
  if (!cur) return null;
  const d = cur.draft || {};
  for (const id of M_FIELDS) {
    d[DRAFT_MAP[id]] = $(id).value;
  }
  d.nsfw = $("mNsfw").checked;
  cur.draft = d;
  return d;
}

function updateManualMetaTip(cur) {
  const tip = $("mMetaTip");
  tip.classList.remove("ok", "warn", "scan");
  if (!cur) { tip.textContent = ""; return; }
  if (cur.scanning || !cur.meta) {
    tip.classList.add("scan");
    tip.textContent = "正在扫描图内元数据（工作流 / 提示词 / 参数）…";
    return;
  }
  const m = cur.meta;
  if (m.has_meta) {
    tip.classList.add("ok");
    const bits = [];
    if (m.prompt || m.negative) bits.push("提示词");
    if (m.params && Object.keys(m.params).length) bits.push("采样参数");
    if (m.loras && m.loras.length) bits.push(`${m.loras.length} 个 LoRA`);
    if (m.has_workflow) bits.push("内嵌工作流");
    tip.textContent = `已自动识别元数据（${bits.join(" / ") || "图内信息"}），已填入下方，可修改后存入${m.has_workflow ? "；存后支持恢复工作流" : ""}`;
  } else {
    tip.classList.add("warn");
    tip.textContent = "未找到元数据，请自行添加（可直接手填，也可以什么都不填直接存入；角标可点下方按钮指定 K2 / MI）";
  }
}

function applyItemToManualForm(cur, preserveDraft) {
  renderQStrip();
  if (!cur) {
    $("mCurrentWrap").classList.add("hidden");
    $("mFormWrap").classList.add("hidden");
    $("btnDoManual").disabled = true;
    $("btnMSkip").disabled = true;
    return;
  }
  $("mCurrentWrap").classList.remove("hidden");
  $("mFormWrap").classList.remove("hidden");
  $("btnDoManual").disabled = false;
  $("btnMSkip").disabled = false;
  $("mPreviewImg").src = cur.url;
  $("mCurName").textContent = cur.file.name;
  $("mCurSize").textContent = `原始文件大小：${fmtBytes(cur.file.size)}`;
  const p = (cur.meta && cur.meta.params) || {};
  const d = preserveDraft && cur.draft ? cur.draft : {
    prompt: (cur.meta && cur.meta.prompt) || "",
    negative: (cur.meta && cur.meta.negative) || "",
    model: shortModelName(p.model),
    size: p.size || "",
    seed: p.seed ?? "",
    steps: p.steps ?? "",
    cfg: p.cfg ?? "",
    sampler: p.sampler || "",
    scheduler: p.scheduler || "",
    denoise: p.denoise ?? "",
    loras: lorasToText(cur.meta ? cur.meta.loras : []),
    badge: (cur.meta && cur.meta.badge_auto) ? "" : ((state.settings && state.settings.manual_default_badge) || ""),
    nsfw: (cur.meta && typeof cur.meta.nsfw_ai === "boolean") ? cur.meta.nsfw_ai : !!(cur.draft && cur.draft.nsfw),
  };
  cur.draft = Object.assign({}, d);
  if (!cur.nsfwManual && !cur.aiInfo && cur.meta && typeof cur.meta.nsfw_ai === "boolean") {
    cur.draft.nsfw = cur.meta.nsfw_ai;
    d.nsfw = cur.draft.nsfw;
  }
  const vals = {
    mPrompt: d.prompt, mNeg: d.negative, mModel: d.model, mSize: d.size, mSeed: d.seed,
    mSteps: d.steps, mCfg: d.cfg, mSampler: d.sampler, mScheduler: d.scheduler, mDenoise: d.denoise,
    mLoras: d.loras, mBadge: d.badge,
  };
  for (const id of M_FIELDS) $(id).value = vals[id] == null ? "" : String(vals[id]);
  $("mNsfw").checked = !!d.nsfw;
  const autoTag = cur.meta ? (cur.meta.badge_auto || "") : "";
  $("mBadge").placeholder = autoTag ? `留空自动识别：${autoTag}` : "未识别角标，可手输或点下方按钮";
  $("mBadgeHint").textContent = autoTag ? `自动识别为 ${autoTag}，留空即用它` : "网图分不清 K2 / MI 时点下方按钮指定";
  highlightMBadgeChips(d.badge || autoTag);
  updateManualMetaTip(cur);
  updateMAiNsfwTip(cur);
}

function renderQStrip() {
  const bar = $("mQueueBar");
  bar.classList.toggle("hidden", mQueue.length === 0);
  $("mQCur").textContent = mQueue.length ? String(mCurIdx + 1) : "0";
  $("mQTotal").textContent = String(mQueue.length);
  $("btnDoManual").textContent = mQueue.length > 1 && mCurIdx < mQueue.length - 1 ? "存入并下一张" : "存入";
  $("mQList").innerHTML = mQueue.map((it, i) => `  <div class="q-item ${i === mCurIdx ? "cur" : ""}" data-qidx="${i}" title="${esc(it.file.name)}">
    <img draggable="false" src="${esc(it.url)}" alt="">
    <span class="q-x" data-qdel="${i}" title="从队列移除这张图">✕</span>
  </div>`).join("");
  if (!mQueue.length) {
    $("mCurrentWrap").classList.add("hidden");
    $("mFormWrap").classList.add("hidden");
    $("btnDoManual").disabled = true;
    $("btnMSkip").disabled = true;
  } else {
    $("mQList").dataset.ready = "1";
  }
}

$("mQList").addEventListener("click", (e) => {
  const del = e.target.closest("[data-qdel]");
  if (del) {
    e.stopPropagation();
    const rIdx = Number(del.dataset.qdel);
    const curUid = currentQItem() ? currentQItem().uid : null;
    const removed = mQueue.splice(rIdx, 1)[0];
    if (removed) URL.revokeObjectURL(removed.url);
    mCurIdx = mQueue.findIndex((x) => x.uid === curUid);
    if (mCurIdx < 0) mCurIdx = Math.max(0, Math.min(rIdx, mQueue.length - 1));
    applyItemToManualForm(currentQItem(), true);
    return;
  }
  const itemEl = e.target.closest("[data-qidx]");
  if (itemEl) {
    const idx = Number(itemEl.dataset.qidx);
    if (idx !== mCurIdx) {
      captureManualDraft();
      mCurIdx = idx;
      applyItemToManualForm(currentQItem(), true);
    }
  }
});

function updateMAiNsfwTip(cur) {
  const el = $("mAiNsfwTip");
  el.classList.remove("warn", "dim");
  if (!cur) { el.textContent = ""; return; }
  if (cur.aiLoading) {
    el.classList.add("dim");
    el.textContent = "AI 正在识别图像内容（首次需准备模型）…";
    return;
  }
  const info = cur.aiInfo || (cur.meta && typeof cur.meta.nsfw_ai === "boolean" ? { nsfw: cur.meta.nsfw_ai, score: cur.meta.nsfw_score } : null);
  if (info) {
    const pct = (Number(info.score || 0) * 100).toFixed(1) + "%";
    if (info.nsfw) {
      el.classList.add("warn");
      el.textContent = `AI 判定：NSFW（把握 ${pct}），已勾选`;
    } else {
      el.textContent = `AI 判定：正常图（安全度 ${pct}）`;
    }
  } else if (cur.meta && cur.meta.nsfw_ai_error) {
    el.classList.add("dim");
    el.textContent = "自动 AI 识别未完成，可点左侧按钮重试";
  } else {
    el.textContent = "无词图也可点按钮看图识别";
  }
}

$("mNsfw").addEventListener("change", () => {
  const cur = currentQItem();
  if (cur) cur.nsfwManual = true;
});

$("btnManualAiNsfw").addEventListener("click", async () => {
  const cur = currentQItem();
  if (!cur || cur.aiLoading) return;
  captureManualDraft();
  cur.aiLoading = true;
  updateMAiNsfwTip(cur);
  nsfwMon.inFlight++;
  kickNsfwMonitor();
  try {
    const fd = new FormData();
    fd.append("image", cur.file, cur.file.name);
    const r = await apiFetch("/luori/api/detect_nsfw", { method: "POST", body: fd });
    cur.aiInfo = { nsfw: !!r.nsfw, score: r.score };
    cur.draft = cur.draft || {};
    cur.draft.nsfw = !!r.nsfw;
    if (currentQItem() === cur) {
      $("mNsfw").checked = !!r.nsfw;
    }
  } catch (e) {
    cur.aiInfo = null;
    toast("AI 识别失败：" + e.message, 6000);
  } finally {
    cur.aiLoading = false;
    nsfwMon.inFlight = Math.max(0, nsfwMon.inFlight - 1);
    if (currentQItem() === cur) updateMAiNsfwTip(cur);
    kickNsfwMonitor();
  }
});

async function scanQueueItem(item) {
  if (item.scanPromise) return item.scanPromise;
  item.scanning = true;
  item.scanPromise = (async () => {
    try {
      const fd = new FormData();
      fd.append("image", item.file, item.file.name);
      item.meta = await apiFetch("/luori/api/parse_meta", { method: "POST", body: fd });
    } catch (e) {
      item.meta = { has_meta: false, prompt: "", negative: "", params: {}, loras: [], badge_auto: "", has_workflow: false };
    }
    item.scanning = false;
    if (currentQItem() === item && !$("modalManual").classList.contains("hidden")) {
      applyItemToManualForm(item, item.userEdited);
    }
  })();
  return item.scanPromise;
}

function isImageFile(f) {
  if (!f) return false;
  if (f.type && f.type.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|bmp)$/i.test(f.name || "");
}

function enqueueManualFiles(files) {
  const arr = Array.from(files || []).filter(isImageFile);
  if (!arr.length) {
    toast("请拖入图片文件（支持 PNG / JPG / WEBP）");
    return 0;
  }
  const startEmpty = mQueue.length === 0;
  for (const f of arr) {
    const item = {
      uid: "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      file: f,
      url: URL.createObjectURL(f),
      meta: null,
      scanning: true,
      userEdited: false,
      draft: null,
      scanPromise: null,
      nsfwManual: false,
      aiInfo: null,
      aiLoading: false,
    };
    mQueue.push(item);
    scanQueueItem(item);
  }
  if (startEmpty) mCurIdx = 0;
  $("modalManual").classList.remove("hidden");
  applyItemToManualForm(currentQItem(), true);
  return arr.length;
}

function resetManualQueue() {
  captureManualDraft();
  for (const it of mQueue) URL.revokeObjectURL(it.url);
  mQueue = [];
  mCurIdx = 0;
  mSavedTotal = 0;
  renderQStrip();
}

function closeManualModal() {
  $("modalManual").classList.add("hidden");
  resetManualQueue();
}

$("btnManualAdd").addEventListener("click", () => {
  $("modalManual").classList.remove("hidden");
  renderQStrip();
  applyItemToManualForm(currentQItem(), true);
});

$("mBadgeChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mbadge]");
  if (!b) return;
  const curTag = $("mBadge").value.trim();
  $("mBadge").value = curTag.toUpperCase() === b.dataset.mbadge.toUpperCase() ? "" : b.dataset.mbadge;
  const q = currentQItem();
  if (q) { q.userEdited = true; captureManualDraft(); }
  highlightMBadgeChips($("mBadge").value || (q && q.meta ? q.meta.badge_auto : ""));
});

$("mFormWrap").addEventListener("input", () => {
  const cur = currentQItem();
  if (cur) { cur.userEdited = true; captureManualDraft(); }
});
$("mFormWrap").addEventListener("change", () => {
  const cur = currentQItem();
  if (cur) { cur.userEdited = true; captureManualDraft(); }
});

$("btnMSkip").addEventListener("click", () => {
  const cur = currentQItem();
  if (!cur) return;
  mQueue.splice(mCurIdx, 1);
  URL.revokeObjectURL(cur.url);
  mCurIdx = Math.max(0, Math.min(mCurIdx, mQueue.length - 1));
  applyItemToManualForm(currentQItem(), true);
  toast("已跳过这张图");
});

$("btnDoManual").addEventListener("click", async () => {
  let cur = currentQItem();
  if (!cur) { toast("请先把图片拖进上方的放置区"); return; }
  const btn = $("btnDoManual");
  btn.disabled = true;
  try {
    if (cur.scanning && cur.scanPromise) {
      btn.textContent = "等待扫描…";
      await cur.scanPromise;
    }
    const idxBefore = mQueue.findIndex((x) => x.uid === cur.uid);
    if (idxBefore < 0) { renderQStrip(); return; }
    mCurIdx = idxBefore;
    cur = currentQItem();
    const d = captureManualDraft();
    const params = {
      model: d.model || "", size: d.size || "", seed: d.seed ?? "", steps: d.steps ?? "",
      cfg: d.cfg ?? "", sampler: d.sampler || "", scheduler: d.scheduler || "", denoise: d.denoise ?? "",
    };
    const fd = new FormData();
    fd.append("image", cur.file, cur.file.name);
    fd.append("prompt", d.prompt || "");
    fd.append("negative", d.negative || "");
    fd.append("badge", (d.badge || "").trim());
    fd.append("nsfw", d.nsfw ? "1" : "0");
    fd.append("params_json", JSON.stringify(params));
    fd.append("loras_json", JSON.stringify(textToLoras(d.loras)));
    await apiFetch("/luori/k2/gallery/manual", { method: "POST", body: fd });
    mSavedTotal += 1;
    mQueue.splice(idxBefore, 1);
    URL.revokeObjectURL(cur.url);
    mCurIdx = Math.max(0, Math.min(idxBefore, mQueue.length - 1));
    if (state.view !== "main") switchView("main"); else loadList(true);
    if (mQueue.length) {
      applyItemToManualForm(currentQItem(), true);
      toast(`已存入正式库（本次已存 ${mSavedTotal} 张），队列还剩 ${mQueue.length} 张，继续下一张`, 3800);
    } else {
      closeManualModal();
      toast(`已全部存入正式库（共 ${mSavedTotal} 张）`, 3800);
    }
  } catch (e) {
    toast("添加失败：" + e.message);
    btn.disabled = false;
    $("btnDoManual").textContent = mQueue.length > 1 ? "存入并下一张" : "存入";
  }
});

for (const b of document.querySelectorAll("[data-close]")) {
  b.addEventListener("click", () => {
    $(b.dataset.close).classList.add("hidden");
    if (b.dataset.close === "modalManual") closeManualModal();
  });
}

$("mDropZone").addEventListener("dragover", (e) => {
  e.preventDefault();
  $("mDropZone").classList.add("over");
});
$("mDropZone").addEventListener("dragleave", () => $("mDropZone").classList.remove("over"));
window.addEventListener("drop", () => $("mDropZone").classList.remove("over"));

let dragDepth = 0;
let lastDragOverTs = 0;

window.addEventListener("dragstart", (e) => {
  e.preventDefault();
});

function dragHasFiles(e) {
  return !!(e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes("Files"));
}

window.addEventListener("dragenter", (e) => {
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  dragDepth += 1;
  lastDragOverTs = Date.now();
  $("dropOverlay").classList.remove("hidden");
});
window.addEventListener("dragover", (e) => {
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  try { e.dataTransfer.dropEffect = "copy"; } catch (err) { }
  lastDragOverTs = Date.now();
});
window.addEventListener("dragleave", (e) => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) $("dropOverlay").classList.add("hidden");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  $("dropOverlay").classList.add("hidden");
  if (!dragHasFiles(e) && !(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length)) return;
  const files = e.dataTransfer ? e.dataTransfer.files : null;
  if (files && files.length) {
    const n = enqueueManualFiles(files);
    if (n > 1) toast(`已接收 ${n} 张图片，请依次确认存入`, 3600);
  }
});
setInterval(() => {
  if ($("dropOverlay").classList.contains("hidden")) { dragDepth = 0; return; }
  if (Date.now() - lastDragOverTs > 1500) {
    dragDepth = 0;
    $("dropOverlay").classList.add("hidden");
  }
}, 800);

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
        if (!confirm(`回收站已关闭，确定直接彻底删除选中的 ${ids.length} 张图吗？\n将删除库内副本且不可恢复。${extra}`)) return;
      } else {
        const extra = st.delete_output ? "\n注意：已开启「清理 output 原图」，未被共享的原图会一并移入隔离区。" : "";
        if (!confirm(`确定把选中的 ${ids.length} 张图移入回收站吗？\n（之后可在「回收站」页签恢复）${extra}`)) return;
      }
      const r = await postJSON("/luori/api/trash", { ids });
      if (r.trashed) {
        toast(`已把 ${r.moved} 个词条移入回收站（可随时恢复）${r.output_moved ? `，其中 ${r.output_moved} 张 output 原图也已移入隔离区` : ""}`, 4200);
      } else {
        toast(`已直接删除 ${r.purged} 个词条${r.output_deleted ? `（含 ${r.output_deleted} 张 output 原图）` : ""}，未进回收站`, 4200);
      }
      setBatchMode(false);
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
      setBatchMode(false);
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
      setBatchMode(false);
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
      setBatchMode(false);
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
    if (!$("cardCtxMenu").classList.contains("hidden")) { hideCardCtxMenu(); return; }
    if (!$("lightbox").classList.contains("hidden")) { closeLightbox(); return; }
    $("modalSettings").classList.add("hidden");
    if (!$("modalManual").classList.contains("hidden")) closeManualModal();
    if (state.editMode) setEditMode(false);
    if (state.batchMode) setBatchMode(false);
  } else if (!$("lightbox").classList.contains("hidden")) {
    if (e.key === "ArrowLeft") { e.preventDefault(); stepLightbox(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stepLightbox(1); }
  }
});

const ctxState = { id: null };
const lbState = { detail: null, pos: 0, orig: false, unblur: false, curW: 0, panX: 0, panY: 0 };
const nsfwMon = { timer: null, inFlight: 0, lastActive: 0, lastInfo: null, polling: false };

function hideCardCtxMenu() {
  const m = $("cardCtxMenu");
  m.classList.add("hidden");
  ctxState.id = null;
}

function ctxItemInfo(id) {
  return state.items.find((x) => x.id === id) || (state.detail && state.detail.id === id ? state.detail : null);
}

function showCardCtxMenu(id, x, y) {
  const it = ctxItemInfo(id) || {};
  const menu = $("cardCtxMenu");
  ctxState.id = id;
  menu.dataset.lastId = id;
  const inTrash = state.view === "trash" || !!it.trashed;
  const useTrash = !state.settings || state.settings.use_trash !== false;
  let rows;
  if (inTrash) {
    rows = [
      ["restore_one", "♻ 恢复到落日图库", "primary"],
      ["sep", "", ""],
      ["view_orig", "查看原图", ""],
      ["open_tab", "新窗口看原图", ""],
      ["copy_pos", "复制正面词", ""],
      ["copy_neg", "复制负面词", ""],
      ["open_folder", "打开所在文件夹", ""],
      ["sep", "", ""],
      ["purge_trash", "彻底删除此图（不可恢复）", "danger"],
    ];
  } else {
    rows = [
      ["star", it.star ? "★ 取消星标" : "☆ 加星标", ""],
      ["wf", "工作流恢复至ComfyUI", ""],
      ["copy_pos", "复制正面词", ""],
      ["copy_neg", "复制负面词", ""],
      ["to_node", "在画布新建提示词节点", ""],
      ["open_folder", "打开所在文件夹", ""],
      ["view_orig", "查看原图", "primary"],
      ["open_tab", "新窗口看原图", ""],
      ["sep", "", ""],
      ["toggle_nsfw", it.nsfw ? "取消 NSFW 标记" : "标记 NSFW", ""],
      ["ai_nsfw", "AI 识别 NSFW", ""],
      ["rescan", "↻ 重新扫描元数据", ""],
      ["sep", "", ""],
      ["trash_one", useTrash ? "移入回收站" : "直接删除此图（回收站已关闭）", useTrash ? "" : "danger"],
      ["purge", "彻底删除此图（不可恢复）", "danger"],
    ];
  }
  menu.innerHTML = `<div class="ctx-menu-title">#${esc(String(id).slice(-10))} ${inTrash ? "回收站" : "卡片"}快捷操作</div>` + rows.map(([k, label, cls]) =>
    k === "sep" ? '<div class="ctx-sep"></div>' : `<button type="button" class="ctx-item ${cls}" data-cact="${esc(k)}">${esc(label)}</button>`
  ).join("");
  menu.classList.remove("hidden");
  const mw = menu.offsetWidth || 240;
  const mh = menu.offsetHeight || 420;
  const left = Math.max(6, Math.min(x, window.innerWidth - mw - 8));
  const top = Math.max(6, Math.min(y, window.innerHeight - mh - 8));
  menu.style.left = left + "px";
  menu.style.top = top + "px";
}

$("cardCtxMenu").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-cact]");
  if (!btn) return;
  const act = btn.dataset.cact;
  const id = ctxState.id || $("cardCtxMenu").dataset.lastId;
  hideCardCtxMenu();
  if (id) await runCardCtxAction(id, act);
});

document.addEventListener("mousedown", (e) => {
  const m = $("cardCtxMenu");
  if (!m.classList.contains("hidden") && !m.contains(e.target)) hideCardCtxMenu();
});
window.addEventListener("blur", hideCardCtxMenu);
window.addEventListener("resize", hideCardCtxMenu);
window.addEventListener("scroll", hideCardCtxMenu, true);

async function ensureDetailForCtx(id) {
  if (state.detail && state.detail.id === id) return true;
  if (state.detailDirty && !confirm("当前详情有未保存的修改，切换卡片会丢弃这些修改。仍要继续吗？")) return false;
  return !!(await openDetail(id));
}

function closeDetailSilentIfMatch(id) {
  if (!state.detail || state.detail.id !== id) return;
  state.detail = null;
  state.selectedId = null;
  state.editMode = false;
  markDetailDirty(false);
  $("detailBody").classList.add("hidden");
  $("detailEmpty").classList.remove("hidden");
}

async function runCardCtxAction(id, act) {
  if (act === "trash_one") {
    const useTrash = !state.settings || state.settings.use_trash !== false;
    const st = state.settings || {};
    if (!useTrash) {
      const extra = st.delete_output ? "\n【警告】已开启清理 output 原图，未被引用的 output 原图也会一并删除！" : "";
      if (!confirm(`回收站已关闭，确定直接删除这张图吗？\n将永久删除库内副本，不会进入回收站。${extra}`)) return;
    }
    try {
      const r = await postJSON("/luori/api/trash", { ids: [id] });
      state.checked.delete(id);
      closeDetailSilentIfMatch(id);
      if (r.trashed) toast("已移入回收站（可在回收站右键恢复）", 3600);
      else toast("已直接删除此词条（未进回收站）");
      await loadList(true);
    } catch (e) { toast("移入回收站失败：" + e.message); }
    return;
  }
  if (act === "restore_one") {
    try {
      const r = await postJSON("/luori/api/trash/restore", { ids: [id] });
      closeDetailSilentIfMatch(id);
      toast(`已恢复到落日图库${r.output_restored ? "，并还原了隔离的 output 原图" : ""}（切回「落日图库」页签查看）`, 4200);
      await loadList(true);
    } catch (e) { toast("恢复失败：" + e.message); }
    return;
  }
  if (act === "purge_trash") {
    if (!confirm("确定彻底删除回收站中这张图吗？\n会永久删除它的库内副本及已移入回收站隔离区的 output 原图（不会动 output 目录里现存的其他文件），且不可撤销。")) return;
    try {
      await postJSON("/luori/api/trash/empty", { ids: [id] });
      state.checked.delete(id);
      closeDetailSilentIfMatch(id);
      toast("已彻底删除回收站中此图");
      await loadList(true);
    } catch (e) { toast("彻底删除失败：" + e.message); }
    return;
  }
  if (act === "view_orig") {
    await openLightboxForId(id, 0);
    return;
  }
  if (act === "open_tab") {
    try {
      let d = (state.detail && state.detail.id === id) ? state.detail : null;
      if (!d) d = await apiFetch("/luori/api/detail?id=" + encodeURIComponent(id));
      const im = (d.images || [])[0];
      if (!im || !im.url) { toast("这张卡片没有可打开的原图"); return; }
      const w = window.open(im.url, "_blank", "noopener");
      if (!w) toast("浏览器拦截了新窗口，可点右键菜单「查看原图」直接看大图");
    } catch (e) { toast("打开原图失败：" + e.message); }
    return;
  }
  if (!(await ensureDetailForCtx(id))) return;
  const map = {
    star: "btnStar", wf: "btnLoadWf", copy_pos: "btnCopyPos", copy_neg: "btnCopyNeg",
    to_node: "btnToNode", open_folder: "btnOpenFolder", toggle_nsfw: "btnToggleNsfw",
    ai_nsfw: "btnDetectNsfw", rescan: "btnRescanMeta", purge: "btnPurgeDetail",
  };
  const target = $(map[act] || "");
  if (target) target.click();
}

async function openLightboxForId(id, pos = 0) {
  try {
    const d = (state.detail && state.detail.id === id) ? state.detail : await apiFetch("/luori/api/detail?id=" + encodeURIComponent(id));
    openLightboxForDetail(d, pos);
  } catch (e) { toast("读取原图失败：" + e.message); }
}

function clampLbPan() {
  const stage = $("lbStage");
  const imgEl = $("lbImg");
  const r = imgEl.getBoundingClientRect();
  const maxX = r.width / 2 + stage.clientWidth / 2 - 60;
  const maxY = r.height / 2 + stage.clientHeight / 2 - 60;
  lbState.panX = Math.max(-maxX, Math.min(maxX, lbState.panX));
  lbState.panY = Math.max(-maxY, Math.min(maxY, lbState.panY));
}

function applyLbView() {
  const stage = $("lbStage");
  const imgEl = $("lbImg");
  stage.classList.toggle("orig", !!lbState.orig);
  stage.classList.toggle("fit", !lbState.orig);
  if (lbState.orig && lbState.curW > 0) {
    imgEl.style.width = Math.round(lbState.curW) + "px";
    imgEl.style.transform = `translate(${Math.round(lbState.panX)}px, ${Math.round(lbState.panY)}px)`;
  } else {
    imgEl.style.width = "";
    imgEl.style.transform = "";
  }
}

function resetLbView() {
  lbState.orig = false;
  lbState.curW = 0;
  lbState.panX = 0;
  lbState.panY = 0;
  applyLbView();
}

function setLbOrigWidth(w, panX = 0, panY = 0) {
  lbState.orig = true;
  lbState.curW = Math.max(80, Math.min(12000, Math.round(w)));
  lbState.panX = panX;
  lbState.panY = panY;
  clampLbPan();
  applyLbView();
}

function lbFitWidth() {
  const stage = $("lbStage");
  const imgEl = $("lbImg");
  const natW = imgEl.naturalWidth || 1200;
  const natH = imgEl.naturalHeight || 900;
  const availW = Math.max(100, stage.clientWidth - 36);
  const availH = Math.max(100, stage.clientHeight - 36);
  return Math.min(natW, availW, availH * (natW / natH));
}

function openLightboxForDetail(d, pos = 0) {
  if (!d || !d.images || !d.images.length) { toast("这张卡片没有可预览的图片"); return; }
  lbState.detail = d;
  lbState.pos = Math.max(0, Math.min(pos || 0, d.images.length - 1));
  lbState.orig = false;
  lbState.unblur = false;
  lbState.curW = 0;
  lbState.panX = 0;
  lbState.panY = 0;
  hideCardCtxMenu();
  $("lightbox").classList.remove("hidden");
  renderLightbox();
}

function closeLightbox() {
  $("lightbox").classList.add("hidden");
  lbState.detail = null;
  $("lbImg").removeAttribute("src");
}

function stepLightbox(step) {
  const d = lbState.detail;
  if (!d || !d.images || d.images.length < 2) return;
  lbState.pos = (lbState.pos + step + d.images.length) % d.images.length;
  lbState.orig = false;
  lbState.curW = 0;
  lbState.panX = 0;
  lbState.panY = 0;
  renderLightbox();
}

function renderLightbox() {
  const d = lbState.detail;
  if (!d) return;
  const imgs = d.images || [];
  const im = imgs[lbState.pos] || imgs[0];
  if (!im) return;
  const imgEl = $("lbImg");
  imgEl.src = im.url;
  $("lbNewTab").href = im.url;
  $("lbTitle").textContent = `查看原图 · #${String(d.id).slice(-10)} · ${im.filename || "图片"}`;
  $("lbFoot").textContent = `${im.w && im.h ? im.w + " × " + im.h + " · " : ""}${fmtBytes(im.bytes)} · 第 ${lbState.pos + 1} / ${imgs.length} 张 · 滚轮缩放 · 按住左键拖动图片 · 双击切 1:1/适应 · 单击空白或 Esc 关闭` + (isGlobalNsfwBlurOn() && d.nsfw ? " · 已遵循 NSFW 模糊规则" : "");
  const multi = imgs.length > 1;
  $("lbPrev").classList.toggle("hidden", !multi);
  $("lbNext").classList.toggle("hidden", !multi);
  const blurred = !!(d.nsfw && isGlobalNsfwBlurOn() && !lbState.unblur && !state.unblurIds.has(d.id));
  imgEl.classList.toggle("lb-blurred", blurred);
  $("lbBlurTip").classList.toggle("hidden", !blurred);
  applyLbView();
}

$("lbCloseBtn").addEventListener("click", closeLightbox);
$("lbPrev").addEventListener("click", () => stepLightbox(-1));
$("lbNext").addEventListener("click", () => stepLightbox(1));
$("lbFitBtn").addEventListener("click", resetLbView);
$("lbOrigBtn").addEventListener("click", () => {
  const d = lbState.detail;
  const im = d && d.images[lbState.pos];
  setLbOrigWidth((im && im.w) || $("lbImg").naturalWidth || 1200, 0, 0);
});
$("lbUnblurBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  lbState.unblur = true;
  if (lbState.detail) {
    state.unblurIds.add(lbState.detail.id);
    if (state.detail && state.detail.id === lbState.detail.id) {
      state.detailUnblur = true;
      applyDetailBlur();
    }
    renderCards();
  }
  renderLightbox();
});
$("lbStage").addEventListener("wheel", (e) => {
  e.preventDefault();
  if (e.target.closest("button")) return;
  const stage = $("lbStage");
  const imgEl = $("lbImg");
  const rect = imgEl.getBoundingClientRect();
  const curW = rect.width || imgEl.naturalWidth || 800;
  const nextW = Math.max(80, Math.min(12000, Math.round(curW * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
  if (e.deltaY > 0 && nextW <= lbFitWidth() * 1.03) { resetLbView(); return; }
  const ratioX = curW > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
  const ratioY = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
  const nextH = rect.height * (nextW / (rect.width || 1));
  const sr = stage.getBoundingClientRect();
  const newLeft = e.clientX - ratioX * nextW;
  const newTop = e.clientY - ratioY * nextH;
  const panX = (newLeft + nextW / 2) - (sr.left + sr.width / 2);
  const panY = (newTop + nextH / 2) - (sr.top + sr.height / 2);
  setLbOrigWidth(nextW, panX, panY);
}, { passive: false });

const lbDrag = { active: false, moved: false, suppressClick: false, sx: 0, sy: 0, startX: 0, startY: 0, pid: null };

$("lbStage").addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  if (e.target.closest("button")) return;
  lbDrag.active = true;
  lbDrag.moved = false;
  lbDrag.sx = e.clientX;
  lbDrag.sy = e.clientY;
  lbDrag.startX = lbState.panX;
  lbDrag.startY = lbState.panY;
  lbDrag.pid = e.pointerId;
});

$("lbStage").addEventListener("pointermove", (e) => {
  if (!lbDrag.active || e.pointerId !== lbDrag.pid) return;
  const dx = e.clientX - lbDrag.sx;
  const dy = e.clientY - lbDrag.sy;
  if (!lbDrag.moved && Math.hypot(dx, dy) < 4) return;
  if (!lbDrag.moved) {
    lbDrag.moved = true;
    try { $("lbStage").setPointerCapture(e.pointerId); } catch {}
    if (!lbState.orig) {
      lbState.curW = $("lbImg").getBoundingClientRect().width || $("lbImg").naturalWidth || 800;
      lbState.orig = true;
    }
    $("lbStage").classList.add("dragging");
  }
  e.preventDefault();
  lbState.panX = lbDrag.startX + dx;
  lbState.panY = lbDrag.startY + dy;
  clampLbPan();
  applyLbView();
});

function endLbDrag(e) {
  if (!lbDrag.active) return;
  if (e && e.pointerId !== undefined && e.pointerId !== lbDrag.pid) return;
  try { if (e && e.pointerId !== undefined) $("lbStage").releasePointerCapture(e.pointerId); } catch {}
  lbDrag.active = false;
  lbDrag.pid = null;
  $("lbStage").classList.remove("dragging");
  if (lbDrag.moved) {
    lbDrag.suppressClick = true;
    setTimeout(() => { lbDrag.suppressClick = false; }, 100);
  }
}
$("lbStage").addEventListener("pointerup", endLbDrag);
$("lbStage").addEventListener("pointercancel", endLbDrag);
$("lbImg").addEventListener("dragstart", (e) => e.preventDefault());
$("lbImg").addEventListener("dblclick", (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (lbState.orig) resetLbView();
  else {
    const d = lbState.detail;
    const im = d && d.images[lbState.pos];
    setLbOrigWidth((im && im.w) || $("lbImg").naturalWidth || 1200, 0, 0);
  }
});
$("lbStage").addEventListener("click", (e) => { if (e.target === $("lbStage") && !lbDrag.suppressClick) closeLightbox(); });

function fmtNsfwPct(v) {
  return (Number(v) || 0).toFixed(1) + "%";
}

function renderNsfwModelStatus(info) {
  if (!info) return;
  const stText = $("nsfwModelStateText");
  if (stText) {
    if (info.downloading) stText.textContent = `AI 识别模型：正在下载 ${fmtNsfwPct(info.percent)}（来源 ${info.source || "…"}）`;
    else if (info.loading) stText.textContent = "AI 识别模型：文件已就绪，正在加载到内存/显存…";
    else if (info.installed) stText.textContent = "AI 识别模型：本地已就绪（可直接识别）";
    else stText.textContent = "AI 识别模型：未下载（首次点 AI 识别会自动下载约 328MB）";
  }
  const readyTag = $("nsfwModelReadyTag");
  if (readyTag) readyTag.classList.toggle("hidden", !info.installed);
  const panel = $("nsfwDlPanel");
  const bar = $("nsfwDlBar");
  panel.classList.remove("error", "done");
  bar.classList.remove("indeterminate");
  if (info.downloading) {
    nsfwMon.lastActive = Date.now();
    panel.classList.remove("hidden");
    const pct = Number(info.percent || 0);
    $("nsfwDlTitle").textContent = "AI 识别模型下载中（约 328MB）";
    $("nsfwDlPct").textContent = fmtNsfwPct(pct);
    bar.style.width = Math.max(1.5, Math.min(100, pct)) + "%";
    $("nsfwDlSub").textContent = `来源：${info.source || "自动源"} · 当前文件：${info.file || "…"}\n已下载 ${fmtBytes(info.total_done)} / ${fmtBytes(info.total_bytes || 344392275)} · 速度 ${fmtBytes(info.speed_bps)}/s\n（hf-mirror 失败会自动回退 HuggingFace 官方；后台黑框同步打印）`;
    return;
  }
  if (info.loading) {
    nsfwMon.lastActive = Date.now();
    panel.classList.remove("hidden");
    $("nsfwDlTitle").textContent = "AI 模型权重加载中…";
    $("nsfwDlPct").textContent = "加载中";
    bar.style.width = "100%";
    bar.classList.add("indeterminate");
    $("nsfwDlSub").textContent = "正在把模型读入内存 / 显存，首次加载需要几秒到十几秒。";
    return;
  }
  if (info.stage === "downloaded" && Date.now() - (info.done_at || 0) * 1000 < 5000) {
    nsfwMon.lastActive = Date.now();
    panel.classList.add("done");
    panel.classList.remove("hidden");
    $("nsfwDlTitle").textContent = "✔ 模型下载完成";
    $("nsfwDlPct").textContent = "100%";
    bar.style.width = "100%";
    $("nsfwDlSub").textContent = "模型文件已保存到本地，首次识别时会自动加载。";
    return;
  }
  if (info.error && Date.now() - nsfwMon.lastActive < 15000 && nsfwMon.inFlight === 0) {
    panel.classList.add("error");
    panel.classList.remove("hidden");
    $("nsfwDlTitle").textContent = "AI 识别模型下载未完成";
    $("nsfwDlPct").textContent = "失败";
    bar.style.width = "100%";
    $("nsfwDlSub").textContent = info.error + "（也可手动把模型放进 models/nsfw_detector/vit-base-nsfw-detector）";
    return;
  }
  if (nsfwMon.lastActive && Date.now() - nsfwMon.lastActive < 3500 && (info.installed || nsfwMon.lastInfo && nsfwMon.lastInfo.stage === "ready")) {
    panel.classList.add("done");
    panel.classList.remove("hidden");
    $("nsfwDlTitle").textContent = "AI 识别模型已就绪";
    $("nsfwDlPct").textContent = "100%";
    bar.style.width = "100%";
    $("nsfwDlSub").textContent = info.installed ? "模型文件已在本地，可以正常识别。" : "";
    return;
  }
  panel.classList.add("hidden");
}

function scheduleNsfwPoll() {
  clearTimeout(nsfwMon.timer);
  const st = nsfwMon.lastInfo;
  const busy = (st && (st.downloading || st.loading)) || nsfwMon.inFlight > 0 || (Date.now() - nsfwMon.lastActive < 6000);
  nsfwMon.timer = setTimeout(pollNsfwModelStatus, busy ? 700 : 8000);
}

async function pollNsfwModelStatus() {
  if (nsfwMon.polling) return nsfwMon.lastInfo;
  nsfwMon.polling = true;
  try {
    const info = await apiFetch("/luori/api/nsfw_model_status");
    nsfwMon.lastInfo = info;
    renderNsfwModelStatus(info);
    return info;
  } catch (e) {
    return null;
  } finally {
    nsfwMon.polling = false;
    scheduleNsfwPoll();
  }
}

function kickNsfwMonitor() {
  nsfwMon.lastActive = Date.now();
  clearTimeout(nsfwMon.timer);
  nsfwMon.timer = setTimeout(pollNsfwModelStatus, 120);
}

$("btnPrepareNsfwModel").addEventListener("click", async () => {
  const btn = $("btnPrepareNsfwModel");
  if (btn.disabled) return;
  btn.disabled = true;
  const oldTxt = btn.textContent;
  btn.textContent = "下载/检查中…（看右下角）";
  nsfwMon.inFlight++;
  kickNsfwMonitor();
  try {
    await postJSON("/luori/api/nsfw_model_prepare", {});
    toast("AI 识别模型已就绪");
  } catch (e) {
    toast("模型准备失败：" + e.message, 6000);
  } finally {
    nsfwMon.inFlight = Math.max(0, nsfwMon.inFlight - 1);
    btn.disabled = false;
    btn.textContent = oldTxt;
    kickNsfwMonitor();
  }
});

initBadgePicker();
initManualBadgeChips();
pollNsfwModelStatus();
renderQStrip();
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
