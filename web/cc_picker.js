import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_NAME = "LuoriCCNode";
const API_BASE = "/luori_cc";
const PAGE = 60;
const TITLE_H = 30;
const SEED_MAX = "9007199254740991";

const LEVEL_LABEL = {
  "None": "全年龄",
  "Soft": "轻度性感",
  "Mature": "成熟向",
  "X": "露骨",
};

const LEVEL_COLOR = {
  "None": "#34D399",
  "Soft": "#38BDF8",
  "Mature": "#FBBF24",
  "X": "#FB7185",
};

const SUBCAT_COLOR = {
  "触手": "#F472B6",
  "史莱姆": "#4ADE80",
  "魔物": "#C084FC",
  "重口异变": "#F87171",
  "常规": "#FF3B30",
};

function subcatLabel(s) {
  return s === "常规" ? "18禁" : s;
}

const state = {
  node: null,
  lib: "全部",
  level: "全部",
  subcat: "全部",
  q: "",
  offset: 0,
  total: 0,
  loading: false,
  selected: null,
  fullLoaded: false,
  prompt: "",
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

function setWidget(node, name, value) {
  const w = widgetOf(node, name);
  if (!w) return;
  w.value = value;
  try { w.callback?.(value, app.canvas, node); } catch (e) { }
  node.setDirtyCanvas?.(true, true);
  app.graph?.setDirtyCanvas?.(true, true);
}

function toast(msg, ok = true) {
  let t = $(".ccp-toast");
  if (!t) {
    t = document.createElement("div");
    t.className = "ccp-toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.background = ok ? "#2b7a4b" : "#a33";
  t.classList.add("on");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("on"), 1800);
}

function injectCSS() {
  if (document.getElementById("ccp-style")) return;
  const style = document.createElement("style");
  style.id = "ccp-style";
  style.textContent = [
    ".ccp-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px)}",
    ".ccp-panel{width:min(1260px,95vw);height:min(880px,92vh);display:flex;flex-direction:column;background:var(--comfy-menu-bg,#1d1e24);color:var(--fg-color,#e8e8ea);border:1px solid var(--border-color,#3a3b44);border-radius:12px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.6);font-size:13px}",
    ".ccp-head{display:flex;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid var(--border-color,#33343c)}",
    ".ccp-title{font-size:15px;font-weight:700;white-space:nowrap;color:#FB923C}",
    ".ccp-count{font-weight:400;opacity:.7;font-size:12px;margin-left:8px;color:var(--fg-color,#e8e8ea)}",
    ".ccp-search{flex:1;min-width:120px;height:34px;padding:0 12px;border-radius:8px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.14);color:inherit;outline:none;font-size:13px}",
    ".ccp-search:focus{border-color:#FB923C}",
    ".ccp-x{width:34px;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:inherit;cursor:pointer;font-size:14px}",
    ".ccp-filters{display:flex;align-items:center;gap:16px;padding:9px 14px;border-bottom:1px solid rgba(255,255,255,.08);flex-wrap:wrap}",
    ".ccp-filters label{display:flex;align-items:center;gap:6px;font-size:12px;opacity:.92}",
    ".ccp-filters select{height:30px;border-radius:7px;background:rgba(20,20,28,.85);border:1px solid rgba(255,255,255,.14);color:inherit;padding:0 8px;outline:none;max-width:240px}",
    ".ccp-hint{margin-left:auto;font-size:11.5px;opacity:.55}",
    ".ccp-body{flex:1;min-height:0;display:grid;grid-template-columns:1fr 380px}",
    ".ccp-grid{overflow-y:auto;padding:12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(142px,1fr));gap:10px;align-content:start}",
    ".ccp-card{position:relative;border-radius:9px;overflow:hidden;cursor:pointer;background:#0d1017;border:2px solid transparent;box-sizing:border-box;height:0;padding-top:132%;min-height:120px}",
    ".ccp-card:hover{border-color:rgba(251,146,60,.55)}",
    ".ccp-card.on{border-color:#FB923C;box-shadow:0 0 0 2px rgba(251,146,60,.3)}",
    ".ccp-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#0d1017;display:block;pointer-events:none}",
    ".ccp-card .num{position:absolute;z-index:2;top:5px;left:5px;background:rgba(0,0,0,.78);color:#FDBA74;font-size:11px;padding:1px 6px;border-radius:5px;font-weight:600;pointer-events:none}",
    ".ccp-card .lv{position:absolute;z-index:2;top:5px;right:5px;background:rgba(0,0,0,.78);font-size:10px;padding:1px 5px;border-radius:5px;font-weight:700;pointer-events:none}",
    ".ccp-card .cap{position:absolute;z-index:2;left:0;right:0;bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.9));color:#e5e7eb;font-size:10.5px;padding:14px 6px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}",
    ".ccp-empty{grid-column:1/-1;text-align:center;padding:50px 0;opacity:.6}",
    ".ccp-side{border-left:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;padding:12px;gap:9px;min-height:0}",
    ".ccp-big{width:100%;height:240px;object-fit:contain;background:#0b0e14;border-radius:8px;border:1px solid rgba(255,255,255,.08);flex:0 0 auto}",
    ".ccp-meta{font-size:11.5px;color:#FDBA74;line-height:1.5;white-space:pre-wrap;word-break:break-word}",
    ".ccp-prompt{flex:1;min-height:80px;overflow-y:auto;white-space:pre-wrap;word-break:break-word;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:9px;font-size:12px;line-height:1.55;user-select:text}",
    ".ccp-actions{display:flex;gap:8px}",
    ".ccp-actions button{flex:1;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;cursor:pointer;font-size:12.5px}",
    ".ccp-actions .main{background:linear-gradient(135deg,#EA580C,#E11D48);border-color:rgba(251,146,60,.45);color:#fff;font-weight:700}",
    ".ccp-actions button:hover{filter:brightness(1.12)}",
    ".ccp-toast{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:100001;background:#2b7a4b;color:#fff;padding:9px 18px;border-radius:8px;font-size:13px;opacity:0;transition:opacity .2s;pointer-events:none}",
    ".ccp-toast.on{opacity:1}",
    ".ccp-node{position:relative;color:#FFF3E8;font-family:inherit;box-sizing:border-box}",
    ".ccp-n-head{display:flex;align-items:center;gap:7px;padding:4px 4px 8px;font-size:13px;font-weight:700;color:#FDBA74}",
    ".ccp-n-head .dot{width:8px;height:8px;border-radius:50%;background:#FB923C;box-shadow:0 0 8px #FB923C;display:inline-block}",
    ".ccp-n-browse{margin-left:auto;height:28px;padding:0 10px;border-radius:7px;font-size:11px;cursor:pointer;color:#FFF7ED;background:linear-gradient(135deg,rgba(234,88,12,.55),rgba(225,29,72,.55));border:1px solid rgba(251,146,60,.4)}",
    ".ccp-n-browse:hover{filter:brightness(1.15)}",
    ".ccp-n-cap{font-size:10.5px;color:#C7A893;margin:4px 2px 5px;letter-spacing:.03em}",
    ".ccp-libs{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-bottom:4px}",
    ".ccp-libs .ccp-lib:first-child{grid-column:1 / -1}",
    ".ccp-lib{height:28px;border-radius:7px;cursor:pointer;font-size:11.5px;color:#EBD6C8;background:rgba(38,22,18,.8);border:1px solid rgba(251,146,60,.18);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px}",
    ".ccp-lib.on{color:#fff;font-weight:700;background:linear-gradient(135deg,rgba(234,88,12,.88),rgba(225,29,72,.88));border-color:rgba(251,146,60,.65)}",
    ".ccp-levels{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin-bottom:4px}",
    ".ccp-lvl{height:27px;border-radius:6px;cursor:pointer;font-size:10px;background:rgba(20,18,28,.85);border:1px solid rgba(255,255,255,.12);padding:0 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".ccp-lvl.on{font-weight:700;color:#111827 !important;background:#FDBA74 !important;border-color:#FB923C !important}",
    ".ccp-cats{display:flex;flex-wrap:wrap;gap:4px;margin:2px 0 6px}",
    ".ccp-cat{height:23px;border-radius:6px;cursor:pointer;font-size:10.5px;background:rgba(28,18,30,.9);border:1px solid rgba(251,146,60,.22);padding:0 7px;color:#EBD6C8}",
    ".ccp-cat.on{font-weight:700;color:#fff !important;background:linear-gradient(135deg,#EA580C,#E11D48) !important;border-color:rgba(251,146,60,.65)}",
    ".ccp-cat.ccp-red18{color:#FF3B30 !important;font-weight:700;border-color:rgba(255,59,48,.45)}",
    ".ccp-cat.ccp-red18.on{color:#fff !important;border-color:#FF3B30 !important;box-shadow:0 0 0 1px #FF3B30 inset}",
    ".ccp-card .catb{position:absolute;z-index:2;bottom:24px;left:5px;background:rgba(20,10,20,.85);font-size:10px;padding:1px 5px;border-radius:5px;font-weight:700;pointer-events:none}",
    ".ccp-modes{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px}",
    ".ccp-mode{height:30px;border-radius:8px;cursor:pointer;font-size:11px;color:#EBD6C8;background:rgba(28,20,24,.85);border:1px solid rgba(251,146,60,.2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px}",
    ".ccp-mode.on{color:#fff;font-weight:700;background:linear-gradient(135deg,#EA580C,#E11D48);border-color:rgba(251,146,60,.6)}",
    ".ccp-seedrow,.ccp-trgrow{display:flex;align-items:center;gap:6px}",
    ".ccp-seedin,.ccp-trg{flex:1 1 auto;min-width:0;height:28px;padding:0 8px;border-radius:7px;font-size:11.5px;color:#FFF7ED;background:rgba(24,12,10,.75);border:1px solid rgba(251,146,60,.2);outline:none}",
    ".ccp-seedin:focus,.ccp-trg:focus{border-color:#FB923C}",
    ".ccp-lock,.ccp-trgsw{flex:0 0 auto;height:28px;padding:0 8px;border-radius:7px;cursor:pointer;font-size:10.5px;white-space:nowrap;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#EBD6C8}",
    ".ccp-trgsw.on{color:#fff;font-weight:700;border-color:rgba(251,146,60,.55);background:rgba(234,88,12,.35)}",
    ".ccp-prev{position:relative;height:205px;border-radius:10px;overflow:hidden;display:flex;align-items:center;justify-content:center;cursor:pointer;background:rgba(16,8,8,.65);border:1px solid rgba(251,146,60,.18);margin-top:2px}",
    ".ccp-prev:hover{border-color:rgba(251,146,60,.65)}",
    ".ccp-prev img{width:100%;height:100%;object-fit:contain;display:block}",
    ".ccp-prev.empty::after{content:'排队或点图挑选后显示缩略图';font-size:10.5px;color:#8C776B}",
  ].join("\n");
  document.head.appendChild(style);
}

function stopEv(e) {
  if (!e) return;
  try { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); } catch (err) { }
}

function isTopOverlay(el) {
  if (!el || !el.isConnected) return false;
  const list = document.querySelectorAll(".ccp-overlay, .ap-overlay, .yp-overlay");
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
  $("#ccp-overlay")?.remove();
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
  state.prompt = "";
}

function fillSelect(sel, values, current) {
  sel.innerHTML = "";
  for (const v of values) {
    const o = document.createElement("option");
    o.value = v;
    if (sel.dataset.k === "lib") {
      o.textContent = v === "全部" ? v : `${v} (${state.facets?.lib_counts?.[v] || 0})`;
    } else {
      o.textContent = v === "全部" ? "全部分级" : `${LEVEL_LABEL[v] || v}（${state.facets?.level_counts?.[v] || 0}）`;
    }
    sel.appendChild(o);
  }
  sel.value = values.includes(current) ? current : values[0];
  state[sel.dataset.k] = sel.value;
}

function fillSubSelect(sel, subcats, current) {
  const values = ["全部", ...subcats.filter((s) => s !== "全部")];
  sel.innerHTML = "";
  for (const v of values) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v === "全部" ? "全部题材" : `${subcatLabel(v)}（${state.facets?.lib_subcat_counts?.["porn大师"]?.[v]?.["全部"] || 0}）`;
    if (v === "常规") o.style.color = "#FF3B30";
    sel.appendChild(o);
  }
  sel.value = values.includes(current) ? current : "全部";
  state.subcat = sel.value;
}

function syncSubcatWrapVisibility() {
  const wrapEl = $(".ccp-subcat-wrap");
  if (!wrapEl) return;
  wrapEl.style.display = state.lib === "porn大师" ? "" : "none";
}

async function loadFacets(force = false) {
  if (state.facets && !force) return state.facets;
  const r = await api.fetchApi(`${API_BASE}/info`);
  if (!r.ok) throw new Error("HTTP " + r.status);
  const f = await r.json();
  if (!f || !Array.isArray(f.libs) || !Array.isArray(f.levels)) throw new Error("CC 词库信息格式异常");
  state.facets = f;
  return f;
}

function buildModal() {
  const ex = $("#ccp-overlay");
  if (ex) { ex.remove(); }
  injectCSS();
  const wrap = mk("div", "ccp-overlay");
  wrap.id = "ccp-overlay";
  wrap.innerHTML = [
    '<div class="ccp-panel">',
    '<div class="ccp-head">',
    '<div class="ccp-title">CC 灵感库<span class="ccp-count"></span></div>',
    '<input class="ccp-search" type="search" placeholder="搜索提示词或基模（如 cosplay、蕾丝、MOSS、Krea）…">',
    '<button class="ccp-x" title="关闭 (Esc)">✕</button>',
    '</div>',
    '<div class="ccp-filters">',
    '<label>来源库 <select data-k="lib"></select></label>',
    '<label>官方分级 <select data-k="level"></select></label>',
    '<label class="ccp-subcat-wrap" style="display:none">题材分类 <select data-k="subcat"></select></label>',
    '<span class="ccp-hint">单击选中 · 双击直接用 · Esc 关闭 · 已去 lora 标签</span>',
    '</div>',
    '<div class="ccp-body">',
    '<div class="ccp-grid"></div>',
    '<div class="ccp-side">',
    '<img class="ccp-big" alt="预览图" draggable="false">',
    '<div class="ccp-meta">未选择</div>',
    '<div class="ccp-prompt">从左侧点一张图查看完整提示词</div>',
    '<div class="ccp-actions">',
    '<button class="ccp-use main">用这张</button>',
    '<button class="ccp-copy">复制提示词</button>',
    '</div>',
    '</div>',
    '</div>',
    '</div>',
  ].join("");
  document.body.appendChild(wrap);

  wrap.addEventListener("mousedown", (e) => {
    if (e.target === wrap) closeModal();
  });
  $(".ccp-x", wrap).addEventListener("click", closeModal);

  const grid = $(".ccp-grid", wrap);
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
    fillSubSelect($('select[data-k="subcat"]', wrap), (state.facets?.lib_subcats?.[state.lib]) || [], "全部");
    syncSubcatWrapVisibility();
    reload();
  });
  $('select[data-k="subcat"]', wrap).addEventListener("change", (e) => {
    state.subcat = e.target.value;
    reload();
  });
  $('select[data-k="level"]', wrap).addEventListener("change", (e) => {
    state.level = e.target.value;
    reload();
  });

  $(".ccp-search", wrap).addEventListener("input", (e) => {
    const inputEl = e.target;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      if (!inputEl.isConnected || !$("#ccp-overlay")) return;
      state.q = inputEl.value.trim();
      reload();
    }, 260);
  });

  $(".ccp-use", wrap).addEventListener("click", useSelected);
  $(".ccp-copy", wrap).addEventListener("click", async () => {
    const txt = await ensureFullPrompt();
    if (txt === null) {
      toast("已切换选中图片，本次未复制；请在新选中的图上重新点复制", false);
      return;
    }
    if (!txt) {
      toast("完整提示词未加载成功，请稍候再试", false);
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

  if (!window.__ccpEscBound) {
    window.__ccpEscBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const ov = $("#ccp-overlay");
      if (ov && isTopOverlay(ov)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal();
      }
    }, true);
  }
}

function cardEl(item) {
  const d = mk("div", "ccp-card");
  d.dataset.i = String(item.i);
  const img = document.createElement("img");
  img.loading = "lazy";
  img.decoding = "async";
  img.draggable = false;
  img.src = api.apiURL(item.thumb);
  img.alt = "#" + item.i;
  d.append(img, mk("span", "num", "#" + item.i));
  if (item.level && item.level !== "None") {
    const lv = mk("span", "lv", LEVEL_LABEL[item.level] || item.level);
    lv.style.color = LEVEL_COLOR[item.level] || "#fff";
    d.append(lv);
  }
  if (item.cat) {
    const cb = mk("span", "catb", subcatLabel(item.cat));
    cb.style.color = SUBCAT_COLOR[item.cat] || "#FDBA74";
    cb.title = `题材分类：${subcatLabel(item.cat)}`;
    d.append(cb);
  }
  const capText = item.model ? `${item.lib} · ${item.model}` : item.lib;
  const t = mk("div", "cap", capText);
  t.title = `${item.lib}${item.cat ? " · " + subcatLabel(item.cat) : ""} · ${LEVEL_LABEL[item.level] || item.level} · ${item.model || "未知基模"}`;
  d.append(t);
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
  state.prompt = "";
  state.loading = false;
  state._loadingGen = -1;
  state._pendingBottom = false;
  state._failUntil = 0;
  autoFill = 0;
  const grid = $(".ccp-grid");
  if (grid) grid.innerHTML = "";
  const sidePrompt = $(".ccp-prompt");
  if (sidePrompt) sidePrompt.textContent = "从左侧点一张图查看完整提示词";
  const big = $(".ccp-big");
  if (big) big.removeAttribute("src");
  const meta = $(".ccp-meta");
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
  const grid = $(".ccp-grid");
  let failed = false;
  try {
    const p = new URLSearchParams({
      lib: state.lib, level: state.level,
      subcat: state.lib === "porn大师" ? (state.subcat || "全部") : "全部",
      q: state.q,
      offset: String(startOffset), limit: String(PAGE),
    });
    const r = await api.fetchApi(`${API_BASE}/list?` + p.toString());
    if (gen !== (state._gen || 0)) return;
    if (!r.ok) throw new Error("HTTP " + r.status);
    const data = await r.json();
    if (gen !== (state._gen || 0)) return;
    state.total = data.total || 0;
    const cnt = $(".ccp-count");
    if (cnt) cnt.textContent = `共 ${state.total} 条`;
    if (!data.items.length && startOffset === 0 && grid) {
      grid.innerHTML = '<div class="ccp-empty">这个筛选下没有内容</div>';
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
      console.error("[CC灵感库]", e);
      if (grid && grid.isConnected && grid.querySelectorAll(".ccp-card").length === 0) {
        grid.innerHTML = '<div class="ccp-empty">加载失败，请检查网络或稍后重试</div>';
      }
    }
  } finally {
    if (state._loadingGen === gen) {
      state.loading = false;
      state._loadingGen = -1;
    }
  }
  if (!failed && gen === (state._gen || 0) && grid && grid.isConnected) {
    if (state._pendingBottom) {
      state._pendingBottom = false;
      if (state.offset < state.total) return loadMore();
    }
    if (state.offset < state.total && autoFill < 4 && grid.scrollHeight <= grid.clientHeight + 8) {
      autoFill++;
      return loadMore();
    }
  }
}

function renderSelectedPrompt() {
  const el = $(".ccp-prompt");
  if (!el) return;
  if (!state.selected) {
    el.textContent = "从左侧点一张图查看完整提示词";
    return;
  }
  if (state.fullLoaded) el.textContent = state.prompt;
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
    state.prompt = d.prompt || "";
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
  return state.fullLoaded ? state.prompt : "";
}

async function selectItem(item, el) {
  const seq = (state._seq = (state._seq || 0) + 1);
  state.selected = item;
  state.fullLoaded = false;
  state.prompt = "";
  document.querySelectorAll(".ccp-card.on").forEach((n) => n.classList.remove("on"));
  el?.classList.add("on");

  const big = $(".ccp-big");
  if (big) big.src = api.apiURL(item.thumb);
  const meta = $(".ccp-meta");
  if (meta) {
    meta.textContent = `#${item.i} · ${item.lib}`;
    if (item.cat) {
      meta.append(" · ");
      const cs = mk("span", "", subcatLabel(item.cat));
      if (item.cat === "常规") cs.style.color = "#FF3B30";
      meta.append(cs);
    }
    meta.append(` · ${LEVEL_LABEL[item.level] || item.level}\n原图 ${item.w}×${item.h} · 基模：${item.model || "未知"}`);
  }
  renderSelectedPrompt();

  const ok = await fetchFullPrompt(seq);
  if (!ok && state._seq === seq && state.selected?.i === item.i) {
    state.prompt = item.snippet || "";
    state.fullLoaded = true;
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
  node.__ccpPanel?.paintMode();
  node.__ccpPanel?.setPreview(it.i);
  node.__ccpPanel?.relayout();
  toast(`已自选 #${it.i}（${it.lib}），排队后生效`);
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
    toast("CC 词库信息加载失败", false);
    return;
  }
  if (state._openSeq !== openSeq || state._pendingNode !== node) return;
  state._pendingNode = null;
  if (!isNodeAlive(node)) return;
  buildModal();
  state.node = node;
  state.q = "";
  $(".ccp-search").value = "";

  const f = state.facets;
  const curLib = widgetOf(node, "library")?.value || "全部";
  const curLevel = widgetOf(node, "level")?.value || "全部";
  fillSelect($('select[data-k="lib"]'), ["全部", ...(f.libs || [])], curLib);
  fillSelect($('select[data-k="level"]'), ["全部", ...(f.levels || [])], curLevel);
  const curSub = curLib === "porn大师" ? (widgetOf(node, "subcat")?.value || "全部") : "全部";
  fillSubSelect($('select[data-k="subcat"]'), (f.lib_subcats && f.lib_subcats[curLib]) || [], curSub);
  syncSubcatWrapVisibility();

  await reload();
  if (state._openSeq !== openSeq || state.node !== node || !isNodeAlive(node)) return;
  const searchEl = $(".ccp-search");
  if (searchEl && isTopOverlay($("#ccp-overlay"))) searchEl.focus();
}

function buildNodePanel(node) {
  injectCSS();
  const wrap = mk("div", "ccp-node");
  wrap.style.width = "100%";

  const head = mk("div", "ccp-n-head");
  head.append(mk("span", "dot"), document.createTextNode("CC 灵感库"));
  const browse = mk("button", "ccp-n-browse", "🖼 图库挑选");
  browse.title = "打开 CC 缩略图库逐张挑（自选）";
  browse.onclick = (e) => { stopEv(e); openPicker(node); };
  head.append(browse);

  const seedIn = mk("input", "ccp-seedin");
  seedIn.type = "text";
  seedIn.spellcheck = false;
  seedIn.title = "同一个 seed 抽同一条；点右侧按钮切换固定/随机";
  const lockBtn = mk("button", "ccp-lock");
  const seedRow = mk("div", "ccp-seedrow");
  seedRow.append(seedIn, lockBtn);

  const libBox = mk("div", "ccp-libs");
  const lvlBox = mk("div", "ccp-levels");
  const catCap = mk("div", "ccp-n-cap", "题材分类（porn大师专属 · 仅影响随机模式）");
  const catBox = mk("div", "ccp-cats");

  const mRand = mk("button", "ccp-mode", "∞ 随机");
  const mPick = mk("button", "ccp-mode", "📌 自选");
  const modeBar = mk("div", "ccp-modes");
  modeBar.append(mRand, mPick);

  const trg = mk("input", "ccp-trg");
  trg.placeholder = "触发词/前缀（打开右侧开关生效）";
  trg.spellcheck = false;
  const trgSw = mk("button", "ccp-trgsw");
  const trgRow = mk("div", "ccp-trgrow");
  trgRow.append(trg, trgSw);

  const capPrev = mk("div", "ccp-n-cap", "当前提示词 · 缩略图");
  const prev = mk("div", "ccp-prev empty");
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
    mk("div", "ccp-n-cap", "种子 / SEED"),
    seedRow,
    mk("div", "ccp-n-cap", "来源库（仅影响随机模式）"),
    libBox,
    mk("div", "ccp-n-cap", "官方分级（仅影响随机模式）"),
    lvlBox,
    catCap,
    catBox,
    modeBar,
    mk("div", "ccp-n-cap", "触发词 / TRIGGER（默认拼最前，可关）"),
    trgRow,
    capPrev,
    prev,
  );

  let facets = null;
  let localPanelH = 640;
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
    if (prevImg.getAttribute("src") === src && prevImg.complete && prevImg.naturalWidth > 0) {
      capPrev.textContent = `当前提示词 #${n} · 缩略图（点图换一张）`;
      return;
    }
    prevImg.src = src;
  }

  function poolCountFor(lib, level) {
    if (!facets) return null;
    const lc = facets.lib_counts?.[lib] || 0;
    if (lib === "全部") return level === "全部" ? (facets.total || 0) : (facets.level_counts?.[level] || 0);
    if (level === "全部") return lc;
    return facets.lib_level_counts?.[lib]?.[level] || 0;
  }

  function subPoolCount(subName) {
    const lv = widgetOf(node, "level")?.value || "全部";
    if (subName === "全部") return poolCountFor("porn大师", lv);
    return facets?.lib_subcat_counts?.["porn大师"]?.[subName]?.[lv] ?? 0;
  }

  function paintCats() {
    const lb = widgetOf(node, "library")?.value || "全部";
    const show = lb === "porn大师";
    catCap.style.display = show ? "" : "none";
    catBox.style.display = show ? "flex" : "none";
    if (!show || !facets) return;
    const subs = facets.lib_subcats?.["porn大师"] || [];
    const rawSub = widgetOf(node, "subcat")?.value || "全部";
    const cur = rawSub === "全部" || subs.includes(rawSub) ? rawSub : "全部";
    catBox.innerHTML = "";
    for (const s of ["全部", ...subs]) {
      const n = subPoolCount(s);
      const lbl = s === "全部" ? "全部题材" : subcatLabel(s);
      const b = mk("button", s === "常规" ? "ccp-cat ccp-red18" : "ccp-cat", `${lbl}(${n})`);
      if (s !== "全部" && n === 0) {
        const subAllN = facets.lib_subcat_counts?.["porn大师"]?.[s]?.["全部"] ?? 0;
        b.title = `porn大师 · 「${subcatLabel(s)}」在当前分级下为 0 条；生成时将自动放宽分级，仍只从「${subcatLabel(s)}」的 ${subAllN} 条里抽`;
      } else {
        b.title = `porn大师 · 题材「${lbl}」在当前分级下有 ${n} 条（仅影响随机模式）`;
      }
      if (s !== "全部" && SUBCAT_COLOR[s]) b.style.color = s === cur ? "#fff" : SUBCAT_COLOR[s];
      if (s === cur) b.classList.add("on");
      b.onclick = () => {
        setWidget(node, "subcat", s);
        paintCats();
        paintMode();
        relayout();
      };
      catBox.append(b);
    }
  }

  function paintLibs() {
    if (!facets) return;
    const cur = widgetOf(node, "library")?.value || "全部";
    libBox.innerHTML = "";
    const rows = [["全部", facets.total || 0]].concat(
      (facets.libs || []).map((s) => [s, facets.lib_counts?.[s] || 0]),
    );
    for (const [name, count] of rows) {
      const b = mk("button", "ccp-lib", name);
      b.title = `${name} · 共 ${count} 条`;
      if (name === cur) b.classList.add("on");
      b.onclick = () => {
        setWidget(node, "library", name);
        if (name !== "porn大师" && widgetOf(node, "subcat") && widgetOf(node, "subcat").value !== "全部") {
          setWidget(node, "subcat", "全部");
        }
        paintLibs();
        paintLevels();
        paintCats();
        paintMode();
        relayout();
      };
      libBox.append(b);
    }
  }

  function paintLevels() {
    if (!facets) return;
    const cur = widgetOf(node, "level")?.value || "全部";
    const lb = widgetOf(node, "library")?.value || "全部";
    lvlBox.innerHTML = "";
    const rows = [["全部", ""]].concat(
      (facets.levels || []).map((s) => [s, LEVEL_LABEL[s] || s]),
    );
    for (const [name, sub] of rows) {
      const b = mk("button", "ccp-lvl", sub || name);
      const n = name === "全部" ? poolCountFor(lb, "全部") : poolCountFor(lb, name);
      b.title = name === "全部" ? `全部官方分级（当前来源库共 ${n} 条）` : `${sub}（当前来源库内 ${n} 条）`;
      if (name !== "全部") b.style.color = LEVEL_COLOR[name] || "#fff";
      if (name === cur) b.classList.add("on");
      b.onclick = () => {
        setWidget(node, "level", name);
        paintLevels();
        paintCats();
        paintMode();
      };
      lvlBox.append(b);
    }
  }

  function paintMode() {
    const m = widgetOf(node, "mode")?.value || "随机";
    const idx = widgetOf(node, "index")?.value || 1;
    const lb = widgetOf(node, "library")?.value || "全部";
    const lv = widgetOf(node, "level")?.value || "全部";
    const sub = lb === "porn大师" ? (widgetOf(node, "subcat")?.value || "全部") : "全部";
    const poolN = (sub !== "全部" && facets?.lib_subcat_counts?.[lb]?.[sub]) ? (facets.lib_subcat_counts[lb][sub]?.[lv] ?? 0) : poolCountFor(lb, lv);
    let scope = lv !== "全部" ? `${lb}·${lv}` : lb;
    if (sub !== "全部") scope += `·${sub}`;
    const picked = m === "自选";
    mRand.classList.toggle("on", !picked);
    mPick.classList.toggle("on", picked);
    const subAllN = (sub !== "全部" && facets?.lib_subcat_counts?.[lb]?.[sub]) ? (facets.lib_subcat_counts[lb][sub]?.["全部"] ?? 0) : 0;
    if (poolN === 0 && sub !== "全部" && subAllN > 0) {
      mRand.textContent = `⚠ 分级0条·不限级抽(${subAllN}条)`;
      mRand.title = `当前分级下「${subcatLabel(sub)}」为 0 条；生成时自动放宽分级，只从「${subcatLabel(sub)}」全部 ${subAllN} 条里抽（仍只影响随机模式）`;
    } else {
      mRand.textContent = poolN === null ? `∞ 随机 · ${scope}` : (poolN === 0 ? "⚠ 0 条（回退全库）" : `∞ 随机（${poolN} 条）`);
      mRand.title = "";
    }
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
    lockBtn.style.color = fixed ? "#FDBA74" : "#EBD6C8";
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

  const paintTrg = () => {
    if (document.activeElement !== trg) trg.value = String(widgetOf(node, "trigger")?.value ?? "");
  };

  function syncWidth() {
    const nodeW = Math.round(node.size?.[0] || 420);
    const dw = node.widgets?.find((w) => w.name === "ccp_panel");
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
      if (clampW) w = Math.max(w, 380);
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
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth || 0;
      if (w < 200 || !wrap.isConnected) return;
      clearTimeout(roTimer);
      roTimer = setTimeout(() => {
        if (isNodeAlive(node) && measureReliable()) relayout();
      }, 120);
    });
    try { ro.observe(wrap); } catch (e) { }
  }

  return {
    wrap,
    paintLibs,
    paintLevels,
    paintCats,
    paintMode,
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
      paintLevels();
      paintCats();
      paintMode();
      paintSeed();
      paintLock();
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
        console.warn("[CC灵感库] 词库信息加载失败，稍后重试：", e);
        if (seq === refreshSeq && retry < 5 && isNodeAlive(node)) {
          setTimeout(() => {
            if (seq === refreshSeq && isNodeAlive(node)) node.__ccpPanel?.refresh(retry + 1);
          }, 1200 * (retry + 1));
        }
        return;
      }
      if (seq !== refreshSeq || !isNodeAlive(node)) return;
      facets = f;
      const lw = widgetOf(node, "library");
      if (lw && lw.value !== "全部" && !f.libs.includes(lw.value)) lw.value = "全部";
      const lv = widgetOf(node, "level");
      if (lv && lv.value !== "全部" && !f.levels.includes(lv.value)) lv.value = "全部";
      const sw = widgetOf(node, "subcat");
      if (sw && sw.value !== "全部" && !(f.lib_subcats?.["porn大师"] || []).includes(sw.value)) sw.value = "全部";
      const iw = widgetOf(node, "index");
      if (iw && Number(iw.value) > f.total) iw.value = f.total;
      panelSyncAll();
      relayout(true);
    },
  };

  function panelSyncAll() {
    paintLibs();
    paintLevels();
    paintCats();
    paintMode();
    paintSeed();
    paintLock();
    paintTrg();
    paintTrgSw();
    const idx = Number(widgetOf(node, "index")?.value || 0);
    if (idx > 0) setPreview(idx);
  }
}

function ccpChain(obj, key, fn) {
  const prev = obj[key];
  obj[key] = function (...args) {
    let out;
    try { out = prev?.apply(this, args); } catch (e) { }
    try { fn.apply(this, args); } catch (e) { }
    return out;
  };
}

function ccpRR(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
}

function ccpInstallPainting(node) {
  if (node.__ccpPainted) return;
  node.__ccpPainted = true;
  try {
    node.bgcolor = "#1C0F0E";
    node.color = "#9A3412";
  } catch (e) { }

  ccpChain(node, "onDrawBackground", function (ctx) {
    if (this.flags?.collapsed) return;
    const sz = this.renderingSize || this.size || [200, 100];
    const w = sz[0] || 200;
    const h = sz[1] || 100;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
    g.addColorStop(0, "#2A1612");
    g.addColorStop(1, "#170C12");
    ccpRR(ctx, 0, 0, w, h, 12);
    ctx.fillStyle = g;
    ctx.fill();

    const tg = ctx.createLinearGradient(0, 0, w, 0);
    tg.addColorStop(0, "rgba(234,88,12,.94)");
    tg.addColorStop(0.55, "rgba(249,115,22,.94)");
    tg.addColorStop(1, "rgba(225,29,72,.94)");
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

  ccpChain(node, "onDrawForeground", function (ctx) {
    if (this.flags?.collapsed) return;
    const sz = this.renderingSize || this.size || [200, 100];
    const w = sz[0] || 200;
    const h = sz[1] || 100;
    ctx.save();
    const g = ctx.createLinearGradient(0, -TITLE_H, w, h);
    g.addColorStop(0, "#FB923C");
    g.addColorStop(0.5, "#F97316");
    g.addColorStop(1, "#E11D48");
    ccpRR(ctx, -1, -TITLE_H - 1, w + 2, h + TITLE_H + 2, 13);
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();
  });
}

app.registerExtension({
  name: "luori.cc_picker",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_NAME) return;

    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
      const node = this;

      for (const n of ["library", "level", "mode", "index", "trigger", "trigger_on", "seed", "control_after_generate", "subcat"]) {
        const w = widgetOf(node, n);
        if (!w) continue;
        w.hidden = true;
        w.computeSize = () => [0, -4];
        w.draw = () => {};
      }

      const panel = buildNodePanel(node);
      node.__ccpPanel = panel;
      const syncByWidget = {
        library: () => { panel.paintLibs(); panel.paintLevels(); panel.paintCats(); panel.paintMode(); },
        level: () => { panel.paintLevels(); panel.paintCats(); panel.paintMode(); },
        subcat: () => { panel.paintCats(); panel.paintMode(); },
        mode: () => panel.paintMode(),
        index: () => { panel.paintMode(); panel.setPreview(Number(widgetOf(node, "index")?.value || 0)); },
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
        const dw = node.addDOMWidget("ccp_panel", "ccp_panel", panel.wrap);
        dw.serialize = false;
        if (dw.options) dw.options.serialize = false;
        dw.width = Math.round(node.size?.[0] || 420);
        dw.computeSize = () => {
          dw.width = Math.round(node.size?.[0] || 420);
          return [dw.width, panel.getH()];
        };
        dw.computeLayoutSize = () => ({ minHeight: panel.getH(), maxHeight: panel.getH(), minWidth: 200 });
      } else {
        node.addWidget("button", "🖼 浏览 CC 灵感库", null, () => openPicker(node));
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
        setTimeout(() => panel.refresh(), 0);
        return rr;
      };

      const onResize = node.onResize;
      node.onResize = function () {
        const rr = onResize ? onResize.apply(this, arguments) : undefined;
        node.__ccpPanel?.syncWidth();
        return rr;
      };

      ccpInstallPainting(node);
      panel.refresh();
      return r;
    };
  },
});
