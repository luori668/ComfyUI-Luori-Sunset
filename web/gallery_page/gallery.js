const $ = (id) => document.getElementById(id);
const state = {
  view: "main",
  page: 1,
  pages: 1,
  size: 24,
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
  simId: null,
  simTh: 14,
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
  let parsed = false;
  try { data = await res.json(); parsed = true; } catch (e) { parsed = false; }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || ("HTTP " + res.status);
    const err = new Error(msg);
    err.code = data && data.code;
    err.status = res.status;
    throw err;
  }
  if (!parsed) throw new Error("接口返回数据解析失败，请重试");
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
  const gp = document.querySelector(".grid-pane");
  const st = gp ? gp.scrollTop : 0;
  const sl = gp ? gp.scrollLeft : 0;
  renderCardsInner();
  if (gp) {
    gp.scrollTop = st;
    gp.scrollLeft = sl;
  }
}

function renderCardsInner() {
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
    const cmpOrder = state.compareMode ? cmpIds.indexOf(it.id) : -1;
    return `<div class="card ${active ? "active" : ""} ${chked ? "checked" : ""} ${state.batchMode ? "batch-on" : ""} ${cmpOrder >= 0 ? "cmp-picked" : ""}" data-id="${esc(it.id)}">
      <div class="thumb-wrap ${modelTag ? "has-mtag" : ""} ${blurred ? "nsfw-blurred" : ""}">
        ${state.compareMode ? `<span class="cmp-order-badge ${cmpOrder >= 0 ? "on" : ""}">${cmpOrder >= 0 ? "对比 " + (cmpOrder + 1) : "＋对比"}</span>` : ""}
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
        <div class="card-foot"><span>${esc(sizeTxt)}${it.sim_dist !== undefined ? " · 差" + it.sim_dist : ""}</span><span>${esc(String(it.created || "").slice(5, 16))}</span></div>
      </div>
    </div>`;
  }).join("");
  updateSelCount();
}

let listReqSeq = 0;
async function loadList(silent = false) {
  const mySeq = ++listReqSeq;
  const params = new URLSearchParams({
    view: state.view, page: String(state.page), size: String(state.size),
    q: state.q, star: state.starOnly ? "1" : "0", dup: state.dupOnly ? "1" : "0",
    nsfw_filter: state.nsfwFilter,
    model: state.model, sort: state.sort,
    sim_id: state.simId || "", sim_th: String(state.simTh || 14),
  });
  try {
    const d = await apiFetch("/luori/api/list?" + params.toString());
    if (mySeq !== listReqSeq) return;
    state.page = d.page;
    state.pages = d.pages;
    state.items = d.items;
    renderCounts(d);
    renderModelOptions(d.models || []);
    renderCards();
    renderSimBanner();
    $("pageInfo").textContent = `第 ${d.page} / ${d.pages} 页`;
    $("btnFirst").disabled = d.page <= 1;
    $("btnPrev").disabled = d.page <= 1;
    $("btnNext").disabled = d.page >= d.pages;
    $("btnLast").disabled = d.page >= d.pages;
    return d;
  } catch (e) {
    if (mySeq !== listReqSeq) return null;
    if (e.code === "index_broken" || e.code === "trash_broken") {
      toast("数据文件已启用写保护：" + e.message + "（点右上角 ⚙ 设置 → 数据备份可恢复）", 10000);
      if (!$("modalSettings").classList.contains("hidden")) refreshBackupPanel();
    } else if (!silent) {
      toast("读取落日图库失败：" + e.message);
    }
    return null;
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
  state.simId = null;
  setBatchMode(false);
  renderSimBanner();
  for (const b of document.querySelectorAll(".navtab")) b.classList.toggle("active", b.dataset.view === view);
  $("batchMain").classList.toggle("hidden", view !== "main");
  $("batchStaged").classList.toggle("hidden", view !== "staged");
  $("batchTrash").classList.toggle("hidden", view !== "trash");
  $("idleStaged").classList.toggle("hidden", view !== "staged");
  $("idleTrash").classList.toggle("hidden", view !== "trash");
  $("btnSimClean").classList.toggle("hidden", view === "trash");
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
    if (state.compareMode) {
      if (e.target.closest("button,input,a")) return;
      const bid = card.dataset.id;
      const now = Date.now();
      const isDbl = cmpClickTrack.id === bid && now - cmpClickTrack.at < 350;
      if (isDbl) {
        if (cmpClickTrack.prevInPool) addToCompare(bid); else removeFromCompare(bid);
        cmpClickTrack.id = null;
        cmpClickTrack.at = 0;
        e.preventDefault();
        openLightboxForId(bid, 0);
        return;
      }
      cmpClickTrack.id = bid;
      cmpClickTrack.at = now;
      cmpClickTrack.prevInPool = cmpIds.includes(bid);
      toggleCompare(bid);
      return;
    }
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
function setNsfwFilterMode(mode) {
  state.nsfwFilter = mode === "hide" || mode === "only" ? mode : "";
  $("chkNsfwHide").checked = state.nsfwFilter === "hide";
  $("chkNsfwOnly").checked = state.nsfwFilter === "only";
  state.page = 1;
  loadList();
}
$("chkNsfwHide").addEventListener("change", (e) => { setNsfwFilterMode(e.target.checked ? "hide" : ""); });
$("chkNsfwOnly").addEventListener("change", (e) => { setNsfwFilterMode(e.target.checked ? "only" : ""); });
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
$("selSize").addEventListener("change", (e) => { state.size = Number(e.target.value) || 24; state.page = 1; loadList(); });
$("btnFirst").addEventListener("click", () => { if (state.page > 1) { state.page = 1; loadList(); } });
$("btnPrev").addEventListener("click", () => { if (state.page > 1) { state.page--; loadList(); } });
$("btnNext").addEventListener("click", () => { if (state.page < state.pages) { state.page++; loadList(); } });
$("btnLast").addEventListener("click", () => { if (state.page < state.pages) { state.page = state.pages; loadList(); } });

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
  const stg = Array.isArray(l.stages) ? l.stages.join("+") : (l.stage || "");
  row._stages = Array.isArray(l.stages) ? l.stages.slice() : (stg ? [stg] : []);
  row.innerHTML = `<input data-lname type="text" placeholder="LoRA 名称 / 文件名" value="${esc(l.name || "")}" title="${esc(l.name || "")}">` +
    `<input data-lsm type="number" step="0.05" placeholder="模型" title="模型权重 strength_model" value="${esc(sm)}">` +
    `<input data-lsc type="number" step="0.05" placeholder="CLIP" title="CLIP 权重 strength_clip" value="${esc(sc)}">` +
    `<label class="l-act" title="勾选=开启（绿色），不勾=未开启（红色）"><input data-lact type="checkbox"${l.active === false ? "" : " checked"}>启用</label>` +
    `<span class="l-stg">${esc(stg)}</span>` +
    `<button type="button" class="l-del" title="移除这条 LoRA">✕</button>`;
  const syncColor = () => {
    const on = row.querySelector("[data-lact]").checked;
    row.classList.toggle("l-on", on);
    row.classList.toggle("l-off", !on);
  };
  syncColor();
  row.querySelector("[data-lact]").addEventListener("change", () => {
    syncColor();
    markDetailDirty(true);
  });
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
      active: row.querySelector("[data-lact]").checked,
      stages: Array.isArray(row._stages) ? row._stages.slice() : [],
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
  const onCnt = list.filter((l) => l && l.active !== false).length;
  const offCnt = list.length - onCnt;
  const sum = `<div class="lora-summary">共 ${list.length} 个：开启 ${onCnt} · 未开启 ${offCnt}（绿=开启，红=未开启）</div>`;
  $("loraViewList").innerHTML = sum + list.map((l) => {
    const on = !l || l.active !== false;
    const sm = l.model_strength == null || l.model_strength === "" ? "-" : l.model_strength;
    const sc = l.clip_strength == null || l.clip_strength === "" ? sm : l.clip_strength;
    const stg = Array.isArray(l.stages) && l.stages.length ? l.stages.join("+") : (l.stage || "");
    const stgHtml = stg ? `<span class="lora-stg">${esc(stg)}</span>` : "";
    return `<div class="lora-item ${on ? "l-on" : "l-off"}"><span class="ln">${esc(l.name || "")}</span>${stgHtml}<span class="lora-tag">${on ? "开启" : "未开启"}</span><span class="w">模型 ${esc(sm)} · CLIP ${esc(sc)}</span></div>`;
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
  $("kbdHint").classList.toggle("hidden", on);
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
    const dp = $("detailPane");
    dp.scrollTop = 0;
    dp.scrollLeft = 0;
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

async function restoreWorkflowFor(id, idx = 0) {
  if (!id) return;
  toast("正在读取图内工作流…", 1500);
  try {
    const res = await apiFetch(`/luori/api/workflow?id=${encodeURIComponent(id)}&idx=${idx}`);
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
      downloadText(`luori_workflow_${id}.json`, JSON.stringify(wf, null, 2));
      toast("图内已读出工作流，但未连上画布标签页，已下载 JSON（直接拖进画布即可恢复）", 6000);
    }
  } catch (e) {
    toast("读取工作流失败：" + e.message);
  }
}

$("btnLoadWf").addEventListener("click", () => {
  if (state.detail) restoreWorkflowFor(state.detail.id, state.curImgIdx);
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
  $("sStoreMode").value = st.store_mode || (st.copy_original === false ? "webp" : "lossless");
  $("sIncludePreview").checked = !!st.include_preview;
  $("sUseTrash").checked = st.use_trash !== false;
  $("sDeleteOutput").checked = !!st.delete_output;
  $("sTrashAutoDays").value = st.trash_auto_days == null ? 0 : st.trash_auto_days;
  $("sManualBadge").value = st.manual_default_badge || "";
  $("sAutoNsfwDetect").checked = !!st.auto_nsfw_detect;
  $("sNsfwUseCpu").checked = !!st.nsfw_use_cpu;
  $("sNsfwWhenIdle").checked = !!st.nsfw_when_idle;
  $("sNsfwThreshold").value = st.nsfw_score_threshold == null ? 0.9 : st.nsfw_score_threshold;
  $("modalSettings").classList.remove("hidden");
  refreshBackupPanel();
  refreshStorageInfo();
  pollNsfwModelStatus();
});

$("btnSaveSettings").addEventListener("click", async () => {
  const patch = {
    auto_collect: $("sAutoCollect").checked,
    mode: $("sMode").value,
    limit: Math.max(0, parseInt($("sLimit").value || "0", 10) || 0),
    store_mode: $("sStoreMode").value,
    include_preview: $("sIncludePreview").checked,
    use_trash: $("sUseTrash").checked,
    delete_output: $("sDeleteOutput").checked,
    trash_auto_days: Math.min(3650, Math.max(0, parseInt($("sTrashAutoDays").value || "0", 10) || 0)),
    manual_default_badge: $("sManualBadge").value.trim(),
    auto_nsfw_detect: $("sAutoNsfwDetect").checked,
    nsfw_use_cpu: $("sNsfwUseCpu").checked,
    nsfw_when_idle: $("sNsfwWhenIdle").checked,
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

function parseLoraLineObj(line, refLoras) {
  const raw = String(line || "").trim();
  if (!raw) return null;
  const parts = raw.split("|").map((x) => x.trim());
  const name = parts[0];
  if (!name) return null;
  const sm = Number(parts[1]);
  const sc = Number(parts[2]);
  const smv = Number.isFinite(sm) && parts[1] !== "" ? sm : 1;
  const scv = Number.isFinite(sc) && parts[2] !== "" ? sc : smv;
  const refs = Array.isArray(refLoras) ? refLoras : [];
  const ref = refs.find((r) => r && r.name === name && Number(r.model_strength) === smv) || refs.find((r) => r && r.name === name);
  let active = ref ? ref.active !== false : true;
  if (parts.length >= 4 && parts[3] !== "") {
    active = !["关", "关闭", "未开启", "off", "false", "0", "no"].includes(parts[3].toLowerCase());
  }
  const stages = ref && Array.isArray(ref.stages) ? ref.stages.slice() : [];
  return { name, model_strength: smv, clip_strength: scv, active, stages };
}

function lorasToText(loras) {
  if (!Array.isArray(loras)) return "";
  return loras.map((l) => {
    const sm = l.model_strength == null ? 1 : l.model_strength;
    const sc = l.clip_strength == null ? sm : l.clip_strength;
    return `${l.name || ""} | ${sm} | ${sc}` + (l.active === false ? " | 关" : "");
  }).join("\n");
}

function textToLoras(text, refLoras) {
  const out = [];
  for (const rawLine of String(text || "").split("\n")) {
    const item = parseLoraLineObj(rawLine, refLoras);
    if (item) out.push(item);
  }
  return out.slice(0, 64);
}

function renderManualLoraPreview() {
  const box = $("mLoraPreview");
  if (!box) return;
  const cur = currentQItem();
  const refs = cur && cur.meta && Array.isArray(cur.meta.loras) ? cur.meta.loras : [];
  const lines = String($("mLoras").value || "").split("\n");
  const chips = [];
  lines.forEach((ln, idx) => {
    const it = parseLoraLineObj(ln, refs);
    if (!it) return;
    const st = it.stages && it.stages.length ? `<span class="stg">${esc(it.stages.join("+"))}</span>` : "";
    chips.push(`<button type="button" class="ml-chip ${it.active ? "on" : "off"}" data-mli="${idx}" title="点击切换 开启 / 未开启">${it.active ? "开" : "关"} · ${esc(it.name)}${st}</button>`);
  });
  box.innerHTML = chips.join("");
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
    if (m.loras && m.loras.length) {
      const offN = m.loras.filter((l) => l && l.active === false).length;
      bits.push(offN ? `${m.loras.length} 个 LoRA（开 ${m.loras.length - offN} / 关 ${offN}）` : `${m.loras.length} 个 LoRA`);
    }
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
  renderManualLoraPreview();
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
    fd.append("loras_json", JSON.stringify(textToLoras(d.loras, cur.meta ? cur.meta.loras : [])));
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

$("mLoras").addEventListener("input", () => {
  renderManualLoraPreview();
});

$("mLoraPreview").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mli]");
  if (!b) return;
  const idx = Number(b.dataset.mli);
  const lines = String($("mLoras").value || "").split("\n");
  if (!(idx >= 0 && idx < lines.length)) return;
  const cur = currentQItem();
  const refs = cur && cur.meta && Array.isArray(cur.meta.loras) ? cur.meta.loras : [];
  const parsed = parseLoraLineObj(lines[idx], refs);
  if (!parsed) return;
  const parts = lines[idx].split("|").map((x) => x.trim());
  const sm = parts[1] || String(parsed.model_strength);
  const sc = parts[2] || String(parsed.clip_strength);
  lines[idx] = [parts[0], sm, sc, parsed.active ? "关" : "开"].join(" | ");
  $("mLoras").value = lines.join("\n");
  renderManualLoraPreview();
  captureManualDraft();
});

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
    if (!$("modalCompare").classList.contains("hidden")) { closeCompareModal(); return; }
    if (!$("modalSimClean").classList.contains("hidden")) { $("modalSimClean").classList.add("hidden"); return; }
    $("modalSettings").classList.add("hidden");
    if (!$("modalManual").classList.contains("hidden")) closeManualModal();
    if (state.editMode) setEditMode(false);
    if (state.batchMode) setBatchMode(false);
    if (state.compareMode) setCompareMode(false);
  } else if (!$("lightbox").classList.contains("hidden")) {
    handleLightboxHotkeys(e);
  } else {
    handleDetailHotkeys(e);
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
      ["compare", cmpIds.includes(id) ? "✓ 移出多图对比托盘" : "⇄ 加入多图对比（最多4张）", ""],
      ["find_similar", "🔎 找相似图（按画面内容）", ""],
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
  if (act === "compare") {
    toggleCompare(id);
    return;
  }
  if (act === "find_similar") {
    await startSimilarFor(id);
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

function resetLbTransform() {
  lbState.orig = false;
  lbState.curW = 0;
  lbState.panX = 0;
  lbState.panY = 0;
}

function stepLightboxImage(step) {
  const d = lbState.detail;
  if (!d || !d.images || d.images.length < 2) return;
  lbState.pos = (lbState.pos + step + d.images.length) % d.images.length;
  resetLbTransform();
  renderLightbox();
}

let lbNavBusy = false;

async function stepLightboxCard(step) {
  const d = lbState.detail;
  if (!d || lbNavBusy) return;
  lbNavBusy = true;
  try {
    const hadDetailPane = !!(state.detail && !$("detailBody").classList.contains("hidden"));
    let idx = state.items.findIndex((x) => x.id === d.id);
    if (idx === -1) idx = step > 0 ? -1 : 0;
    let nextIdx = idx + step;
    if (nextIdx >= state.items.length) {
      if (state.page < state.pages) {
        state.page += 1;
        await loadList(true);
        nextIdx = 0;
      } else { toast("已经是最后一张卡片了", 1500); return; }
    } else if (nextIdx < 0) {
      if (state.page > 1) {
        state.page -= 1;
        await loadList(true);
        nextIdx = state.items.length - 1;
      } else { toast("已经是第一张卡片了", 1500); return; }
    }
    const target = state.items[Math.max(0, Math.min(nextIdx, state.items.length - 1))];
    if (!target) return;
    const nd = await apiFetch("/luori/api/detail?id=" + encodeURIComponent(target.id));
    openLightboxForDetail(nd, 0);
    if (hadDetailPane && (!state.detail || state.detail.id !== target.id)) openDetail(target.id).catch(() => {});
  } catch (e) {
    toast("切换大图失败：" + e.message);
  } finally {
    lbNavBusy = false;
  }
}

async function lbTrashCurrent() {
  if (!lbState.detail || lbNavBusy) return;
  if (state.view === "trash") { toast("回收站视图下已禁用 Del 快捷键，避免误操作", 2200); return; }
  const useTrash = !state.settings || state.settings.use_trash !== false;
  if (!useTrash) { toast("回收站已关闭：为防止不可恢复，已禁用键盘快捷删除（请用右键菜单手动确认）", 3400); return; }
  lbNavBusy = true;
  const cur = lbState.detail;
  const hadDetailPane = !!(state.detail && !$("detailBody").classList.contains("hidden"));
  const idx = state.items.findIndex((x) => x.id === cur.id);
  try {
    const r = await postJSON("/luori/api/trash", { ids: [cur.id] });
    if (r.trashed) {
      reviewUndoStack.push([cur.id]);
      if (reviewUndoStack.length > 20) reviewUndoStack.shift();
    }
    if (state.detail && state.detail.id === cur.id) closeDetailAfterPurge();
    await loadList(true);
    let target = null;
    if (state.items.length) {
      target = state.items[Math.min(Math.max(0, idx), state.items.length - 1)];
    } else if (state.page > 1) {
      state.page -= 1;
      await loadList(true);
      target = state.items[state.items.length - 1] || null;
    }
    if (target) {
      const nd = await apiFetch("/luori/api/detail?id=" + encodeURIComponent(target.id));
      openLightboxForDetail(nd, 0);
      if (hadDetailPane) openDetail(target.id).catch(() => {});
    } else {
      closeLightbox();
      closeDetailAfterPurge();
    }
    toast(r.trashed ? "已移入回收站并跳下一张 · Ctrl+Z 或 U 撤销恢复" : "已直接删除（未进回收站）", 2400);
  } catch (e) {
    toast("大图快捷删除失败：" + e.message);
  } finally {
    lbNavBusy = false;
  }
}

async function lbToggleStar() {
  const d = lbState.detail;
  if (!d) return;
  const next = !d.star;
  await postJSON("/luori/api/star", { id: d.id, star: next });
  if (!lbState.detail || lbState.detail.id !== d.id) return;
  lbState.detail.star = next;
  const row = state.items.find((x) => x.id === d.id);
  if (row) row.star = next;
  if (state.detail && state.detail.id === d.id) {
    state.detail.star = next;
    $("btnStar").textContent = next ? "★ 已加星标（点击取消）" : "☆ 加星标";
  }
  renderCards();
  if (state.starOnly) loadList(true);
  toast(next ? "大图快捷键 S：已加星标" : "大图快捷键 S：已取消星标", 1300);
}

function canHandleLightboxHotkeys() {
  if ($("lightbox").classList.contains("hidden") || !lbState.detail) return false;
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) return false;
  if (document.querySelectorAll(".modal-mask:not(.hidden)").length > 0) return false;
  if (!$("cardCtxMenu").classList.contains("hidden")) return false;
  return true;
}

function handleLightboxHotkeys(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) {
    const canUndo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "z" || e.key === "Z");
    if (canUndo && canHandleLightboxHotkeys()) { e.preventDefault(); undoReviewTrash(); }
    return;
  }
  if (!canHandleLightboxHotkeys()) return;
  if (e.key === "ArrowLeft") { e.preventDefault(); stepLightboxCard(-1); return; }
  if (e.key === "ArrowRight") { e.preventDefault(); stepLightboxCard(1); return; }
  if (e.key === "ArrowUp") { e.preventDefault(); stepLightboxImage(-1); return; }
  if (e.key === "ArrowDown") { e.preventDefault(); stepLightboxImage(1); return; }
  if (e.repeat) return;
  const k = e.key;
  if (k === "s" || k === "S") {
    e.preventDefault();
    lbToggleStar().catch((err) => toast("星标失败：" + err.message));
  } else if (k === "Delete") {
    e.preventDefault();
    lbTrashCurrent();
  } else if (k === "u" || k === "U") {
    e.preventDefault();
    undoReviewTrash();
  }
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
  const listIdx = state.items.findIndex((x) => x.id === d.id);
  const listPosTxt = listIdx >= 0 ? `列表第 ${(state.page - 1) * state.size + listIdx + 1} 张 · ` : "";
  const stgTxt = imgs.length > 1 ? `阶段 ${lbState.pos + 1}/${imgs.length}（↑/↓切阶段）· ` : "";
  $("lbFoot").textContent = `${im.w && im.h ? im.w + " × " + im.h + " · " : ""}${fmtBytes(im.bytes)} · ${listPosTxt}${stgTxt}←/→ 切上下张卡片 · Del 回收站 · S 星标 · Ctrl+Z 撤销 · 滚轮缩放 · 左键拖图 · 双击1:1/适应 · Esc 关闭` + (isGlobalNsfwBlurOn() && d.nsfw ? " · 已遵循 NSFW 模糊规则" : "");
  const multi = imgs.length > 1;
  const canNavCard = state.items.length > 1 || state.pages > 1;
  $("lbPrev").classList.toggle("hidden", !canNavCard);
  $("lbNext").classList.toggle("hidden", !canNavCard);
  const stWrap = $("lbStages");
  if (stWrap) {
    stWrap.classList.toggle("hidden", !multi);
    if (multi) stWrap.innerHTML = imgs.map((im2, pi) => `<button type="button" class="lb-stage-pill ${pi === lbState.pos ? "active" : ""}" data-lb-pos="${pi}">${esc(im2.tab || ("阶段" + (pi + 1)))}</button>`).join("");
  }
  const blurred = !!(d.nsfw && isGlobalNsfwBlurOn() && !lbState.unblur && !state.unblurIds.has(d.id));
  imgEl.classList.toggle("lb-blurred", blurred);
  $("lbBlurTip").classList.toggle("hidden", !blurred);
  applyLbView();
}

$("lbStages").addEventListener("click", (e) => {
  const b = e.target.closest("[data-lb-pos]");
  if (!b) return;
  lbState.pos = Math.max(0, Math.min(Number(b.dataset.lbPos) || 0, (lbState.detail && lbState.detail.images.length || 1) - 1));
  resetLbTransform();
  renderLightbox();
});
$("lbCloseBtn").addEventListener("click", closeLightbox);
$("lbPrev").addEventListener("click", () => stepLightboxCard(-1));
$("lbNext").addEventListener("click", () => stepLightboxCard(1));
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
  const topState = $("nsfwModelTopState");
  if (topState) {
    const isLoaded = !!info.loaded;
    topState.textContent = isLoaded ? "模型已加载" : "模型未加载";
    topState.classList.toggle("on", isLoaded);
    topState.classList.toggle("off", !isLoaded);
  }
  const stText = $("nsfwModelStateText");
  if (stText) {
    if (info.downloading) stText.textContent = `AI 识别模型：正在下载 ${fmtNsfwPct(info.percent)}（来源 ${info.source || "…"}）`;
    else if (info.loading) stText.textContent = "AI 识别模型：文件已就绪，正在加载到内存/显存…";
    else if (info.installed) {
      const devTxt = info.loaded ? `已加载到${info.device === "cpu" ? "CPU 内存" : "显卡显存"}` : "当前未加载（省显存中）";
      stText.textContent = `AI 识别模型：本地已就绪 · ${devTxt}${info.use_cpu ? " · 已指定 CPU" : ""}`;
    } else stText.textContent = "AI 识别模型：未下载（首次点 AI 识别会自动下载约 328MB）";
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
  if (info.stage === "unloaded" && !info.loaded && !info.loading && Date.now() - (info.done_at || 0) * 1000 < 6000) {
    nsfwMon.lastActive = 0;
    panel.classList.add("done");
    panel.classList.remove("hidden");
    $("nsfwDlTitle").textContent = "模型卸载成功";
    $("nsfwDlPct").textContent = "已释放";
    bar.style.width = "100%";
    $("nsfwDlSub").textContent = info.unloaded === false ? "当前本就没有加载模型，显存保持释放状态（下次识别会自动加载）。" : "识别模型已从显存/内存卸载，显存已释放（下次识别时会自动重新加载）。";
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

let nsfwUnloading = false;

async function unloadNsfwModelNow() {
  if (nsfwUnloading) return;
  nsfwUnloading = true;
  const btns = [$("btnUnloadNsfwModel"), $("btnUnloadNsfwTop")].filter(Boolean);
  for (const b of btns) b.disabled = true;
  try {
    const r = await postJSON("/luori/api/nsfw_model_unload", {});
    nsfwMon.lastActive = 0;
    nsfwMon.lastInfo = r;
    renderNsfwModelStatus(r);
    toast(r.unloaded ? "模型卸载成功：已释放显存（下次识别自动重载）" : "模型卸载成功：当前本就处于未加载状态", 3000);
  } catch (e) {
    toast("卸载识别模型失败：" + e.message, 4000);
  } finally {
    for (const b of btns) b.disabled = false;
    nsfwUnloading = false;
    clearTimeout(nsfwMon.timer);
    nsfwMon.timer = setTimeout(pollNsfwModelStatus, 1500);
  }
}

$("btnUnloadNsfwModel").addEventListener("click", unloadNsfwModelNow);
if ($("btnUnloadNsfwTop")) $("btnUnloadNsfwTop").addEventListener("click", unloadNsfwModelNow);

let nsfwLoadingBtn = false;

async function loadNsfwModelNow() {
  if (nsfwLoadingBtn || nsfwUnloading) return;
  nsfwLoadingBtn = true;
  const btnTop = $("btnLoadNsfwTop");
  const btns = [btnTop, $("btnUnloadNsfwTop"), $("btnUnloadNsfwModel")].filter(Boolean);
  for (const b of btns) b.disabled = true;
  const oldTxt = btnTop ? btnTop.textContent : "";
  if (btnTop) btnTop.textContent = "加载中…";
  nsfwMon.inFlight++;
  kickNsfwMonitor();
  try {
    const r = await postJSON("/luori/api/nsfw_model_load", {});
    nsfwMon.lastInfo = r;
    nsfwMon.lastActive = Date.now();
    renderNsfwModelStatus(r);
    const devTxt = r.device === "cpu" ? "CPU 内存" : "显卡显存";
    toast(r.already_loaded ? "模型已处于加载状态（" + devTxt + "）" : "NSFW 识别模型已加载到" + devTxt, 3000);
  } catch (e) {
    toast("加载识别模型失败：" + e.message, 5000);
  } finally {
    nsfwMon.inFlight = Math.max(0, nsfwMon.inFlight - 1);
    if (btnTop) btnTop.textContent = oldTxt || "加载NSFW模型";
    for (const b of btns) b.disabled = false;
    nsfwLoadingBtn = false;
    kickNsfwMonitor();
  }
}

if ($("btnLoadNsfwTop")) $("btnLoadNsfwTop").addEventListener("click", loadNsfwModelNow);

async function refreshStorageInfo() {
  const elBox = $("storageInfoText");
  if (!elBox) return null;
  try {
    const info = await apiFetch("/luori/api/storage_info");
    const trashTotal = info.trash_files_bytes + (info.trash_bin_bytes || 0);
    elBox.textContent = `uploads/ 存档 ${fmtBytes(info.uploads_bytes)} · 缩略图 ${fmtBytes(info.thumbs_bytes)} · 回收站占用约 ${fmtBytes(trashTotal)}（${info.trash_count} 条） · 无引用残留 ${info.orphan_count} 个（${fmtBytes(info.orphan_bytes)}）`;
    return info;
  } catch (e) {
    elBox.textContent = "磁盘占用读取失败：" + e.message;
    return null;
  }
}

$("btnCleanOrphans").addEventListener("click", async () => {
  try {
    const info = await refreshStorageInfo();
    if (!info) return;
    if (!info.orphan_count) { toast("当前 uploads/ 没有无引用残留文件", 2200); return; }
    if (!confirm(`确定清理 uploads/ 中不被任何主库或回收站卡片引用的 ${info.orphan_count} 个残留文件（共 ${fmtBytes(info.orphan_bytes)}）吗？`)) return;
    const r = await postJSON("/luori/api/storage/clean_orphans", {});
    toast(`已清理残留文件 ${r.deleted} 个，释放 ${fmtBytes(r.bytes_freed)}`, 3000);
    refreshStorageInfo();
    loadList(true);
  } catch (e) { toast("清理残留失败：" + e.message); }
});

$("btnCleanExpiredTrash").addEventListener("click", async () => {
  const days = Math.max(0, parseInt($("sTrashAutoDays").value || "0", 10) || 0);
  if (!days) { toast("天数为 0 表示关闭自动清理；请先填大于 0 的天数再点清理", 3000); return; }
  if (!confirm(`确定把回收站里入站超过 ${days} 天的条目彻底移出回收站并删除库内副本（含隔离区副本）吗？不可恢复。`)) return;
  try {
    const r = await postJSON("/luori/api/trash/auto_clean", { days });
    toast(r.purged ? `已清理 ${r.purged} 条超期回收站条目` : `没有超过 ${days} 天的回收站条目`, 3000);
    refreshStorageInfo();
    loadList(true);
  } catch (e) { toast("超期清理失败：" + e.message); }
});

$("btnEmptyTrashFromSettings").addEventListener("click", async () => {
  if (!confirm("确定清空整个回收站吗？会永久删除库内副本和已隔离的 output 原图，且不可撤销。")) return;
  try {
    const r = await postJSON("/luori/api/trash/empty", { all: true });
    toast(`回收站已清空（彻底删除 ${r.purged} 条）`, 2600);
    refreshStorageInfo();
    loadList(true);
  } catch (e) { toast("清空回收站失败：" + e.message); }
});

$("btnOpenUploadsDir").addEventListener("click", async () => {
  try { await postJSON("/luori/api/open_dir", { target: "uploads" }); }
  catch (e) { toast("打开目录失败：" + e.message); }
});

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

async function refreshBackupPanel() {
  const sumEl = $("backupSummaryText");
  const listEl = $("selBackupList");
  const warnEl = $("backupBrokenWarn");
  const tWarn = $("trashBrokenWarn");
  if (!sumEl || !listEl) return;
  try {
    const info = await apiFetch("/luori/api/backups");
    warnEl.classList.toggle("hidden", !info.broken);
    if (tWarn) {
      tWarn.classList.toggle("hidden", !info.trash_broken);
      if (info.trash_broken) tWarn.textContent = "⚠ " + (info.trash_broken_msg || "trash.json 已损坏，回收站写入已被锁定保护") + "（坏文件已另存 trash.corrupt-* 副本，手动修复 trash.json 后自动恢复）";
    }
    sumEl.textContent = `已有 ${info.count} / ${info.max_backups} 份备份 · 总占用 ${fmtBytes(info.total_bytes)}（存于图库目录 backups/）`;
    const prev = listEl.value;
    if (!info.items.length) {
      listEl.innerHTML = '<option value="">暂无历史备份</option>';
    } else {
      listEl.innerHTML = info.items.map((it) =>
        `<option value="${esc(it.name)}">${esc(it.created || it.name)} · ${it.manual ? "手动" : "自动"} · ${fmtBytes(it.size)}</option>`
      ).join("");
      if (prev && info.items.some((x) => x.name === prev)) listEl.value = prev;
    }
    return info;
  } catch (e) {
    sumEl.textContent = "读取备份信息失败：" + e.message;
    return null;
  }
}

$("btnManualBackup").addEventListener("click", async () => {
  const btn = $("btnManualBackup");
  btn.disabled = true;
  try {
    const r = await postJSON("/luori/api/backups/create", {});
    toast(r.message || "备份完成", 3600);
    await refreshBackupPanel();
  } catch (e) {
    toast("手动备份失败：" + e.message, 5000);
  } finally {
    btn.disabled = false;
  }
});

$("btnOpenBackupDir").addEventListener("click", async () => {
  try {
    await postJSON("/luori/api/open_dir", { target: "backups" });
  } catch (e) { toast("打开备份目录失败：" + e.message); }
});

$("btnRestoreBackup").addEventListener("click", async () => {
  const name = $("selBackupList").value;
  if (!name) { toast("请先选择要恢复的历史备份"); return; }
  const label = $("selBackupList").selectedOptions[0] ? $("selBackupList").selectedOptions[0].textContent : name;
  if (!confirm(`确定用所选备份恢复 gallery.json 吗？\n\n所选备份：${label}\n\n1. 恢复前会自动把当前状态再备份一份，损坏文件也会另存保留。\n2. 只回退文字数据索引（卡片、提示词、参数、星标等），不会删除 uploads 里的图片文件。\n3. 备份之后才新增的卡片记录可能不在旧备份里。`)) return;
  const btn = $("btnRestoreBackup");
  btn.disabled = true;
  try {
    const r = await postJSON("/luori/api/backups/restore", { name });
    closeDetailAfterPurge();
    closeManualModalIfOpen();
    $("modalSettings").classList.add("hidden");
    await loadList(true);
    toast(`已从备份恢复（共 ${r.items} 条记录），当前状态已另存备份`, 6000);
  } catch (e) {
    toast("恢复备份失败：" + e.message, 6000);
  } finally {
    btn.disabled = false;
  }
});

function closeManualModalIfOpen() {
  if ($("modalManual") && !$("modalManual").classList.contains("hidden")) closeManualModal();
}

function renderSimBanner() {
  const b = $("simBanner");
  if (!b) return;
  b.classList.toggle("hidden", !state.simId);
  if (state.simId) {
    $("simRefText").textContent = "#" + String(state.simId).slice(-10);
    $("selSimTh").value = String(state.simTh);
  }
  if ($("btnSimClean")) $("btnSimClean").classList.toggle("hidden", state.view === "trash");
}

async function startSimilarFor(id) {
  if (!id) return;
  const th = Number($("selSimTh").value) || state.simTh || 14;
  if (state.view === "trash") switchView("main");
  state.simId = id;
  state.simTh = th;
  state.page = 1;
  renderSimBanner();
  const d = await loadList();
  if (!state.simId) return;
  const cnt = d ? d.total_filtered : state.items.length;
  toast(cnt ? `已按画面找到 ${cnt} 张相似图（不含参考图本身，可切换上方「相似范围」调整严格度）` : "没找到高度相似的图，可把上方「相似范围」调宽一点试试", 4200);
}

$("btnSimFind").addEventListener("click", () => { if (state.detail) startSimilarFor(state.detail.id); });
$("btnExitSim").addEventListener("click", () => {
  state.simId = null;
  state.page = 1;
  renderSimBanner();
  loadList();
});
$("selSimTh").addEventListener("change", (e) => {
  state.simTh = Number(e.target.value) || 14;
  state.page = 1;
  loadList();
});

const simCleanState = { groups: [], checked: new Set(), loaded: false };

function updateSimCleanCount() {
  const n = simCleanState.checked.size;
  $("simCleanSelCount").textContent = "已选 " + n + " 张（来自 " + simCleanState.groups.length + " 个相似组）";
  const btn = $("btnSimTrashSel");
  btn.disabled = n === 0;
  const useTrash = !state.settings || state.settings.use_trash !== false;
  btn.textContent = useTrash ? `移入回收站选中项 (${n})` : `直接删除选中项 (${n}，回收站已关)`;
}

function renderSimCleanGroups() {
  const wrap = $("simCleanGroups");
  if (!simCleanState.groups.length) {
    wrap.innerHTML = '<div style="padding:30px;text-align:center;color:#b5a8cf">当前范围内没有发现成组的高度相似图（或图片太少）。如果你只是想找某张图的相似图，请用卡片右键「找相似图」。</div>';
    updateSimCleanCount();
    return;
  }
  wrap.innerHTML = simCleanState.groups.map((g, gi) => {
    const cards = g.items.map((it) => {
      const checked = simCleanState.checked.has(it.id);
      const w = it.w || 0, h = it.h || 0;
      const keepTag = it.id === g.keep ? '<span class="sim-keep-tag">推荐保留</span>' : "";
      const starTag = it.star ? '<span class="sim-star-tag" title="星标图：不会被自动勾选">★</span>' : "";
      return `<div class="sim-item ${checked ? "checked" : ""}" data-simcard="${esc(it.id)}" title="点击看大图预览；勾选左上角框选中">
        <div class="sim-item-thumb">
          <input type="checkbox" class="sim-item-chk" data-simchk="${esc(it.id)}" ${checked ? "checked" : ""}>
          ${it.thumb_url ? `<img loading="lazy" draggable="false" src="${esc(it.thumb_url)}" alt="">` : "<span>无缩略图</span>"}
          ${keepTag}${starTag}
        </div>
        <div class="sim-item-info">
          <div>${w && h ? w + " × " + h : "尺寸未知"} · ${fmtBytes(it.file_bytes || 0)}</div>
          <div style="color:#9e91bc">#${esc(String(it.id).slice(-8))} · ${esc(it.model_tag || it.source || "")}</div>
        </div>
      </div>`;
    }).join("");
    return `<div class="sim-group">
      <div class="sim-group-head">
        <span>第 ${gi + 1} 组 · ${g.items.length} 张相似</span>
        <button type="button" class="btn mini" data-simgroup-rec="${gi}">本组恢复推荐勾选</button>
        <button type="button" class="btn mini" data-simgroup-none="${gi}">本组不选</button>
      </div>
      <div class="sim-group-items">${cards}</div>
    </div>`;
  }).join("");
  updateSimCleanCount();
}

function applySimGroupRec(g) {
  for (const id of g.default_check) simCleanState.checked.add(id);
}

let simCleanReqSeq = 0;

async function loadSimCleanGroups() {
  const mySeq = ++simCleanReqSeq;
  const th = Number($("selCleanTh").value) || 6;
  $("simCleanSummary").textContent = "正在计算图像哈希并分组（首次计算稍等几秒）…";
  $("simCleanGroups").innerHTML = '<div style="padding:30px;text-align:center;color:#b5a8cf">分析中…</div>';
  $("btnSimTrashSel").disabled = true;
  try {
    const r = await apiFetch(`/luori/api/similar_groups?view=${encodeURIComponent(state.view)}&threshold=${th}`);
    if (mySeq !== simCleanReqSeq || $("modalSimClean").classList.contains("hidden")) return;
    simCleanState.groups = r.groups || [];
    simCleanState.checked = new Set();
    for (const g of simCleanState.groups) for (const id of g.default_check) simCleanState.checked.add(id);
    simCleanState.loaded = true;
    $("simCleanSummary").textContent = `已扫描 ${r.scanned} 张非回收站图片，发现 ${r.group_count} 组相似图（分组阈值：画面差值 ≤ ${r.threshold}/64，数字越小越严格）`;
    renderSimCleanGroups();
  } catch (e) {
    if (mySeq !== simCleanReqSeq) return;
    $("simCleanSummary").textContent = "扫描失败：" + e.message;
    $("simCleanGroups").innerHTML = "";
  }
}

$("btnSimClean").addEventListener("click", () => {
  $("modalSimClean").classList.remove("hidden");
  loadSimCleanGroups();
});
$("btnSimRegroup").addEventListener("click", loadSimCleanGroups);
$("selCleanTh").addEventListener("change", loadSimCleanGroups);

$("btnSimRecommend").addEventListener("click", () => {
  simCleanState.checked.clear();
  for (const g of simCleanState.groups) applySimGroupRec(g);
  renderSimCleanGroups();
});
$("btnSimUncheckAll").addEventListener("click", () => {
  simCleanState.checked.clear();
  renderSimCleanGroups();
});

$("simCleanGroups").addEventListener("click", (e) => {
  const chk = e.target.closest("[data-simchk]");
  if (chk) {
    e.stopPropagation();
    const id = chk.dataset.simchk;
    if (chk.checked) simCleanState.checked.add(id); else simCleanState.checked.delete(id);
    const card = chk.closest(".sim-item");
    if (card) card.classList.toggle("checked", chk.checked);
    updateSimCleanCount();
    return;
  }
  const recBtn = e.target.closest("[data-simgroup-rec]");
  if (recBtn) {
    const gi = Number(recBtn.dataset.simgroupRec);
    const g = simCleanState.groups[gi];
    if (g) {
      const gIds = new Set(g.ids);
      for (const id of [...simCleanState.checked]) if (gIds.has(id)) simCleanState.checked.delete(id);
      applySimGroupRec(g);
      renderSimCleanGroups();
    }
    return;
  }
  const noneBtn = e.target.closest("[data-simgroup-none]");
  if (noneBtn) {
    const gi = Number(noneBtn.dataset.simgroupNone);
    const g = simCleanState.groups[gi];
    if (g) for (const id of g.ids) simCleanState.checked.delete(id);
    renderSimCleanGroups();
    return;
  }
  const card = e.target.closest("[data-simcard]");
  if (card) openLightboxForId(card.dataset.simcard, 0);
});

$("btnSimTrashSel").addEventListener("click", async () => {
  const ids = [...simCleanState.checked];
  if (!ids.length) return;
  const useTrash = !state.settings || state.settings.use_trash !== false;
  const msg = useTrash
    ? `确定把选中的 ${ids.length} 张相似图移入回收站吗？\n（之后可在回收站恢复，也可在详情面板按 Ctrl+Z 撤销本次批量操作）`
    : `【警告】回收站已关闭！确定直接删除选中的 ${ids.length} 张图的库内副本吗？（不进回收站，无法直接恢复卡片）`;
  if (!confirm(msg)) return;
  const btn = $("btnSimTrashSel");
  btn.disabled = true;
  try {
    const r = await postJSON("/luori/api/trash", { ids });
    if (r.trashed && ids.length) {
      reviewUndoStack.push(ids.slice());
      if (reviewUndoStack.length > 20) reviewUndoStack.shift();
    }
    closeDetailSilentIfMatch(ids.find((x) => state.detail && state.detail.id === x) || "");
    $("modalSimClean").classList.add("hidden");
    await loadList(true);
    toast(useTrash ? `已将 ${r.moved} 张相似图移入回收站（按 Ctrl+Z 可撤销）` : `已删除 ${r.purged} 项`, 4600);
  } catch (e) {
    toast("批量移入回收站失败：" + e.message);
    updateSimCleanCount();
  }
});

const cmpIds = [];
const cmpCache = new Map();
const cmpCurIdx = {};
const cmpPaneView = {
  A: { orig: false, curW: 0, panX: 0, panY: 0 },
  B: { orig: false, curW: 0, panX: 0, panY: 0 },
};
let cmpSlotA = null;
let cmpSlotB = null;
state.compareMode = false;
const cmpClickTrack = { id: null, at: 0, prevInPool: false };

function cmpThumbFor(id) {
  const it = state.items.find((x) => x.id === id);
  if (it && it.thumb_url) return it.thumb_url;
  const d = cmpCache.get(id);
  if (d && d.images && d.images[0]) return d.images[0].thumb || d.images[0].url;
  return "";
}

function syncCmpCardBadges() {
  for (const card of document.querySelectorAll("#grid .card")) {
    const id = card.dataset.id;
    const ord = state.compareMode ? cmpIds.indexOf(id) : -1;
    card.classList.toggle("cmp-picked", ord >= 0);
    let b = card.querySelector(".cmp-order-badge");
    if (state.compareMode && !b) {
      const wrap = card.querySelector(".thumb-wrap");
      if (wrap) {
        b = document.createElement("span");
        b.className = "cmp-order-badge";
        wrap.insertBefore(b, wrap.firstChild);
      }
    }
    if (b) {
      if (!state.compareMode) b.remove();
      else {
        b.textContent = ord >= 0 ? "对比 " + (ord + 1) : "＋对比";
        b.classList.toggle("on", ord >= 0);
      }
    }
  }
}

function renderCmpModeBar() {
  const cnt = $("cmpModeCount");
  if (!cnt) return;
  cnt.textContent = cmpIds.length + "/4";
  $("btnCmpModeStart").disabled = cmpIds.length < 2;
  $("btnCmpModeStart").textContent = cmpIds.length >= 2 ? `开始对比 (${cmpIds.length})` : "开始对比（需≥2张）";
  $("cmpModeThumbs").innerHTML = cmpIds.map((id, i) => {
    const th = cmpThumbFor(id);
    return th ? `<img src="${esc(th)}" data-cmpbar-remove="${esc(id)}" title="第 ${i + 1} 张：点此移出对比池">` : "";
  }).join("");
}

async function addToCompare(id) {
  if (!id) return;
  if (cmpIds.includes(id)) { toast("这张图已经在对比池里了", 1600); return; }
  if (cmpIds.length >= 4) { toast("最多同时对比 4 张，先取消一张再加入", 2400); return; }
  cmpIds.push(id);
  renderCompareTray();
  try {
    const d = await apiFetch("/luori/api/detail?id=" + encodeURIComponent(id));
    cmpCache.set(id, d);
    renderCompareTray();
  } catch (e) {
    removeFromCompare(id);
    toast("读取对比图片失败：" + e.message);
  }
}

function removeFromCompare(id) {
  let i = cmpIds.indexOf(id);
  while (i >= 0) { cmpIds.splice(i, 1); i = cmpIds.indexOf(id); }
  if (!$("modalCompare").classList.contains("hidden")) {
    if (cmpIds.length < 2) closeCompareModal();
    else renderCompareLayout();
  }
  renderCompareTray();
}

function toggleCompare(id) {
  if (cmpIds.includes(id)) removeFromCompare(id);
  else addToCompare(id);
}

function renderCompareTray() {
  const tray = $("compareTray");
  if (tray) {
    tray.classList.toggle("hidden", state.compareMode || cmpIds.length === 0);
    $("cmpTrayCount").textContent = cmpIds.length + "/4";
    $("btnStartCompare").disabled = cmpIds.length < 2;
    $("btnStartCompare").textContent = cmpIds.length >= 2 ? `开始对比 (${cmpIds.length})` : "开始对比（需≥2张）";
    $("cmpTrayThumbs").innerHTML = cmpIds.map((id, i) => {
      const th = cmpThumbFor(id);
      return `<div class="cmp-chip" title="对比第 ${i + 1} 张：${esc(id)}">
        ${th ? `<img src="${esc(th)}" alt="">` : `<div style="width:64px;height:52px;background:#120d1c;border-radius:6px"></div>`}
        <button type="button" class="cmp-chip-x" data-cmp-remove="${esc(id)}" title="移出对比">✕</button>
      </div>`;
    }).join("");
  }
  renderCmpModeBar();
  syncCmpCardBadges();
}

function setCompareMode(on) {
  state.compareMode = !!on;
  if ($("chkCompareMode")) $("chkCompareMode").checked = state.compareMode;
  if ($("cmpModeBar")) $("cmpModeBar").classList.toggle("hidden", !state.compareMode);
  if (!state.compareMode) {
    cmpIds.length = 0;
    cmpClickTrack.id = null;
    cmpClickTrack.at = 0;
    closeCompareModal();
  }
  renderCompareTray();
}

$("chkCompareMode").addEventListener("change", (e) => setCompareMode(e.target.checked));
$("btnCmpModeClear").addEventListener("click", () => { cmpIds.length = 0; renderCompareTray(); });
$("btnCmpModeDone").addEventListener("click", () => setCompareMode(false));
$("btnCmpModeStart").addEventListener("click", openCompareModal);
$("cmpModeBar").addEventListener("click", (e) => {
  const rm = e.target.closest("[data-cmpbar-remove]");
  if (rm) removeFromCompare(rm.dataset.cmpbarRemove);
});

$("compareTray").addEventListener("click", (e) => {
  const rm = e.target.closest("[data-cmp-remove]");
  if (rm) removeFromCompare(rm.dataset.cmpRemove);
});
$("btnClearCompare").addEventListener("click", () => { cmpIds.length = 0; renderCompareTray(); });
$("btnStartCompare").addEventListener("click", openCompareModal);
$("btnAddCompare").addEventListener("click", () => { if (state.detail) addToCompare(state.detail.id); });
$("cmpClose").addEventListener("click", closeCompareModal);

function closeCompareModal() {
  $("modalCompare").classList.add("hidden");
}

function splitPromptTerms(text) {
  return String(text || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean);
}

function renderCmpPromptBlock(text, baseTerms, isBase) {
  const terms = splitPromptTerms(text);
  if (isBase) return `<div class="cmp-prompt">${esc(terms.join("，")) || "（空）"}</div>`;
  const baseSet = new Set(baseTerms);
  const curSet = new Set(terms);
  const body = terms.map((t) => baseSet.has(t) ? esc(t) : `<span class="cmp-add">${esc(t)}</span>`).join("，") || "（空）";
  const missing = [];
  for (const t of baseTerms) if (!curSet.has(t) && !missing.includes(t)) missing.push(t);
  const missHtml = missing.length ? `<div class="cmp-miss">B 相比 A 少掉的词：<span class="cmp-del">${missing.map(esc).join("</span>、<span class=\"cmp-del\">")}</span></div>` : "";
  return `<div class="cmp-prompt">${body}</div>${missHtml}`;
}

function cmpLoraText(d) {
  const list = detailLoraList(d) || [];
  const names = list.map((l) => {
    const nm = shortModelName(l.name || "") || String(l.name || "");
    const w = l.model_strength != null ? l.model_strength : (l.strength != null ? l.strength : "");
    return w !== "" ? `${nm}:${w}` : nm;
  }).filter(Boolean);
  return names.join("，");
}

function cmpParamMap(d, im) {
  const p = d.params || {};
  const st = (im && im.stage) || {};
  const pick = (k) => st[k] !== undefined && st[k] !== null && st[k] !== "" ? st[k] : (p[k] !== undefined && p[k] !== null && p[k] !== "" ? p[k] : (k === "seed" ? (d.seed || "-") : "-"));
  return {
    "模型": shortModelName(p.model) || d.model_clean || "-",
    "Seed": pick("seed"),
    "Steps": pick("steps"),
    "CFG": pick("cfg"),
    "尺寸": im && im.w && im.h ? `${im.w}×${im.h}` : (p.size || "-"),
    "采样器": pick("sampler"),
    "调度器": pick("scheduler"),
    "Denoise": pick("denoise"),
    "LoRA": cmpLoraText(d) || "-",
    "角标": d.badge || d.model_tag || "-",
  };
}

function cmpAddedTerms(curText, baseText) {
  const baseSet = new Set(splitPromptTerms(baseText));
  const out = [];
  for (const t of splitPromptTerms(curText)) if (!baseSet.has(t) && !out.includes(t)) out.push(t);
  return out;
}

function isCmpSyncOn() {
  return $("chkCmpSyncView") ? $("chkCmpSyncView").checked : true;
}

function cmpPaneEntry(slotKey) {
  const id = slotKey === "A" ? cmpSlotA : cmpSlotB;
  const d = id ? cmpCache.get(id) : null;
  if (!d || !d.images || !d.images.length) return null;
  let pos = d.images.findIndex((im) => im.idx === cmpCurIdx[id]);
  if (pos < 0) pos = 0;
  return { id, d, im: d.images[pos] || d.images[0], pos };
}

function fitWidthForPane(slotKey) {
  const pane = document.querySelector(`.cmp-pane[data-cmp-slot="${slotKey}"]`);
  const stage = pane && pane.querySelector(".cmp-pane-stage");
  const entry = cmpPaneEntry(slotKey);
  const img = stage && stage.querySelector("img");
  const natW = (entry && (entry.im.w || img && img.naturalWidth)) || 800;
  const natH = (entry && (entry.im.h || img && img.naturalHeight)) || 600;
  const availW = (stage && stage.clientWidth) || 400;
  const availH = (stage && stage.clientHeight) || 400;
  return Math.min(natW, availW, availH * (natW / natH));
}

function applyCmpPaneView(slotKey) {
  const pane = document.querySelector(`.cmp-pane[data-cmp-slot="${slotKey}"]`);
  if (!pane) return;
  const stage = pane.querySelector(".cmp-pane-stage");
  const img = stage && stage.querySelector("img");
  if (!stage || !img) return;
  const v = cmpPaneView[slotKey];
  stage.classList.toggle("orig", !!v.orig);
  stage.classList.toggle("fit", !v.orig);
  if (v.orig && v.curW > 0) {
    img.style.width = Math.round(v.curW) + "px";
    img.style.transform = `translate(${Math.round(v.panX)}px, ${Math.round(v.panY)}px)`;
  } else {
    img.style.width = "";
    img.style.transform = "";
  }
}

function setCmpPaneView(slotKey, next, skipSync = false) {
  Object.assign(cmpPaneView[slotKey], next);
  applyCmpPaneView(slotKey);
  if (!skipSync && isCmpSyncOn()) {
    const other = slotKey === "A" ? "B" : "A";
    Object.assign(cmpPaneView[other], next);
    applyCmpPaneView(other);
  }
}

function renderCmpPaneHtml(slotKey, entry) {
  const { id, d, im } = entry;
  const meta = `${im.w && im.h ? im.w + "×" + im.h + " · " : ""}${fmtBytes(im.bytes)}`;
  const tabs = d.images.length > 1 ? `<div class="cmp-pane-tabs">${d.images.map((im2, pi) =>
    `<button type="button" data-cmp-tab-slot="${slotKey}" data-cmp-tab-pos="${pi}" class="${im2.idx === im.idx ? "active" : ""}">${esc(im2.tab || "图" + (pi + 1))}</button>`).join("")}</div>` : "";
  return `<div class="cmp-pane" data-cmp-slot="${slotKey}">
    <div class="cmp-pane-head">
      <span><span class="cmp-pane-slot-tag">${slotKey}</span>#${esc(String(id).slice(-10))} ${d.star ? "★" : ""}</span>
      <span class="cmp-pane-meta">${esc(meta)}</span>
    </div>
    <div class="cmp-pane-stage fit" title="滚轮以指针为中心缩放 · 按住左键拖动 · 双击切换适应/1:1">
      <img class="cmp-pane-img" draggable="false" src="${esc(im.url || im.thumb || "")}" alt="">
      ${tabs}
    </div>
  </div>`;
}

function renderCmpSideHtml(a, b) {
  const keys = ["模型", "Seed", "Steps", "CFG", "尺寸", "采样器", "调度器", "Denoise", "LoRA", "角标"];
  const ma = cmpParamMap(a.d, a.im);
  const mb = cmpParamMap(b.d, b.im);
  const kvRows = keys.map((k) => {
    const diff = String(ma[k]) !== String(mb[k]);
    return `<div class="cmp-kv-row ${diff ? "cmp-diff-row" : ""}"><span class="k">${esc(k)}</span><span class="v">${esc(ma[k])}</span><span class="v">${esc(mb[k])}</span></div>`;
  }).join("");
  const basePosTerms = splitPromptTerms(a.d.prompt);
  const baseNegTerms = splitPromptTerms(a.d.negative);
  return `
    <div class="cmp-side-head">参数对比（A 左值 / B 右值 · 差异行黄底）</div>
    <div class="cmp-kv-head"><span>参数</span><span>A · #${esc(String(a.id).slice(-6))}</span><span>B · #${esc(String(b.id).slice(-6))}</span></div>
    <div class="cmp-kv-list">${kvRows}</div>
    <div class="cmp-sub-title">正面提示词差异（B 相对 A）</div>
    ${renderCmpPromptBlock(b.d.prompt, basePosTerms, false)}
    <div class="cmp-sub-title">负面提示词差异（B 相对 A）</div>
    ${renderCmpPromptBlock(b.d.negative, baseNegTerms, false)}
    <div class="cmp-sub-title">快捷操作</div>
    <div class="cmp-side-actions">
      <button type="button" class="btn small primary-outline" data-cmp-wf="${esc(a.id)}">恢复 A 工作流</button>
      <button type="button" class="btn small primary-outline" data-cmp-wf="${esc(b.id)}">恢复 B 工作流</button>
      <button type="button" class="btn small" data-cmp-copy="${esc(a.id)}">复制 A 正面词</button>
      <button type="button" class="btn small" data-cmp-copy="${esc(b.id)}">复制 B 正面词</button>
      <button type="button" class="btn small" data-cmp-copy-diff="1">复制 B 多出的词</button>
      <button type="button" class="btn small" data-cmp-open="${esc(a.id)}">详情打开 A</button>
      <button type="button" class="btn small" data-cmp-open="${esc(b.id)}">详情打开 B</button>
      <button type="button" class="btn small" data-cmp-star="A">${a.d.star ? "★ 取消星标 A" : "☆ 星标 A"}</button>
      <button type="button" class="btn small" data-cmp-star="B">${b.d.star ? "★ 取消星标 B" : "☆ 星标 B"}</button>
      <button type="button" class="btn small primary-outline" data-cmp-keep="A">保留 A，其余移入回收站</button>
      <button type="button" class="btn small primary-outline" data-cmp-keep="B">保留 B，其余移入回收站</button>
    </div>
    <details class="cmp-ref-details"><summary style="font-size:12px;color:#bfb3d8;cursor:pointer;margin-top:12px">查看 A 的完整提示词（基准）</summary>
      <div class="cmp-sub-title">A 正面词</div><div class="cmp-prompt cmp-ref-box">${esc(a.d.prompt || "（空）")}</div>
      <div class="cmp-sub-title">A 负面词</div><div class="cmp-prompt cmp-ref-box">${esc(a.d.negative || "（空）")}</div>
    </details>`;
}

function renderCmpStrip() {
  $("cmpStrip").innerHTML = cmpIds.map((id) => {
    const cls = id === cmpSlotA ? "cur-a" : (id === cmpSlotB ? "cur-b" : "");
    const th = cmpThumbFor(id);
    return `<div class="cmp-strip-chip ${cls}" title="#${esc(id)}">
      ${th ? `<img src="${esc(th)}" data-cmp-chip-b="${esc(id)}" title="点图放入右侧 B 槽（A 不动）" alt="">` : ""}
      <span class="cmp-strip-id">#${esc(String(id).slice(-6))}</span>
      <div class="cmp-strip-slot-btns">
        <button type="button" class="cmp-slot-mini ${id === cmpSlotA ? "on-a" : ""}" data-cmp-set-a="${esc(id)}">设A</button>
        <button type="button" class="cmp-slot-mini ${id === cmpSlotB ? "on-b" : ""}" data-cmp-set-b="${esc(id)}">设B</button>
      </div>
    </div>`;
  }).join("");
  const showPairBtns = cmpIds.length > 2;
  $("cmpPrevPair").classList.toggle("hidden", !showPairBtns);
  $("cmpNextPair").classList.toggle("hidden", !showPairBtns);
}

function renderCompareLayout() {
  const validIds = cmpIds.filter((id) => cmpCache.get(id));
  if (validIds.length < 2) { closeCompareModal(); return; }
  if (!validIds.includes(cmpSlotA)) cmpSlotA = validIds[0];
  if (!validIds.includes(cmpSlotB) || cmpSlotB === cmpSlotA) cmpSlotB = validIds.find((x) => x !== cmpSlotA);
  if (!cmpSlotB || cmpSlotB === cmpSlotA) { closeCompareModal(); return; }
  cmpCurIdx[cmpSlotA] = cmpCurIdx[cmpSlotA] ?? cmpCache.get(cmpSlotA).images[0].idx;
  cmpCurIdx[cmpSlotB] = cmpCurIdx[cmpSlotB] ?? cmpCache.get(cmpSlotB).images[0].idx;
  const a = cmpPaneEntry("A");
  const b = cmpPaneEntry("B");
  $("cmpTitle").textContent = `图像对比（共选 ${cmpIds.length} 张 · 当前 A 左 / B 右）`;
  renderCmpStrip();
  $("cmpMainPanes").innerHTML = renderCmpPaneHtml("A", a) + renderCmpPaneHtml("B", b);
  $("cmpSidePanel").innerHTML = renderCmpSideHtml(a, b);
  applyCmpPaneView("A");
  applyCmpPaneView("B");
}

function resetBothCmpView() {
  setCmpPaneView("A", { orig: false, curW: 0, panX: 0, panY: 0 }, true);
  setCmpPaneView("B", { orig: false, curW: 0, panX: 0, panY: 0 }, true);
}

function setCmpSlot(slotKey, id) {
  if (!id || !cmpIds.includes(id)) return;
  if (slotKey === "A") {
    if (id === cmpSlotB) cmpSlotB = cmpSlotA;
    cmpSlotA = id;
  } else {
    if (id === cmpSlotA) cmpSlotA = cmpSlotB;
    cmpSlotB = id;
  }
  if (cmpSlotA === cmpSlotB) cmpSlotB = cmpIds.find((x) => x !== cmpSlotA) || cmpSlotB;
  cmpCurIdx[id] = cmpCache.get(id).images[0].idx;
  resetBothCmpView();
  renderCompareLayout();
}

async function openCompareModal() {
  if (cmpIds.length < 2) { toast("请先选择至少 2 张图加入对比"); return; }
  const ids = cmpIds.slice();
  const loaded = await Promise.all(ids.map((id) => apiFetch("/luori/api/detail?id=" + encodeURIComponent(id)).catch(() => null)));
  const items = loaded.filter(Boolean);
  if (items.length < 2) { toast("有卡片读取失败，剩余不足 2 张，无法对比"); return; }
  for (const d of items) {
    cmpCache.set(d.id, d);
    cmpCurIdx[d.id] = d.images[0] ? d.images[0].idx : 0;
  }
  cmpSlotA = items[0].id;
  cmpSlotB = items[1].id;
  $("modalCompare").classList.remove("hidden");
  resetBothCmpView();
  renderCompareLayout();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

$("cmpZoomIn").addEventListener("click", () => {
  for (const s of ["A", "B"]) {
    const v = cmpPaneView[s];
    const curW = v.orig && v.curW > 0 ? v.curW : fitWidthForPane(s);
    setCmpPaneView(s, { orig: true, curW: Math.min(12000, Math.round(curW * 1.25)), panX: v.panX, panY: v.panY }, true);
  }
});
$("cmpZoomOut").addEventListener("click", () => {
  for (const s of ["A", "B"]) {
    const v = cmpPaneView[s];
    const curW = v.orig && v.curW > 0 ? v.curW : fitWidthForPane(s);
    const nextW = Math.round(curW / 1.25);
    if (nextW <= fitWidthForPane(s) * 1.03) setCmpPaneView(s, { orig: false, curW: 0, panX: 0, panY: 0 }, true);
    else setCmpPaneView(s, { orig: true, curW: nextW, panX: v.panX, panY: v.panY }, true);
  }
});
$("cmpZoomReset").addEventListener("click", resetBothCmpView);
$("cmpOrigBtn").addEventListener("click", () => {
  for (const s of ["A", "B"]) {
    const entry = cmpPaneEntry(s);
    const natW = (entry && entry.im.w) || (entry && entry.im.naturalWidth) || 1200;
    setCmpPaneView(s, { orig: true, curW: natW, panX: 0, panY: 0 }, true);
  }
});
$("cmpSwapAB").addEventListener("click", () => {
  const t = cmpSlotA; cmpSlotA = cmpSlotB; cmpSlotB = t;
  renderCompareLayout();
});
for (const [btnId, dir] of [["cmpPrevPair", -1], ["cmpNextPair", 1]]) {
  $(btnId).addEventListener("click", () => {
    const n = cmpIds.length;
    if (n < 3) return;
    const ia = Math.max(0, cmpIds.indexOf(cmpSlotA));
    cmpSlotA = cmpIds[(ia + dir + n) % n];
    cmpSlotB = cmpIds[(ia + dir + 1 + n) % n];
    cmpCurIdx[cmpSlotA] = cmpCache.get(cmpSlotA).images[0].idx;
    cmpCurIdx[cmpSlotB] = cmpCache.get(cmpSlotB).images[0].idx;
    resetBothCmpView();
    renderCompareLayout();
  });
}

$("cmpStrip").addEventListener("click", (e) => {
  const sa = e.target.closest("[data-cmp-set-a]");
  if (sa) { setCmpSlot("A", sa.dataset.cmpSetA); return; }
  const sb = e.target.closest("[data-cmp-set-b]");
  if (sb) { setCmpSlot("B", sb.dataset.cmpSetB); return; }
  const chipB = e.target.closest("[data-cmp-chip-b]");
  if (chipB) setCmpSlot("B", chipB.dataset.cmpChipB);
});

$("cmpMainPanes").addEventListener("click", (e) => {
  const tab = e.target.closest("[data-cmp-tab-slot]");
  if (!tab) return;
  const slotKey = tab.dataset.cmpTabSlot;
  const d = cmpCache.get(slotKey === "A" ? cmpSlotA : cmpSlotB);
  if (!d || !d.images[Number(tab.dataset.cmpTabPos)]) return;
  cmpCurIdx[d.id] = d.images[Number(tab.dataset.cmpTabPos)].idx;
  renderCompareLayout();
});

$("cmpSidePanel").addEventListener("click", async (e) => {
  const wfBtn = e.target.closest("[data-cmp-wf]");
  if (wfBtn) { restoreWorkflowFor(wfBtn.dataset.cmpWf, cmpCurIdx[wfBtn.dataset.cmpWf] || 0); return; }
  const cpBtn = e.target.closest("[data-cmp-copy]");
  if (cpBtn) {
    const d = cmpCache.get(cpBtn.dataset.cmpCopy);
    if (d) copyText(d.prompt || "", "正面词");
    return;
  }
  if (e.target.closest("[data-cmp-copy-diff]")) {
    const a = cmpPaneEntry("A");
    const b = cmpPaneEntry("B");
    if (!a || !b) return;
    const adds = [...cmpAddedTerms(b.d.prompt, a.d.prompt), ...cmpAddedTerms(b.d.negative, a.d.negative)];
    copyText(adds.join(", "), "B 多出的词");
    return;
  }
  const openBtn = e.target.closest("[data-cmp-open]");
  if (openBtn) {
    const id = openBtn.dataset.cmpOpen;
    closeCompareModal();
    const inItems = state.items.some((x) => x.id === id);
    if (!inItems) {
      state.page = 1;
      state.q = "";
      $("inpSearch").value = "";
      state.simId = null;
      renderSimBanner();
      await loadList(true);
    }
    await openDetail(id);
    return;
  }
  const starSlotBtn = e.target.closest("[data-cmp-star]");
  if (starSlotBtn) {
    await starCmpSlot(starSlotBtn.dataset.cmpStar, starSlotBtn);
    return;
  }
  const keepBtn = e.target.closest("[data-cmp-keep]");
  if (keepBtn) await keepOnlyFromCompare(keepBtn.dataset.cmpKeep, keepBtn);
});

function refreshCmpSidePanel() {
  if ($("modalCompare").classList.contains("hidden")) return;
  const a = cmpPaneEntry("A");
  const b = cmpPaneEntry("B");
  if (!a || !b) return;
  const sc = $("cmpSidePanel").scrollTop;
  $("cmpSidePanel").innerHTML = renderCmpSideHtml(a, b);
  $("cmpSidePanel").scrollTop = sc;
}

async function starCmpSlot(slotKey, btn) {
  const id = slotKey === "A" ? cmpSlotA : cmpSlotB;
  const d = cmpCache.get(id);
  if (!id || !d) return;
  const next = !d.star;
  if (btn) btn.disabled = true;
  try {
    await postJSON("/luori/api/star", { id, star: next });
    d.star = next;
    const it = state.items.find((x) => x.id === id);
    if (it) { it.star = next; renderCards(); }
    if (state.detail && state.detail.id === id) {
      state.detail.star = next;
      $("btnStar").textContent = next ? "★ 已加星标（点击取消）" : "☆ 加星标";
    }
    refreshCmpSidePanel();
    toast(next ? "已给当前槽位加星标" : "已取消当前槽位星标", 1800);
  } catch (err) {
    toast("星标失败：" + err.message);
    if (btn) btn.disabled = false;
  }
}

async function keepOnlyFromCompare(slotKey, btn) {
  const keepId = slotKey === "A" ? cmpSlotA : cmpSlotB;
  if (!keepId) return;
  if (state.settings && state.settings.use_trash === false) {
    toast("回收站已关闭：为防止批量误删不可恢复，已拦截「其余移入回收站」。请先在设置里开启回收站。", 4200);
    return;
  }
  const others = cmpIds.filter((id) => id !== keepId && !(cmpCache.get(id) && cmpCache.get(id).trashed));
  if (!others.length) {
    toast("其余对比图已在回收站或不存在，没有需要移走的卡片", 2400);
    return;
  }
  if (btn) btn.disabled = true;
  try {
    const r = await postJSON("/luori/api/trash", { ids: others });
    const movedIds = Array.isArray(r.moved_ids) ? r.moved_ids : (r.trashed ? others : []);
    if (movedIds.length) {
      reviewUndoStack.push(movedIds.slice());
      if (reviewUndoStack.length > 20) reviewUndoStack.shift();
    }
    const movedSet = new Set(movedIds);
    for (let i = cmpIds.length - 1; i >= 0; i--) {
      if (movedSet.has(cmpIds[i])) { cmpCache.delete(cmpIds[i]); cmpIds.splice(i, 1); }
    }
    closeCompareModal();
    if (state.detail && movedSet.has(state.detail.id)) closeDetailAfterPurge();
    if (lbState.detail && movedSet.has(lbState.detail.id)) closeLightbox();
    await loadList(true);
    renderCompareTray();
    toast(`已保留 ${slotKey}，其余 ${movedIds.length} 张移入回收站 · 按 Ctrl+Z 或 U 撤销恢复`, 4200);
  } catch (err) {
    toast("保留筛选失败：" + err.message, 3600);
    if (btn) btn.disabled = false;
  }
}

$("cmpMainPanes").addEventListener("wheel", (e) => {
  const stage = e.target.closest(".cmp-pane-stage");
  if (!stage || e.target.closest("button")) return;
  e.preventDefault();
  const slotKey = stage.closest(".cmp-pane").dataset.cmpSlot;
  const img = stage.querySelector("img");
  if (!img) return;
  const v = cmpPaneView[slotKey];
  const rect = img.getBoundingClientRect();
  const curW = rect.width || img.naturalWidth || 800;
  const nextW = Math.max(80, Math.min(12000, Math.round(curW * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
  const fitW = fitWidthForPane(slotKey);
  if (e.deltaY > 0 && nextW <= fitW * 1.03) {
    setCmpPaneView(slotKey, { orig: false, curW: 0, panX: 0, panY: 0 });
    return;
  }
  const ratioX = curW > 0 ? (e.clientX - rect.left) / (rect.width || 1) : 0.5;
  const ratioY = rect.height > 0 ? (e.clientY - rect.top) / (rect.height || 1) : 0.5;
  const nextH = rect.height * (nextW / (curW || 1));
  const sr = stage.getBoundingClientRect();
  const newLeft = e.clientX - ratioX * nextW;
  const newTop = e.clientY - ratioY * nextH;
  const panX = (newLeft + nextW / 2) - (sr.left + sr.width / 2);
  const panY = (newTop + nextH / 2) - (sr.top + sr.height / 2);
  setCmpPaneView(slotKey, { orig: true, curW: nextW, panX, panY });
}, { passive: false });

const cmpDrag = { active: false, moved: false, slot: null, el: null, sx: 0, sy: 0, startX: 0, startY: 0, pid: null };

$("cmpMainPanes").addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const stage = e.target.closest(".cmp-pane-stage");
  if (!stage || e.target.closest("button")) return;
  const slotKey = stage.closest(".cmp-pane").dataset.cmpSlot;
  cmpDrag.active = true;
  cmpDrag.moved = false;
  cmpDrag.slot = slotKey;
  cmpDrag.el = stage;
  cmpDrag.sx = e.clientX;
  cmpDrag.sy = e.clientY;
  cmpDrag.startX = cmpPaneView[slotKey].panX;
  cmpDrag.startY = cmpPaneView[slotKey].panY;
  cmpDrag.pid = e.pointerId;
});

$("cmpMainPanes").addEventListener("pointermove", (e) => {
  if (!cmpDrag.active || e.pointerId !== cmpDrag.pid) return;
  const dx = e.clientX - cmpDrag.sx;
  const dy = e.clientY - cmpDrag.sy;
  if (!cmpDrag.moved && Math.hypot(dx, dy) < 4) return;
  const slotKey = cmpDrag.slot;
  const v = cmpPaneView[slotKey];
  if (!cmpDrag.moved) {
    cmpDrag.moved = true;
    try { cmpDrag.el.setPointerCapture(e.pointerId); } catch {}
    if (!v.orig) v.curW = cmpDrag.el.querySelector("img").getBoundingClientRect().width || fitWidthForPane(slotKey);
    cmpDrag.el.classList.add("dragging");
  }
  e.preventDefault();
  const curW = v.curW || fitWidthForPane(slotKey);
  const sr = cmpDrag.el.getBoundingClientRect();
  const maxX = curW / 2 + sr.width / 2 - 40;
  const maxY = curW * 1.5 / 2 + sr.height / 2 - 40;
  v.orig = true;
  v.panX = Math.max(-maxX, Math.min(maxX, cmpDrag.startX + dx));
  v.panY = Math.max(-maxY, Math.min(maxY, cmpDrag.startY + dy));
  setCmpPaneView(slotKey, { orig: true, curW: v.curW, panX: v.panX, panY: v.panY });
});

function endCmpDrag(e) {
  if (!cmpDrag.active) return;
  if (e && e.pointerId !== undefined && e.pointerId !== cmpDrag.pid) return;
  try { if (cmpDrag.el && e && e.pointerId !== undefined) cmpDrag.el.releasePointerCapture(e.pointerId); } catch {}
  if (cmpDrag.el) cmpDrag.el.classList.remove("dragging");
  cmpDrag.active = false;
  cmpDrag.pid = null;
  cmpDrag.el = null;
}
$("cmpMainPanes").addEventListener("pointerup", endCmpDrag);
$("cmpMainPanes").addEventListener("pointercancel", endCmpDrag);

$("cmpMainPanes").addEventListener("dblclick", (e) => {
  const stage = e.target.closest(".cmp-pane-stage");
  if (!stage || e.target.closest("button")) return;
  e.preventDefault();
  const slotKey = stage.closest(".cmp-pane").dataset.cmpSlot;
  if (cmpPaneView[slotKey].orig) setCmpPaneView(slotKey, { orig: false, curW: 0, panX: 0, panY: 0 });
  else {
    const entry = cmpPaneEntry(slotKey);
    const natW = (entry && entry.im.w) || 1200;
    setCmpPaneView(slotKey, { orig: true, curW: natW, panX: 0, panY: 0 });
  }
});

const reviewUndoStack = [];
let reviewBusy = false;

function canHandleDetailHotkeys() {
  if (!state.detail || $("detailBody").classList.contains("hidden")) return false;
  if (state.editMode || state.detailDirty) return false;
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) return false;
  if (document.querySelectorAll(".modal-mask:not(.hidden)").length > 0) return false;
  if (!$("lightbox").classList.contains("hidden")) return false;
  if (!$("cardCtxMenu").classList.contains("hidden")) return false;
  return true;
}

async function stepDetailReview(step) {
  if (reviewBusy || !state.detail) return;
  reviewBusy = true;
  try {
    const curId = state.detail.id;
    let idx = state.items.findIndex((x) => x.id === curId);
    if (idx === -1) idx = step > 0 ? -1 : 0;
    let nextIdx = idx + step;
    if (nextIdx >= state.items.length) {
      if (state.page < state.pages) {
        state.page += 1;
        await loadList(true);
        nextIdx = 0;
      } else { toast("已经是最后一张了", 1500); return; }
    } else if (nextIdx < 0) {
      if (state.page > 1) {
        state.page -= 1;
        await loadList(true);
        nextIdx = state.items.length - 1;
      } else { toast("已经是第一张了", 1500); return; }
    }
    const target = state.items[Math.max(0, Math.min(nextIdx, state.items.length - 1))];
    if (target) {
      await openDetail(target.id);
      $("detailPane").scrollTop = 0;
    }
  } finally {
    reviewBusy = false;
  }
}

async function toggleDetailStarHotkey() {
  const d = state.detail;
  if (!d) return;
  const next = !d.star;
  await postJSON("/luori/api/star", { id: d.id, star: next });
  if (!state.detail || state.detail.id !== d.id) return;
  state.detail.star = next;
  $("btnStar").textContent = next ? "★ 已加星标（点击取消）" : "☆ 加星标";
  const row = state.items.find((x) => x.id === d.id);
  if (row) row.star = next;
  renderCards();
  if (state.starOnly) loadList(true);
  toast(next ? "快捷键 S：已加星标" : "快捷键 S：已取消星标", 1300);
}

async function reviewTrashCurrent() {
  if (!state.detail || reviewBusy) return;
  if (state.view === "trash") { toast("回收站视图下已禁用 Del 快捷键，避免误操作", 2200); return; }
  const useTrash = !state.settings || state.settings.use_trash !== false;
  if (!useTrash) { toast("回收站已关闭：为防止不可恢复，已禁用键盘快捷删除（请用右键菜单手动确认）", 3400); return; }
  reviewBusy = true;
  const d = state.detail;
  const idx = state.items.findIndex((x) => x.id === d.id);
  try {
    const r = await postJSON("/luori/api/trash", { ids: [d.id] });
    if (r.trashed) {
      reviewUndoStack.push([d.id]);
      if (reviewUndoStack.length > 20) reviewUndoStack.shift();
    }
    closeDetailAfterPurge();
    await loadList(true);
    let target = null;
    if (state.items.length) {
      target = state.items[Math.min(Math.max(0, idx), state.items.length - 1)];
    } else if (state.page > 1) {
      state.page -= 1;
      await loadList(true);
      target = state.items[state.items.length - 1] || null;
    }
    if (target) {
      await openDetail(target.id);
      $("detailPane").scrollTop = 0;
    }
    toast(r.trashed ? "已移入回收站并切到下一张 · Ctrl+Z 或 U 撤销恢复" : "已直接删除（未进回收站）", 2400);
  } catch (e) {
    toast("快捷删除失败：" + e.message);
  } finally {
    reviewBusy = false;
  }
}

async function undoReviewTrash() {
  if (!reviewUndoStack.length) { toast("没有可撤销的快捷删除记录", 1600); return; }
  const ids = reviewUndoStack.pop();
  try {
    const r = await postJSON("/luori/api/trash/restore", { ids });
    await loadList(true);
    if (r.restored > 0) toast(`已撤销：从回收站恢复了 ${r.restored} 张图`, 2600);
    else toast("撤销未完成：这些图可能已不在回收站", 2600);
  } catch (e) {
    reviewUndoStack.push(ids);
    toast("撤销恢复失败：" + e.message);
  }
}

function canUndoReviewInContext() {
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) return false;
  if (!$("lightbox").classList.contains("hidden")) return false;
  const openModals = Array.from(document.querySelectorAll(".modal-mask:not(.hidden)"));
  if (openModals.some((m) => m.id !== "modalCompare")) return false;
  if (!$("cardCtxMenu").classList.contains("hidden")) return false;
  return true;
}

function handleDetailHotkeys(e) {
  const canUndoCombo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "z" || e.key === "Z");
  if (canUndoCombo) {
    if (canHandleDetailHotkeys() || canUndoReviewInContext()) { e.preventDefault(); undoReviewTrash(); }
    return;
  }
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if ((e.key === "u" || e.key === "U") && !e.repeat && canUndoReviewInContext()) { e.preventDefault(); undoReviewTrash(); return; }
  if (!canHandleDetailHotkeys()) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    stepDetailReview(e.key === "ArrowLeft" ? -1 : 1);
    return;
  }
  if (e.repeat) return;
  const k = e.key;
  if (k === "s" || k === "S") {
    e.preventDefault();
    toggleDetailStarHotkey().catch((err) => toast("星标失败：" + err.message));
  } else if (k === "n" || k === "N") {
    e.preventDefault();
    $("btnToggleNsfw").click();
  } else if (k === "Delete") {
    e.preventDefault();
    reviewTrashCurrent();
  } else if (k === "u" || k === "U") {
    e.preventDefault();
    undoReviewTrash();
  }
}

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
