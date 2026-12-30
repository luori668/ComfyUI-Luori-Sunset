import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_NAME = "LuoriAnimaNode";
const API_BASE = "/luori_anima";
const PAGE = 60;
const TITLE_H = 30;
const SEED_MAX = "9007199254740991";

const state = {
  node: null,
  lib: "全部",
  tag: "全部",
  q: "",
  offset: 0,
  total: 0,
  loading: false,
  selected: null,
  fullLoaded: false,
  rawPrompt: "",
  cleanPrompt: "",
  cleanView: false,
  facets: null,
};

let autoFill = 0;
let searchTimer = null;

const $ = (sel, root = document) => root.querySelector(sel);

function mk(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function widgetOf(node, name) {
  return (node?.widgets || []).find((w) => w.name === name);
}

const LIB_ALIAS = {
  "竖图719": "乾·竖图719", "横图200": "坤·横图300", "坤·横图200": "坤·横图300", "海报525": "震·海报525",
  "横图251": "巽·横图251", "横图455": "坎·横图455",
  "横图甲": "离·横图1000", "横图乙": "艮·横图1000", "横图丙": "兑·横图1000",
  "横图1000-1": "离·横图1000", "横图1000-2": "艮·横图1000", "横图1000-3": "兑·横图1000",
};
const LIB_TIP_EXTRA = {
  "离·横图1000": "（原图 001-1000 段）",
  "艮·横图1000": "（原图 1001-2000 段）",
  "兑·横图1000": "（原图 2001-3000 段）",
};
function normLib(v) { return LIB_ALIAS[v] || v || "全部"; }

function setWidget(node, name, value) {
  const w = widgetOf(node, name);
  if (!w) return;
  if (name === "library") value = normLib(value);
  w.value = value;
  try { w.callback?.(value, app.canvas, node); } catch (e) { }
  node.setDirtyCanvas?.(true, true);
  app.graph?.setDirtyCanvas?.(true, true);
}

function toast(msg, ok = true) {
  let t = $(".ap-toast");
  if (!t) {
    t = document.createElement("div");
    t.className = "ap-toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.background = ok ? "#2b7a4b" : "#a33";
  t.classList.add("on");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("on"), 1800);
}

function injectCSS() {
  if (document.getElementById("ap-style")) return;
  const style = document.createElement("style");
  style.id = "ap-style";
  style.textContent = [
    ".ap-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px)}",
    ".ap-panel{width:min(1260px,95vw);height:min(880px,92vh);display:flex;flex-direction:column;background:var(--comfy-menu-bg,#1d1e24);color:var(--fg-color,#e8e8ea);border:1px solid var(--border-color,#3a3b44);border-radius:12px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.6);font-size:13px}",
    ".ap-head{display:flex;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid var(--border-color,#33343c)}",
    ".ap-title{font-size:15px;font-weight:700;white-space:nowrap;color:#67E8F9}",
    ".ap-count{font-weight:400;opacity:.7;font-size:12px;margin-left:8px;color:var(--fg-color,#e8e8ea)}",
    ".ap-search{flex:1;min-width:120px;height:34px;padding:0 12px;border-radius:8px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.14);color:inherit;outline:none;font-size:13px}",
    ".ap-search:focus{border-color:#22D3EE}",
    ".ap-x{width:34px;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:inherit;cursor:pointer;font-size:14px}",
    ".ap-filters{display:flex;align-items:center;gap:16px;padding:9px 14px;border-bottom:1px solid rgba(255,255,255,.08);flex-wrap:wrap}",
    ".ap-filters label{display:flex;align-items:center;gap:6px;font-size:12px;opacity:.92}",
    ".ap-filters select{height:30px;border-radius:7px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.14);color:inherit;padding:0 8px;outline:none;max-width:220px}",
    ".ap-hint{margin-left:auto;font-size:11.5px;opacity:.55}",
    ".ap-body{flex:1;min-height:0;display:grid;grid-template-columns:1fr 370px}",
    ".ap-grid{overflow-y:auto;padding:12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(136px,1fr));gap:10px;align-content:start}",
    ".ap-card{position:relative;border-radius:9px;overflow:hidden;cursor:pointer;background:#0d1017;border:2px solid transparent;box-sizing:border-box;height:0;padding-top:125%;min-height:110px}",
    ".ap-card:hover{border-color:rgba(103,232,249,.55)}",
    ".ap-card.on{border-color:#22D3EE;box-shadow:0 0 0 2px rgba(34,211,238,.3)}",
    ".ap-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#0d1017;display:block;pointer-events:none}",
    ".ap-card b{position:absolute;z-index:2;top:5px;left:5px;background:rgba(0,0,0,.78);color:#67E8F9;font-size:11px;padding:1px 6px;border-radius:5px;font-weight:600;pointer-events:none}",
    ".ap-card i{position:absolute;z-index:2;left:0;right:0;bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.88));color:#e5e7eb;font-style:normal;font-size:10.5px;padding:14px 6px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}",
    ".ap-empty{grid-column:1/-1;text-align:center;padding:50px 0;opacity:.6}",
    ".ap-side{border-left:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;padding:12px;gap:9px;min-height:0}",
    ".ap-big{width:100%;height:230px;object-fit:contain;background:#0b0e14;border-radius:8px;border:1px solid rgba(255,255,255,.08);flex:0 0 auto}",
    ".ap-meta{font-size:11.5px;color:#67E8F9;line-height:1.45}",
    ".ap-prompt{flex:1;min-height:80px;overflow-y:auto;white-space:pre-wrap;word-break:break-word;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:9px;font-size:12px;line-height:1.55;user-select:text}",
    ".ap-cleanline{display:flex;align-items:center;gap:6px;font-size:11.5px;opacity:.85;cursor:pointer;user-select:none}",
    ".ap-actions{display:flex;gap:8px}",
    ".ap-actions button{flex:1;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;cursor:pointer;font-size:12.5px}",
    ".ap-actions .main{background:linear-gradient(135deg,#0891B2,#4F46E5);border-color:rgba(103,232,249,.45);color:#fff;font-weight:700}",
    ".ap-actions button:hover{filter:brightness(1.12)}",
    ".ap-toast{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:100001;background:#2b7a4b;color:#fff;padding:9px 18px;border-radius:8px;font-size:13px;opacity:0;transition:opacity .2s;pointer-events:none}",
    ".ap-toast.on{opacity:1}",
    ".ap-node{position:relative;color:#E2F4FF;font-family:inherit;box-sizing:border-box}",
    ".ap-n-head{display:flex;align-items:center;gap:7px;padding:4px 4px 8px;font-size:13px;font-weight:700;color:#A5F3FC}",
    ".ap-n-head .dot{width:8px;height:8px;border-radius:50%;background:#22D3EE;box-shadow:0 0 8px #22D3EE;display:inline-block}",
    ".ap-n-browse{margin-left:auto;height:28px;padding:0 10px;border-radius:7px;font-size:11px;cursor:pointer;color:#E0F2FE;background:linear-gradient(135deg,rgba(8,145,178,.55),rgba(79,70,229,.55));border:1px solid rgba(103,232,249,.4)}",
    ".ap-n-browse:hover{filter:brightness(1.15)}",
    ".ap-n-cap{font-size:10.5px;color:#8EA3C8;margin:4px 2px 5px;letter-spacing:.03em}",
    ".ap-libs{display:grid;grid-template-columns:repeat(2,1fr);gap:5px;margin-bottom:4px}",
    ".ap-lib{height:28px;border-radius:7px;cursor:pointer;font-size:11px;color:#B8CBE8;background:rgba(15,25,48,.75);border:1px solid rgba(148,163,184,.18);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px}",
    ".ap-lib.on{color:#fff;font-weight:700;background:linear-gradient(135deg,rgba(8,145,178,.85),rgba(79,70,229,.85));border-color:rgba(103,232,249,.65)}",
    ".ap-tagswrap{max-height:132px;overflow-y:auto;padding-right:2px}",
    ".ap-tagswrap::-webkit-scrollbar{width:5px}",
    ".ap-tagswrap::-webkit-scrollbar-thumb{background:rgba(103,232,249,.3);border-radius:3px}",
    ".ap-tags{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}",
    ".ap-tag{height:25px;border-radius:6px;cursor:pointer;font-size:10.5px;color:#A9BBD9;background:rgba(15,23,42,.8);border:1px solid rgba(148,163,184,.14);display:flex;align-items:center;justify-content:space-between;padding:0 5px;overflow:hidden}",
    ".ap-tag b{font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".ap-tag i{font-style:normal;font-size:9.5px;opacity:.65;margin-left:3px}",
    ".ap-tag.on{color:#fff;font-weight:700;background:linear-gradient(135deg,rgba(34,211,238,.32),rgba(99,102,241,.35));border-color:rgba(34,211,238,.65)}",
    ".ap-modes{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px}",
    ".ap-mode{height:30px;border-radius:8px;cursor:pointer;font-size:11px;color:#9FB3D8;background:rgba(15,23,42,.85);border:1px solid rgba(148,163,184,.2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px}",
    ".ap-mode.on{color:#fff;font-weight:700;background:linear-gradient(135deg,#0891B2,#4F46E5);border-color:rgba(103,232,249,.6);box-shadow:0 0 10px -3px rgba(34,211,238,.6)}",
    ".ap-seedrow,.ap-trgrow,.ap-cleanrow{display:flex;align-items:center;gap:6px}",
    ".ap-seedin,.ap-trg{flex:1 1 auto;min-width:0;height:28px;padding:0 8px;border-radius:7px;font-size:11.5px;color:#E0F2FE;background:rgba(4,12,26,.75);border:1px solid rgba(148,163,184,.2);outline:none}",
    ".ap-seedin:focus,.ap-trg:focus{border-color:#22D3EE}",
    ".ap-lock,.ap-trgsw,.ap-cleansw{flex:0 0 auto;height:28px;padding:0 8px;border-radius:7px;cursor:pointer;font-size:10.5px;white-space:nowrap;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#B8CBE8}",
    ".ap-trgsw.on{color:#fff;font-weight:700;border-color:rgba(34,211,238,.55);background:rgba(8,145,178,.35)}",
    ".ap-cleanrow{margin-top:4px}",
    ".ap-cleansw{flex:1;text-align:center}",
    ".ap-cleansw.on{color:#FFE4E6;border-color:rgba(251,113,133,.5);background:rgba(159,18,57,.3)}",
    ".ap-prev{position:relative;height:196px;border-radius:10px;overflow:hidden;display:flex;align-items:center;justify-content:center;cursor:pointer;background:rgba(5,10,22,.65);border:1px solid rgba(103,232,249,.16);margin-top:2px}",
    ".ap-prev:hover{border-color:rgba(103,232,249,.65)}",
    ".ap-prev img{width:100%;height:100%;object-fit:contain;display:block}",
    ".ap-prev.empty::after{content:'排队或点图挑选后显示缩略图';font-size:10.5px;color:#64748B}",
    ".ap-credit{margin-top:6px;text-align:right;font-size:10.5px;line-height:16px;color:#9BB8D8;letter-spacing:.2px;user-select:none}",
  ].join("\n");
  document.head.appendChild(style);
}

function stopEv(e) {
  if (!e) return;
  try { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); } catch (err) { }
}

function buildModal() {
  const ex = $("#ap-overlay");
  if (ex) { document.body.appendChild(ex); return; }
  injectCSS();
  const wrap = mk("div", "ap-overlay");
  wrap.id = "ap-overlay";
  wrap.innerHTML = [
    '<div class="ap-panel">',
    '<div class="ap-head">',
    '<div class="ap-title">ANIMA 灵感库<span class="ap-count"></span></div>',
    '<input class="ap-search" type="search" placeholder="搜索提示词英文关键词（如 red hair, kimono, wings）…">',
    '<button class="ap-x" title="关闭 (Esc)">✕</button>',
    '</div>',
    '<div class="ap-filters">',
    '<label>来源库 <select data-k="lib"></select></label>',
    '<label>特征标签 <select data-k="tag"></select></label>',
    '<span class="ap-hint">单击选中 · 双击直接用 · Esc 关闭</span>',
    '</div>',
    '<div class="ap-body">',
    '<div class="ap-grid"></div>',
    '<div class="ap-side">',
    '<img class="ap-big" alt="预览图">',
    '<div class="ap-meta">未选择</div>',
    '<div class="ap-prompt">从左侧点一张图查看完整提示词</div>',
    '<label class="ap-cleanline"><input type="checkbox" class="ap-clean-chk"> 开启「净化水印」（同步改节点开关；默认不勾 = 一字不改）</label>',
    '<div class="ap-actions">',
    '<button class="ap-use main">用这张</button>',
    '<button class="ap-copy">复制提示词</button>',
    '</div>',
    '</div>',
    '</div>',
    '</div>',
  ].join("");
  document.body.appendChild(wrap);

  wrap.addEventListener("mousedown", (e) => {
    if (e.target === wrap) closeModal();
  });
  $(".ap-x", wrap).addEventListener("click", closeModal);

  const grid = $(".ap-grid", wrap);
  grid.addEventListener("scroll", () => {
    if (grid.scrollTop + grid.clientHeight <= grid.scrollHeight - 360) return;
    if (state.loading) {
      if (state._loadingGen === (state._gen || 0)) state._pendingBottom = true;
      return;
    }
    loadMore();
  });

  $('select[data-k="lib"]', wrap).addEventListener("change", (e) => {
    state.lib = e.target.value;
    reload();
  });
  $('select[data-k="tag"]', wrap).addEventListener("change", (e) => {
    state.tag = e.target.value;
    reload();
  });

  $(".ap-search", wrap).addEventListener("input", (e) => {
    const inputEl = e.target;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      if (!inputEl.isConnected || !$("#ap-overlay") || $(".ap-search") !== inputEl) return;
      state.q = inputEl.value.trim();
      reload();
    }, 260);
  });

  $(".ap-clean-chk", wrap).addEventListener("change", (e) => {
    state.cleanView = !!e.target.checked;
    if (state.node) {
      if (!isNodeAlive(state.node)) {
        toast("该节点已不在画布上，请先重新添加节点", false);
        e.target.checked = false;
        closeModal();
        return;
      }
      setWidget(state.node, "clean_text", state.cleanView);
      state.node.__apPanel?.paintClean();
    }
    renderSelectedPrompt();
  });

  $(".ap-use", wrap).addEventListener("click", useSelected);
  $(".ap-copy", wrap).addEventListener("click", async () => {
    const txt = await ensureFullPrompt();
    if (txt === null) {
      toast("已切换选中图片，本次未复制；请在新选中的图上重新点复制", false);
      return;
    }
    if (!txt) {
      toast("完整提示词未加载成功，未复制摘要；请稍候再试", false);
      return;
    }
    try {
      await navigator.clipboard.writeText(txt);
      toast("已复制完整提示词");
    } catch (err) {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      try { const ok = document.execCommand("copy"); toast(ok ? "已复制完整提示词" : "复制失败，请手动全选复制", ok); } catch (e2) { toast("复制失败，请手动全选复制", false); }
      document.body.removeChild(ta);
    }
  });

  if (!window.__apEscBound) {
    window.__apEscBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const ov = $("#ap-overlay");
      if (ov && isTopOverlay(ov)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal();
      }
    }, true);
  }
}

function isTopOverlay(el) {
  if (!el) return false;
  const list = document.querySelectorAll(".ap-overlay, .yp-overlay");
  return list.length > 0 && list[list.length - 1] === el;
}

function isNodeAlive(node) {
  if (!node) return false;
  const g = node.graph;
  if (!g) return false;
  if (Array.isArray(g._nodes)) return g._nodes.includes(node);
  if (typeof g.getNodeById === "function") return g.getNodeById(node.id) === node;
  return true;
}

function closeModal() {
  $("#ap-overlay")?.remove();
  clearTimeout(searchTimer);
  searchTimer = null;
  state._gen = (state._gen || 0) + 1;
  state._openSeq = (state._openSeq || 0) + 1;
  state._seq = (state._seq || 0) + 1;
  state._loadingGen = -1;
  state.loading = false;
  state._pendingBottom = false;
  state.node = null;
  state._pendingNode = null;
  state.selected = null;
  state.fullLoaded = false;
  state.rawPrompt = "";
  state.cleanPrompt = "";
}

function fillSelect(sel, values, current) {
  sel.innerHTML = "";
  for (const v of values) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v === "全部" ? v : `${v}${sel.dataset.k === "lib" && state.facets?.lib_counts?.[v] ? " (" + state.facets.lib_counts[v] + ")" : ""}`;
    sel.appendChild(o);
  }
  sel.value = values.includes(current) ? current : values[0];
  state[sel.dataset.k] = sel.value;
}

async function loadFacets(force = false) {
  if (state.facets && !force) return state.facets;
  const r = await api.fetchApi(`${API_BASE}/info`);
  if (!r.ok) throw new Error("HTTP " + r.status);
  const f = await r.json();
  if (!f || !Array.isArray(f.libs) || !Array.isArray(f.tags)) throw new Error("词库信息格式异常");
  state.facets = f;
  return f;
}

function cardEl(item) {
  const d = mk("div", "ap-card");
  d.dataset.i = String(item.i);
  const img = document.createElement("img");
  img.loading = "lazy";
  img.decoding = "async";
  img.draggable = false;
  img.src = api.apiURL(item.thumb);
  img.alt = "#" + item.i;
  const n = mk("b", null, "#" + item.i);
  const t = mk("i", null, (item.tags || []).slice(0, 2).join(" · ") || item.lib);
  t.title = `${item.lib} · ${(item.tags || []).join("/")}`;
  d.append(img, n, t);
  d.addEventListener("click", () => selectItem(item, d));
  d.addEventListener("dblclick", () => {
    selectItem(item, d);
    useSelected();
  });
  return d;
}

async function reload() {
  state._gen = (state._gen || 0) + 1;
  state.offset = 0;
  state.total = 0;
  state.selected = null;
  state.fullLoaded = false;
  state.rawPrompt = "";
  state.cleanPrompt = "";
  state.loading = false;
  state._loadingGen = -1;
  state._pendingBottom = false;
  state._failUntil = 0;
  autoFill = 0;
  const grid = $(".ap-grid");
  if (grid) grid.innerHTML = "";
  const sidePrompt = $(".ap-prompt");
  if (sidePrompt) sidePrompt.textContent = "从左侧点一张图查看完整提示词";
  const big = $(".ap-big");
  if (big) big.removeAttribute("src");
  const meta = $(".ap-meta");
  if (meta) meta.textContent = "未选择";
  await loadMore();
}

async function loadMore() {
  const gen = state._gen || 0;
  if (state._failUntil && Date.now() < state._failUntil) return;
  if (state.loading && state._loadingGen === gen) return;
  if (state.total && state.offset >= state.total) return;
  state.loading = true;
  state._loadingGen = gen;
  const startOffset = state.offset;
  const grid = $(".ap-grid");
  let failed = false;
  try {
    const p = new URLSearchParams({
      lib: state.lib, tag: state.tag, q: state.q,
      offset: String(startOffset), limit: String(PAGE),
    });
    const r = await api.fetchApi(`${API_BASE}/list?` + p.toString());
    if (gen !== (state._gen || 0)) return;
    if (!r.ok) throw new Error("HTTP " + r.status);
    const data = await r.json();
    if (gen !== (state._gen || 0)) return;
    state.total = data.total || 0;
    const cnt = $(".ap-count");
    if (cnt) cnt.textContent = `共 ${state.total} 条`;
    if (!data.items.length && startOffset === 0 && grid) {
      grid.innerHTML = '<div class="ap-empty">这个筛选下没有内容</div>';
    }
    if (grid) {
      for (const it of data.items) grid.appendChild(cardEl(it));
    }
    state.offset = startOffset + data.items.length;
    if (!data.items.length && startOffset > 0) state.offset = state.total;
  } catch (e) {
    failed = true;
    state._failUntil = Date.now() + 1000;
    state._pendingBottom = false;
    if (gen === (state._gen || 0)) {
      console.error("[ANIMA灵感库]", e);
      if (grid && grid.isConnected) {
        if (grid.querySelectorAll(".ap-card").length === 0) {
          grid.innerHTML = '<div class="ap-empty">加载失败，请检查网络或稍后重试</div>';
        } else {
          toast("加载更多失败，已保留当前列表，请稍后滚动重试", false);
        }
      }
    }
  } finally {
    if (state._loadingGen === gen) {
      state.loading = false;
      state._loadingGen = -1;
    }
  }
  if (!failed && gen === (state._gen || 0)) {
    if (state._pendingBottom) {
      state._pendingBottom = false;
      if (grid && grid.isConnected && state.offset < state.total) return loadMore();
    }
    if (grid && grid.isConnected && state.offset < state.total && autoFill < 4 && grid.scrollHeight <= grid.clientHeight + 8) {
      autoFill++;
      return loadMore();
    }
  }
}

function currentText() {
  if (!state.selected) return "";
  return state.cleanView ? state.cleanPrompt : state.rawPrompt;
}

function renderSelectedPrompt() {
  const el = $(".ap-prompt");
  if (!el) return;
  if (!state.selected) {
    el.textContent = "从左侧点一张图查看完整提示词";
    return;
  }
  const txt = currentText();
  if (state.fullLoaded) el.textContent = txt;
  else if (txt) el.textContent = txt + "\n…（完整原文加载失败，当前仅为摘要）";
  else el.textContent = "加载中…";
}

async function fetchFullPrompt(seq) {
  const it = state.selected;
  if (!it) return false;
  try {
    const r = await api.fetchApi(`${API_BASE}/item?i=` + it.i);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    if (seq != null && state._seq !== seq) return false;
    if (state.selected?.i !== it.i) return false;
    state.rawPrompt = d.prompt || "";
    state.cleanPrompt = d.prompt_clean || state.rawPrompt;
    state.fullLoaded = true;
    renderSelectedPrompt();
    return true;
  } catch (e) {
    return false;
  }
}

async function ensureFullPrompt() {
  if (!state.selected) return "";
  const seq = state._seq;
  const targetI = state.selected.i;
  if (!state.fullLoaded) await fetchFullPrompt(seq);
  if (state._seq !== seq || state.selected?.i !== targetI) return null;
  if (!state.fullLoaded) return "";
  return currentText();
}

async function selectItem(item, el) {
  const seq = (state._seq = (state._seq || 0) + 1);
  state.selected = item;
  state.fullLoaded = false;
  state.rawPrompt = "";
  state.cleanPrompt = "";
  document.querySelectorAll(".ap-card.on").forEach((n) => n.classList.remove("on"));
  el?.classList.add("on");

  const big = $(".ap-big");
  if (big) big.src = api.apiURL(item.thumb);
  const meta = $(".ap-meta");
  if (meta) meta.textContent = `#${item.i} · ${item.lib} · 原编号 ${item.no} · ${item.w}×${item.h}\n标签：${(item.tags || []).join("、") || "无"}`;
  renderSelectedPrompt();

  const ok = await fetchFullPrompt(seq);
  if (!ok && state._seq === seq && state.selected?.i === item.i) {
    state.rawPrompt = item.snippet || "";
    state.cleanPrompt = state.rawPrompt;
    renderSelectedPrompt();
    toast("完整提示词加载失败，暂显摘要；点复制会自动重试拉取原文", false);
  }
}

function useSelected() {
  if (!state.selected || !state.node) return;
  const node = state.node;
  if (!isNodeAlive(node)) {
    toast("该节点已不在画布上，请先重新添加节点", false);
    closeModal();
    return;
  }
  const it = state.selected;
  setWidget(node, "mode", "自选");
  setWidget(node, "index", it.i);
  node.__apPanel?.paintMode();
  node.__apPanel?.setPreview(it.i);
  node.__apPanel?.relayout();
  toast(`已选 #${it.i}（${it.lib}），排队后生效`);
  closeModal();
}

async function openPicker(node) {
  if (!isNodeAlive(node)) {
    toast("该节点已不在画布上，无法打开图库", false);
    return;
  }
  injectCSS();
  clearTimeout(searchTimer);
  searchTimer = null;
  const openSeq = (state._openSeq = (state._openSeq || 0) + 1);
  state._pendingNode = node;
  try {
    await loadFacets(true);
  } catch (e) {
    if (state._pendingNode === node) state._pendingNode = null;
    toast("ANIMA 词库信息加载失败", false);
    return;
  }
  if (state._openSeq !== openSeq || state._pendingNode !== node) return;
  state._pendingNode = null;
  if (!isNodeAlive(node)) return;
  buildModal();
  state.node = node;
  state.q = "";
  $(".ap-search").value = "";

  const f = state.facets;
  const curLib = normLib(widgetOf(node, "library")?.value);
  const curTag = widgetOf(node, "tag")?.value || "全部";
  fillSelect($('select[data-k="lib"]'), ["全部", ...(f.libs || [])], curLib);
  fillSelect($('select[data-k="tag"]'), ["全部", ...(f.tags || [])], curTag);

  const chk = $(".ap-clean-chk");
  state.cleanView = widgetOf(node, "clean_text")?.value === true;
  chk.checked = state.cleanView;

  await reload();
  if (state._openSeq !== openSeq || state.node !== node || !isNodeAlive(node)) return;
  const searchEl = $(".ap-search");
  if (searchEl && isTopOverlay($("#ap-overlay"))) searchEl.focus();
}

function buildNodePanel(node) {
  injectCSS();
  const wrap = mk("div", "ap-node");
  wrap.style.width = "100%";

  const head = mk("div", "ap-n-head");
  head.append(mk("span", "dot"), document.createTextNode("ANIMA 灵感库"));
  const browse = mk("button", "ap-n-browse", "🖼 图库挑选");
  browse.title = "打开 ANIMA 图库逐张挑（自选）";
  browse.onclick = (e) => { stopEv(e); openPicker(node); };
  head.append(browse);

  const seedIn = mk("input", "ap-seedin");
  seedIn.type = "text";
  seedIn.spellcheck = false;
  seedIn.title = "同一个 seed 抽同一条；点右侧按钮切换固定/随机";
  const lockBtn = mk("button", "ap-lock");
  const seedRow = mk("div", "ap-seedrow");
  seedRow.append(seedIn, lockBtn);

  const libBox = mk("div", "ap-libs");
  const tagsWrap = mk("div", "ap-tagswrap");
  const tagBox = mk("div", "ap-tags");
  tagsWrap.append(tagBox);

  const mRand = mk("button", "ap-mode", "∞ 随机");
  const mPick = mk("button", "ap-mode", "📌 自选");
  mRand.title = "按当前来源库/标签筛选范围，同一个 seed 抽同一条";
  mPick.title = "固定使用当前编号那条（不受筛选胶囊影响）";
  const modeBar = mk("div", "ap-modes");
  modeBar.append(mRand, mPick);

  const cleanBtn = mk("button", "ap-cleansw");
  const cleanRow = mk("div", "ap-cleanrow");
  cleanRow.append(cleanBtn);

  const trg = mk("input", "ap-trg");
  trg.placeholder = "触发词/前缀（打开右侧开关生效）";
  trg.spellcheck = false;
  const trgSw = mk("button", "ap-trgsw");
  const trgRow = mk("div", "ap-trgrow");
  trgRow.append(trg, trgSw);

  const capPrev = mk("div", "ap-n-cap", "当前提示词 · 缩略图");
  const prev = mk("div", "ap-prev empty");
  const prevImg = document.createElement("img");
  prevImg.alt = "当前提示词缩略图";
  prevImg.decoding = "async";
  prevImg.draggable = false;
  prevImg.style.display = "none";
  prevImg.onerror = () => { prevImg.style.display = "none"; prev.classList.add("empty"); };
  prev.append(prevImg);
  prev.title = "点一下打开图库换一张";
  prev.onclick = (e) => { stopEv(e); openPicker(node); };

  wrap.append(
    head,
    mk("div", "ap-n-cap", "种子 / SEED"),
    seedRow,
    mk("div", "ap-n-cap", "来源库"),
    libBox,
    mk("div", "ap-n-cap", "特征标签（筛选只影响随机模式）"),
    tagsWrap,
    modeBar,
    mk("div", "ap-n-cap", "提示词输出方式（默认一字不改、一行不拆）"),
    cleanRow,
    mk("div", "ap-n-cap", "触发词 / TRIGGER"),
    trgRow,
    capPrev,
    prev,
    mk("div", "ap-credit", "源于@始于心、衷于情的分享"),
  );

  let facets = null;
  let localPanelH = 720;
  let currentPreviewIdx = 0;
  let previewSeq = 0;
  let refreshSeq = 0;
  const CAP_DEFAULT = "当前提示词 · 缩略图";

  function resetPrevBox() {
    prev.classList.add("empty");
    prevImg.style.display = "none";
    prevImg.onload = null;
    prevImg.onerror = null;
    prevImg.removeAttribute("src");
  }

  function setPreview(i) {
    const n = Math.trunc(Number(i) || 0);
    const mySeq = ++previewSeq;
    const maxN = Number(facets?.total || 0);
    if (!(n > 0) || (maxN > 0 && n > maxN)) {
      currentPreviewIdx = 0;
      resetPrevBox();
      capPrev.textContent = n > 0 ? `编号 #${n} 超出范围（1-${maxN || 0}）` : CAP_DEFAULT;
      return;
    }
    const url = `${API_BASE}/thumb/${String(n).padStart(5, "0")}.webp`;
    const src = api.apiURL(url);
    if (prevImg.getAttribute("src") === src && prevImg.style.display !== "none" && !prev.classList.contains("empty") && prevImg.complete && prevImg.naturalWidth > 0) {
      currentPreviewIdx = n;
      capPrev.textContent = `当前提示词 #${n} · 缩略图（点图换一张）`;
      return;
    }
    currentPreviewIdx = n;
    prev.classList.remove("empty");
    prevImg.style.display = "block";
    prevImg.onload = () => {
      if (previewSeq !== mySeq || prevImg.getAttribute("src") !== src) return;
      prev.classList.remove("empty");
      prevImg.style.display = "block";
      capPrev.textContent = `当前提示词 #${n} · 缩略图（点图换一张）`;
    };
    prevImg.onerror = () => {
      if (previewSeq !== mySeq) return;
      currentPreviewIdx = 0;
      prev.classList.add("empty");
      prevImg.style.display = "none";
      capPrev.textContent = `当前提示词 #${n} · 缩略图加载失败`;
    };
    if (prevImg.getAttribute("src") === src) prevImg.removeAttribute("src");
    prevImg.src = src;
  }

  function paintLibs() {
    if (!facets) return;
    const cur = normLib(widgetOf(node, "library")?.value);
    libBox.innerHTML = "";
    const rows = [["全部", facets.total || 0]].concat(
      (facets.libs || []).map((s) => [s, facets.lib_counts?.[s] || 0]),
    );
    for (const [name, count] of rows) {
      const b = mk("button", "ap-lib", name);
      b.title = name + (LIB_TIP_EXTRA[name] || "") + " · 共 " + count + " 条";
      if (name === cur) b.classList.add("on");
      b.onclick = () => {
        setWidget(node, "library", name);
        paintLibs();
        paintTags();
        paintMode();
        relayout();
      };
      libBox.append(b);
    }
  }

  function currentLibTagMap() {
    if (!facets) return null;
    const lb = normLib(widgetOf(node, "library")?.value);
    if (lb === "全部") return { total: facets.total || 0, counts: facets.tag_counts || {} };
    const lc = facets.lib_tag_counts?.[lb];
    if (!lc) return { total: facets.total || 0, counts: facets.tag_counts || {}, fallback: true };
    return { total: facets.lib_counts?.[lb] || 0, counts: lc };
  }

  function paintTags() {
    if (!facets) return;
    const cur = widgetOf(node, "tag")?.value || "全部";
    const lb = normLib(widgetOf(node, "library")?.value);
    const info = currentLibTagMap();
    tagBox.innerHTML = "";
    const rows = [["全部", info.total]].concat(
      (facets.tags || []).map((t) => [t, info.counts[t] || 0]),
    );
    for (const [name, count] of rows) {
      const b = mk("button", "ap-tag");
      b.append(mk("b", null, name), mk("i", null, String(count)));
      b.title = lb === "全部" ? `${name}（全库 ${count} 条）` : `${lb} · ${name}（${count} 条）`;
      if (name === cur) b.classList.add("on");
      b.onclick = () => {
        setWidget(node, "tag", name);
        paintTags();
        paintMode();
      };
      tagBox.append(b);
    }
  }

  function paintMode() {
    const m = widgetOf(node, "mode")?.value || "随机";
    const idx = widgetOf(node, "index")?.value || 1;
    const lb = normLib(widgetOf(node, "library")?.value);
    const tg = widgetOf(node, "tag")?.value || "全部";
    const scope = tg !== "全部" ? `${lb}·${tg}` : lb;
    let poolN = null;
    if (facets) {
      const info = currentLibTagMap();
      if (!info.fallback) poolN = tg === "全部" ? info.total : (info.counts[tg] || 0);
    }
    const picked = m === "自选";
    mRand.classList.toggle("on", !picked);
    mPick.classList.toggle("on", picked);
    mRand.textContent = poolN === null ? `∞ 随机 · ${scope}` : (poolN === 0 ? "⚠ 0 条（将回退全库）" : `∞ 随机（${poolN} 条）`);
    mRand.title = poolN === 0
      ? `当前范围「${scope}」内没有匹配词条，运行时回退全库 ${facets?.total || 0} 条随机抽取`
      : `随机范围：${scope}${poolN !== null ? `，共 ${poolN} 条` : ""}（同一个 seed 抽同一条）`;
    mPick.textContent = `📌 自选 #${idx}`;
    if (picked && Number(idx) > 0) setPreview(idx);
  }

  mRand.onclick = () => {
    if ((widgetOf(node, "mode")?.value || "随机") === "随机") return;
    setWidget(node, "mode", "随机");
    paintMode();
  };
  mPick.onclick = () => {
    if ((widgetOf(node, "mode")?.value || "随机") === "自选") return;
    setWidget(node, "mode", "自选");
    paintMode();
  };

  function paintClean() {
    const clean = widgetOf(node, "clean_text")?.value === true;
    cleanBtn.classList.toggle("on", clean);
    cleanBtn.textContent = clean ? "⚠ 净化水印：开（会删文字/logo 描述）· 点击改回" : "✓ 原样输出：开（一字不改、一行不拆）· 点击净化";
    cleanBtn.title = "默认原样输出。点一下切换是否用正则删掉画面文字/字体/logo 描述";
  }
  cleanBtn.onclick = () => {
    const next = widgetOf(node, "clean_text")?.value !== true;
    setWidget(node, "clean_text", next);
    paintClean();
  };

  trg.value = widgetOf(node, "trigger")?.value || "";
  trg.oninput = () => setWidget(node, "trigger", trg.value);

  const paintSeed = () => { if (document.activeElement !== seedIn) seedIn.value = String(widgetOf(node, "seed")?.value ?? 0); };
  seedIn.addEventListener("change", () => {
    const v = String(seedIn.value || "").trim();
    if (!/^\d+$/.test(v) || v.length > SEED_MAX.length || (v.length === SEED_MAX.length && v > SEED_MAX)) {
      seedIn.value = String(widgetOf(node, "seed")?.value ?? 0);
      toast("种子超出范围（0 ~ 9007199254740991），已还原", false);
      return;
    }
    setWidget(node, "seed", Number(v));
  });
  seedIn.addEventListener("blur", paintSeed);

  const ctrlOf = () => widgetOf(node, "control_after_generate");
  const isFixed = () => ctrlOf()?.value === "fixed";
  const paintLock = () => {
    const fixed = isFixed();
    lockBtn.textContent = fixed ? "🔒 已固定" : "🔓 随机中";
    lockBtn.style.color = fixed ? "#67E8F9" : "#B8CBE8";
    lockBtn.title = fixed ? "已锁定：每次都用当前种子\n点一下切回每次随机换种子" : "随机中：每次运行自动换种子\n点一下锁定当前种子";
  };
  lockBtn.addEventListener("pointerdown", (e) => stopEv(e), true);
  lockBtn.addEventListener("mousedown", (e) => stopEv(e), true);
  lockBtn.addEventListener("click", (e) => {
    stopEv(e);
    const c = ctrlOf();
    if (c) {
      const v = isFixed() ? "randomize" : "fixed";
      c.value = v;
      try { c.callback?.(v, app.canvas, node); } catch (err) { }
    }
    paintLock();
  });

  function paintTrgSw() {
    const w = widgetOf(node, "trigger_on");
    const on = w ? w.value !== false : true;
    trgSw.textContent = on ? "✅ 生效" : "⛔ 关闭";
    trgSw.classList.toggle("on", on);
    trgSw.title = on ? "触发词会拼到提示词最前面（点此关闭）" : "触发词不拼（点此开启）";
  }
  trgSw.onclick = () => {
    const w = widgetOf(node, "trigger_on");
    const next = w ? w.value === false : true;
    setWidget(node, "trigger_on", next);
    paintTrgSw();
  };

  function syncWidth() {
    const nodeW = Math.round(node.size?.[0] || 420);
    const dw = node.widgets?.find((w) => w.name === "ap_panel");
    if (dw && Math.abs((dw.width || 0) - nodeW) > 1) dw.width = nodeW;
    if (wrap.style.width !== "100%") wrap.style.width = "100%";
  }

  function measureReliable() {
    return !!(wrap.isConnected && wrap.clientWidth >= 200);
  }

  function measureNaturalH() {
    if (!measureReliable()) return localPanelH;
    const last = wrap.lastElementChild;
    const h = last ? Math.ceil(last.offsetTop + last.offsetHeight) : 0;
    return h > 100 ? h + 20 : localPanelH;
  }

  function relayout(clampW = false, retry = 0) {
    requestAnimationFrame(() => {
      if (!isNodeAlive(node)) return;
      syncWidth();
      if (!measureReliable()) {
        if (retry < 12) setTimeout(() => relayout(clampW, retry + 1), 120);
        return;
      }
      const h = measureNaturalH();
      if (h < 80) {
        if (retry < 6) setTimeout(() => relayout(clampW, retry + 1), 80);
        return;
      }
      localPanelH = h;
      let w = Math.round(node.size?.[0] || 420);
      if (clampW) w = Math.max(w, 400);
      const need = Math.ceil(h + 62);
      const curW = Math.round(node.size?.[0] || 0);
      const curH = Math.round(node.size?.[1] || 0);
      if (Math.abs(curH - need) >= 2 || Math.abs(curW - w) >= 2) node.setSize?.([w, need]);
      setTimeout(syncWidth, 0);
      node.setDirtyCanvas?.(true, true);
    });
  }

  if (typeof ResizeObserver === "function") {
    let roTimer = null;
    let lastW = -1;
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth || 0;
      if (w < 200 || !wrap.isConnected) return;
      lastW = w;
      clearTimeout(roTimer);
      roTimer = setTimeout(() => {
        if (isNodeAlive(node) && measureReliable()) relayout();
      }, 120);
    });
    try { ro.observe(wrap); } catch (e) { }
  }

  const paintTrg = () => {
    if (document.activeElement !== trg) trg.value = String(widgetOf(node, "trigger")?.value ?? "");
  };

  return {
    wrap,
    paintLibs,
    paintTags,
    paintMode,
    paintClean,
    paintSeed,
    paintLock,
    paintTrg,
    paintTrgSw,
    setPreview,
    relayout,
    getH() { return measureNaturalH(); },
    syncWidth,
    sync() {
      paintLibs();
      paintTags();
      paintMode();
      paintSeed();
      paintLock();
      paintClean();
      paintTrg();
      paintTrgSw();
      relayout();
    },
    async refresh(retry = 0) {
      const seq = retry === 0 ? ++refreshSeq : refreshSeq;
      let f;
      try {
        f = await loadFacets(true);
      } catch (e) {
        console.warn("[ANIMA灵感库] 词库信息加载失败，稍后重试：", e);
        if (seq === refreshSeq && retry < 5 && isNodeAlive(node)) {
          setTimeout(() => {
            if (seq === refreshSeq && isNodeAlive(node)) node.__apPanel?.refresh(retry + 1);
          }, 1200 * (retry + 1));
        }
        return;
      }
      if (seq !== refreshSeq) return;
      facets = f;
      paintLibs();
      paintTags();
      paintMode();
      paintSeed();
      paintLock();
      paintClean();
      paintTrg();
      paintTrgSw();
      const idx = Number(widgetOf(node, "index")?.value || 0);
      if (idx > 0) setPreview(idx);
      relayout(true);
    },
  };
}

function apChain(obj, key, fn) {
  const prev = obj[key];
  obj[key] = function (...args) {
    let out;
    try { out = prev?.apply(this, args); } catch (e) { }
    try { fn.apply(this, args); } catch (e) { }
    return out;
  };
}

function apRR(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
}

function apInstallPainting(node) {
  if (node.__apPainted) return;
  node.__apPainted = true;
  try {
    node.bgcolor = "#0A1628";
    node.color = "#155E75";
  } catch (e) { }

  apChain(node, "onDrawBackground", function (ctx) {
    if (this.flags?.collapsed) return;
    const sz = this.renderingSize || this.size || [200, 100];
    const w = sz[0] || 200;
    const h = sz[1] || 100;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
    g.addColorStop(0, "#10283C");
    g.addColorStop(1, "#0A1224");
    apRR(ctx, 0, 0, w, h, 12);
    ctx.fillStyle = g;
    ctx.fill();

    const tg = ctx.createLinearGradient(0, 0, w, 0);
    tg.addColorStop(0, "rgba(34,211,238,.92)");
    tg.addColorStop(0.55, "rgba(59,130,246,.92)");
    tg.addColorStop(1, "rgba(99,102,241,.92)");
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(0, -TITLE_H, w, TITLE_H, [12, 12, 0, 0]);
    } else {
      ctx.beginPath();
      ctx.rect(0, -TITLE_H, w, TITLE_H);
    }
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.restore();
  });

  apChain(node, "onDrawForeground", function (ctx) {
    if (this.flags?.collapsed) return;
    const sz = this.renderingSize || this.size || [200, 100];
    const w = sz[0] || 200;
    const h = sz[1] || 100;
    ctx.save();
    const g = ctx.createLinearGradient(0, -TITLE_H, w, h);
    g.addColorStop(0, "#22D3EE");
    g.addColorStop(0.5, "#3B82F6");
    g.addColorStop(1, "#818CF8");
    apRR(ctx, -1, -TITLE_H - 1, w + 2, h + TITLE_H + 2, 13);
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();
  });
}

app.registerExtension({
  name: "luori.anima_picker",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_NAME) return;

    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
      const node = this;

      for (const n of ["library", "tag", "mode", "index", "clean_text", "trigger", "trigger_on", "seed", "control_after_generate"]) {
        const w = widgetOf(node, n);
        if (!w) continue;
        w.hidden = true;
        w.computeSize = () => [0, -4];
        w.draw = () => {};
      }

      const panel = buildNodePanel(node);
      node.__apPanel = panel;
      const syncByWidget = {
        library: () => { panel.paintLibs(); panel.paintTags(); panel.paintMode(); panel.relayout(); },
        tag: () => { panel.paintTags(); panel.paintMode(); },
        mode: () => panel.paintMode(),
        index: () => { panel.paintMode(); panel.setPreview(Number(widgetOf(node, "index")?.value || 0)); },
        clean_text: () => panel.paintClean(),
        trigger: () => panel.paintTrg(),
        trigger_on: () => panel.paintTrgSw(),
        seed: () => panel.paintSeed(),
        control_after_generate: () => panel.paintLock(),
      };
      for (const [name, fn] of Object.entries(syncByWidget)) {
        const w = widgetOf(node, name);
        if (!w) continue;
        const prevCb = w.callback;
        w.callback = function (value, ...rest) {
          try { prevCb?.apply(this, [value, ...rest]); } catch (e) { }
          try { fn(); } catch (e) { }
        };
      }
      if (typeof node.addDOMWidget === "function") {
        const dw = node.addDOMWidget("ap_panel", "ap_panel", panel.wrap);
        dw.serialize = false;
        if (dw.options) dw.options.serialize = false;
        dw.width = Math.round(node.size?.[0] || 420);
        dw.computeSize = () => {
          dw.width = Math.round(node.size?.[0] || 420);
          return [dw.width, panel.getH()];
        };
        dw.computeLayoutSize = () => ({ minHeight: panel.getH(), maxHeight: panel.getH(), minWidth: 200 });
      } else {
        node.addWidget("button", "🖼 浏览 ANIMA 灵感库", null, () => openPicker(node));
      }

      const prevExecuted = node.onExecuted;
      node.onExecuted = function (message) {
        try { prevExecuted?.call(this, message); } catch (e) { }
        const rawIdx = message?.index;
        const idx = Array.isArray(rawIdx) ? rawIdx[0] : rawIdx;
        if (typeof idx === "number" && idx > 0) {
          const iw = widgetOf(node, "index");
          if (iw) iw.value = idx;
          panel.setPreview(idx);
        }
        panel.paintMode();
        panel.paintSeed();
        panel.paintLock();
        try { panel.relayout(); } catch (e) { }
      };

      const prevRemoved = node.onRemoved;
      node.onRemoved = function () {
        try { prevRemoved?.apply(this, arguments); } catch (e) { }
        try {
          if (state.node === node || state._pendingNode === node) {
            closeModal();
            state._pendingNode = null;
          }
        } catch (e) { }
      };

      const onConfigure = node.onConfigure;
      node.onConfigure = function () {
        const rr = onConfigure ? onConfigure.apply(this, arguments) : undefined;
        const lw = widgetOf(node, "library");
        if (lw && lw.value) lw.value = normLib(lw.value);
        setTimeout(() => panel.refresh(), 0);
        return rr;
      };

      const onResize = node.onResize;
      node.onResize = function () {
        const rr = onResize ? onResize.apply(this, arguments) : undefined;
        node.__apPanel?.syncWidth();
        return rr;
      };

      apInstallPainting(node);
      panel.refresh();
      return r;
    };
  },
});
