import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_NAME = "LuoriPhotosetNode";
const PAGE = 60;

const state = {
  node: null,
  lib: "全部",
  scene: "全部",
  tag: "全部",
  q: "",
  offset: 0,
  total: 0,
  loading: false,
  selected: null,
  fullLoaded: false,
  fullRaw: "",
  fullClean: "",
  facets: null,
};

let searchTimer = null;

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



function injectCSS() {
  
  if (document.getElementById("yp-style")) return;
  const style = document.createElement("style");
  style.id = "yp-style";
  style.textContent = `
.yp-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.72);
  display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px)}
.yp-panel{width:min(1240px,95vw);height:min(860px,92vh);display:flex;flex-direction:column;
  background:var(--comfy-menu-bg,#1d1e24);color:var(--fg-color,#e8e8ea);
  border:1px solid var(--border-color,#3a3b44);border-radius:12px;overflow:hidden;
  box-shadow:0 24px 70px rgba(0,0,0,.6);font-size:13px}
.yp-head{display:flex;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid var(--border-color,#33343c)}
.yp-title{font-size:15px;font-weight:600;white-space:nowrap}
.yp-title span{font-weight:400;opacity:.6;font-size:12px;margin-left:6px}
.yp-search{flex:1;min-width:120px;height:30px;padding:0 10px;border-radius:7px;
  border:1px solid var(--border-color,#3a3b44);background:rgba(255,255,255,.05);color:inherit;font-size:13px;outline:none}
.yp-search:focus{border-color:#4f8cff}
.yp-x{width:30px;height:30px;border-radius:7px;border:1px solid var(--border-color,#3a3b44);
  background:transparent;color:inherit;cursor:pointer;font-size:14px;line-height:1}
.yp-x:hover{background:rgba(255,255,255,.08)}
.yp-filters{display:flex;gap:14px;align-items:center;padding:9px 14px;border-bottom:1px solid var(--border-color,#33343c);flex-wrap:wrap}
.yp-filters label{display:flex;align-items:center;gap:6px;opacity:.85}
.yp-filters select{height:26px;border-radius:6px;border:1px solid var(--border-color,#3a3b44);
  background:rgba(255,255,255,.05);color:inherit;padding:0 6px;font-size:12px;outline:none}
.yp-filters option{background:#1d1e24;color:#e8e8ea}
.yp-hint{margin-left:auto;opacity:.45;font-size:12px}
.yp-body{flex:1;display:flex;min-height:0}
.yp-grid{flex:1;overflow-y:auto;padding:12px;display:grid;gap:10px;
  grid-template-columns:repeat(auto-fill,minmax(118px,1fr));align-content:start}
.yp-card{position:relative;border-radius:8px;overflow:hidden;cursor:pointer;box-sizing:border-box;
  border:2px solid transparent;background:rgba(255,255,255,.04);
  height:0;padding-top:150%;min-height:96px}
.yp-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.yp-card:hover{border-color:rgba(255,255,255,.32)}
.yp-card.on{border-color:#4f8cff;box-shadow:0 0 0 2px rgba(79,140,255,.3)}
.yp-card b{position:absolute;left:5px;top:5px;font-size:10px;font-weight:500;padding:1px 5px;
  border-radius:4px;background:rgba(0,0,0,.66);color:#fff}
.yp-card i{position:absolute;left:5px;bottom:5px;right:5px;font-style:normal;font-size:10px;
  padding:2px 5px;border-radius:4px;background:rgba(0,0,0,.6);color:#dfe3ea;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.yp-side{width:330px;flex:0 0 330px;border-left:1px solid var(--border-color,#33343c);
  display:flex;flex-direction:column;padding:12px;gap:10px;min-height:0}
.yp-big{width:100%;border-radius:8px;background:rgba(255,255,255,.05);object-fit:contain;max-height:46%}
.yp-meta{font-size:12px;opacity:.7;line-height:1.5}
.yp-prompt{flex:1;overflow-y:auto;font-size:12px;line-height:1.55;white-space:pre-wrap;
  background:rgba(0,0,0,.24);border:1px solid var(--border-color,#33343c);border-radius:8px;padding:9px;min-height:80px}
.yp-cleanline{display:flex;align-items:center;gap:6px;font-size:11.5px;opacity:.88;cursor:pointer;user-select:none}
.yp-actions{display:flex;gap:8px}
.yp-actions button{flex:1;height:34px;border-radius:8px;border:1px solid var(--border-color,#3a3b44);
  background:rgba(255,255,255,.06);color:inherit;cursor:pointer;font-size:13px}
.yp-actions button.main{background:#3b6fd4;border-color:#4f8cff;color:#fff;font-weight:600}
.yp-actions button:hover{filter:brightness(1.15)}
.yp-empty{grid-column:1/-1;text-align:center;opacity:.5;padding:40px 0}
.yp-node{position:relative;display:flex;flex-direction:column;gap:7px;padding:10px;box-sizing:border-box;
  width:100%;height:auto;min-height:0;overflow:hidden;border-radius:12px;color:#e8ecf8;font-size:12px;
  background:
    radial-gradient(130% 90% at 100% 0%,rgba(255,46,147,.20) 0%,rgba(255,46,147,0) 58%),
    radial-gradient(120% 85% at 0% 100%,rgba(139,47,247,.24) 0%,rgba(139,47,247,0) 58%),
    linear-gradient(180deg,#1a1230 0%,#130c22 46%,#0d0818 100%);
  border:1px solid rgba(255,255,255,.09);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 -1px 0 rgba(0,0,0,.55),0 10px 26px -8px rgba(0,0,0,.75)}
.yp-node>*{flex:0 0 auto;min-width:0}
.yp-n-head{display:flex;align-items:center;gap:7px;font-size:11px;letter-spacing:.18em;
  font-weight:800;letter-spacing:.06em;background:linear-gradient(92deg,#FF8A3D,#FF2E93 52%,#8B2FF7);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:none}
.yp-n-head .dot{width:8px;height:8px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#FFD166,#FF2E93 55%,#8B2FF7);
  box-shadow:0 0 10px rgba(255,46,147,.9),0 0 2px rgba(255,255,255,.85)}
.yp-n-browse{margin-left:auto;height:23px;padding:0 10px;border-radius:7px;cursor:pointer;
  font-size:11px;letter-spacing:.02em;color:#fff;font-weight:700;
  background:linear-gradient(135deg,#2a1040,#2a1040) padding-box,linear-gradient(90deg,#FF8A3D,#FF2E93,#8B2FF7,#22D3EE) border-box;border:1px solid transparent;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 2px 8px rgba(255,46,147,.35)}
.yp-n-browse:hover{background:linear-gradient(135deg,#3d1a58,#3d1a58) padding-box,linear-gradient(90deg,#FF8A3D,#FF2E93,#8B2FF7,#22D3EE) border-box;border:1px solid transparent;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 4px 14px rgba(255,46,147,.55)}
.yp-n-browse:active{background:linear-gradient(135deg,#1e0c30,#1e0c30) padding-box,linear-gradient(90deg,#FF8A3D,#FF2E93,#8B2FF7,#22D3EE) border-box;border:1px solid transparent;
  box-shadow:inset 0 2px 6px rgba(0,0,0,.5)}
.yp-n-cap{font-size:10.5px;letter-spacing:.1em;color:#9A90C4;margin-top:1px}
.yp-n-cap em{font-style:normal;color:#FFB020;letter-spacing:0}
.yp-n-grid{display:grid;gap:6px}
.yp-scenes{grid-template-columns:repeat(2,minmax(0,1fr))}
.yp-tags{grid-template-columns:repeat(4,minmax(0,1fr))}
.yp-chip{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:1px;padding:5px 3px;border-radius:8px;cursor:pointer;line-height:1.15;
  background-color:var(--cb,#2a1c3f);
  background-image:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.03) 46%,rgba(0,0,0,.3));
  border:1px solid var(--cd,rgba(255,255,255,.12));color:#EDE9FE;text-shadow:0 1px 1px rgba(0,0,0,.45);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -2px 3px rgba(0,0,0,.35),0 2px 5px rgba(0,0,0,.4);
  transition:transform .08s ease,box-shadow .14s ease,filter .14s ease}
.yp-chip:hover{transform:translateY(-1px);filter:brightness(1.12);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.3),0 6px 14px -3px rgba(0,0,0,.6),0 0 0 1px var(--cd,#8B2FF7)}
.yp-chip:active{transform:translateY(0);filter:brightness(.94);
  box-shadow:inset 0 2px 6px rgba(0,0,0,.55)}
.yp-chip.on{background-color:var(--cg,#8B2FF7);color:#fff;border-color:rgba(255,255,255,.72);
  background-image:linear-gradient(180deg,rgba(255,255,255,.45),rgba(255,255,255,.08) 48%,rgba(0,0,0,.2));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.6),inset 0 -2px 5px rgba(0,0,0,.25),
             0 0 0 1px rgba(255,255,255,.35),0 6px 18px -5px var(--cg,#8B2FF7)}
.yp-chip b{max-width:100%;font-size:11px;font-weight:700;white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis}
.yp-chip i{font-style:normal;font-size:9px;opacity:.7}
.yp-chip.on i{opacity:.95}
.yp-chip.sub{background-image:linear-gradient(180deg,rgba(255,255,255,.1),rgba(0,0,0,.22));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 1px 3px rgba(0,0,0,.35)}
.yp-chip.sub:hover{filter:brightness(1.14);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 4px 10px -2px rgba(0,0,0,.55)}
.yp-chip.sub.on{background-image:linear-gradient(180deg,rgba(255,255,255,.4),rgba(255,255,255,.06) 48%,rgba(0,0,0,.18));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 0 0 1px rgba(255,255,255,.3),0 5px 14px -5px var(--cg,#8B2FF7)}
.yp-n-modes{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.yp-n-mode{height:30px;border-radius:8px;cursor:pointer;font-size:11px;letter-spacing:.02em;
  padding:0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#9A90C4;
  background:linear-gradient(180deg,#241634,#180e26);border:1px solid rgba(255,255,255,.1);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.09),0 2px 5px rgba(0,0,0,.4);
  transition:color .12s ease,box-shadow .14s ease,filter .14s ease}
.yp-n-mode:hover{color:#fff;filter:brightness(1.15);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 4px 10px -2px rgba(0,0,0,.55)}
.yp-n-mode:active{box-shadow:inset 0 2px 6px rgba(0,0,0,.55)}
.yp-n-mode.on{color:#fff;font-weight:700;
  background:linear-gradient(135deg,rgba(26,12,48,.86),rgba(26,12,48,.86)) padding-box,linear-gradient(90deg,#FF3D71,#FF8A3D,#FFD166,#4ADE80,#22D3EE,#8B2FF7,#FF2E93,#FF3D71) border-box;border:1px solid transparent;
  text-shadow:0 0 7px rgba(255,255,255,.5);
  box-shadow:inset 0 0 10px rgba(255,255,255,.12),0 0 12px rgba(255,61,113,.55),0 0 22px rgba(34,211,238,.35)}
.yp-n-trg{height:28px;padding:0 9px;border-radius:7px;font-size:11.5px;color:#EDE9FE;outline:none;
  background:linear-gradient(180deg,#120a1e,#1a1029);border:1px solid rgba(255,255,255,.1);
  box-shadow:inset 0 2px 5px rgba(0,0,0,.55),0 1px 0 rgba(255,255,255,.06)}
.yp-n-trg:focus{border-color:#FF2E93;
  box-shadow:inset 0 2px 5px rgba(0,0,0,.5),0 0 0 2px rgba(255,46,147,.25)}
.yp-n-trg::placeholder{color:#6B6288}
.yp-n-seedrow{display:flex;align-items:center;gap:6px;margin-bottom:2px}
.yp-n-seedin{flex:1 1 auto;min-width:0;height:28px;padding:0 9px;border-radius:7px;font-size:11.5px;color:#EDE9FE;outline:none;
  background:linear-gradient(180deg,#120a1e,#1a1029);border:1px solid rgba(255,255,255,.1);
  box-shadow:inset 0 2px 5px rgba(0,0,0,.55),0 1px 0 rgba(255,255,255,.06)}
.yp-n-seedin:focus{border-color:#8B2FF7;
  box-shadow:inset 0 2px 5px rgba(0,0,0,.5),0 0 0 2px rgba(139,47,247,.25)}
.yp-n-lock{flex:0 0 auto;height:28px;padding:0 9px;border-radius:7px;cursor:pointer;font-size:10.5px;white-space:nowrap;
  color:#B9A7E0;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.16);transition:filter .15s}
.yp-n-lock:hover{filter:brightness(1.2)}
.yp-n-trgrow{display:flex;align-items:center;gap:6px}
.yp-n-trgrow .yp-n-trg{flex:1 1 auto;min-width:0}
.yp-n-trgsw{flex:0 0 auto;height:28px;padding:0 9px;border-radius:7px;cursor:pointer;font-size:10.5px;white-space:nowrap;
  color:#9A90C4;background:linear-gradient(180deg,#241634,#180e26);border:1px solid rgba(255,255,255,.1);transition:filter .15s}
.yp-n-trgsw:hover{filter:brightness(1.2)}
.yp-n-trgsw.on{color:#fff;font-weight:700;border-color:rgba(255,46,147,.5);
  background:linear-gradient(135deg,rgba(26,12,48,.9),rgba(26,12,48,.9)) padding-box,linear-gradient(90deg,#FF2E93,#8B2FF7) border-box;
  box-shadow:0 0 10px -2px rgba(255,46,147,.6)}
.yp-n-cleansw{width:100%;height:28px;border-radius:7px;cursor:pointer;font-size:10.5px;padding:0 8px;color:#B9A7E0;background:linear-gradient(180deg,#241634,#180e26);border:1px solid rgba(255,255,255,.12)}
.yp-n-cleansw:hover{filter:brightness(1.15)}
.yp-n-cleansw.on{color:#FFD6E7;border-color:rgba(255,46,147,.5);background:linear-gradient(180deg,#3b1230,#241026)}
.yp-n-prev{position:relative;flex:0 0 200px;height:200px;border-radius:10px;overflow:hidden;
  display:flex;align-items:center;justify-content:center;cursor:zoom-in;
  background:radial-gradient(120% 120% at 50% 0%,rgba(255,46,147,.12),rgba(0,0,0,.42) 72%);
  border:1px solid rgba(255,255,255,.09);
  box-shadow:inset 0 2px 10px rgba(0,0,0,.6),inset 0 -1px 0 rgba(255,255,255,.05),0 1px 0 rgba(255,255,255,.05)}
.yp-n-prev:hover{border-color:rgba(255,46,147,.7);
  box-shadow:inset 0 2px 10px rgba(0,0,0,.55),0 0 16px -4px #FF2E93}
.yp-n-prev img{width:100%;height:100%;object-fit:contain;display:block;
  filter:drop-shadow(0 4px 12px rgba(0,0,0,.55))}
.yp-n-prev.empty::after{content:"排队后这里显示当前提示词对应的缩略图";font-size:10.5px;
  color:#6B6288;letter-spacing:.06em}
.yp-toast{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:100001;
  background:#2b7a4b;color:#fff;padding:9px 18px;border-radius:8px;font-size:13px;
  opacity:0;transition:opacity .2s;pointer-events:none}
.yp-toast.on{opacity:1}
`;
  document.head.appendChild(style);
}



const $ = (sel, root = document) => root.querySelector(sel);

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
  let t = $(".yp-toast");
  if (!t) {
    t = document.createElement("div");
    t.className = "yp-toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.background = ok ? "#2b7a4b" : "#a33";
  t.classList.add("on");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("on"), 1600);
}



function buildModal() {
  const ex = $("#yp-overlay");
  if (ex) { document.body.appendChild(ex); return; }

  const wrap = document.createElement("div");
  wrap.id = "yp-overlay";
  wrap.className = "yp-overlay";
  wrap.innerHTML = `
    <div class="yp-panel">
      <div class="yp-head">
        <div class="yp-title">写真集<span class="yp-count"></span></div>
        <input class="yp-search" type="search" placeholder="搜索提示词内容…">
        <button class="yp-x" title="关闭 (Esc)">✕</button>
      </div>
      <div class="yp-filters">
        <label>场景 <select data-k="scene"></select></label>
        <label>细分 <select data-k="tag"></select></label>
        <span class="yp-hint">单击选中 · 双击直接用 · Esc 关闭</span>
      </div>
      <div class="yp-body">
        <div class="yp-grid"></div>
        <div class="yp-side">
          <img class="yp-big" alt="">
          <div class="yp-meta">未选择</div>
          <div class="yp-prompt"></div>
          <label class="yp-cleanline"><input type="checkbox" class="yp-clean-chk"> 净化水印（同步节点开关，勾选框决定预览与复制版本）</label>
          <div class="yp-actions">
            <button class="yp-use main">用这张</button>
            <button class="yp-copy">复制提示词</button>
          </div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  wrap.addEventListener("mousedown", (e) => {
    if (e.target === wrap) closeModal();
  });
  $(".yp-x", wrap).addEventListener("click", closeModal);

  const grid = $(".yp-grid", wrap);
  grid.addEventListener("scroll", () => {
    if (grid.scrollTop + grid.clientHeight <= grid.scrollHeight - 360) return;
    if (state.loading) {
      if (state._loadingGen === (state._gen || 0)) state._pendingBottom = true;
      return;
    }
    loadMore();
  });

  
  
  const sceneSel = $('select[data-k="scene"]', wrap);
  const tagSel = $('select[data-k="tag"]', wrap);

  sceneSel.addEventListener("change", () => {
    state.scene = sceneSel.value;
    fillSelect(tagSel, ["全部", ...tagsForScene(state.scene)], "全部");
    reload();
  });

  tagSel.addEventListener("change", () => {
    state.tag = tagSel.value;
    const parent = state.facets?.tag_scene?.[state.tag];
    if (parent && parent !== state.scene) {
      state.scene = parent;
      sceneSel.value = parent;
      fillSelect(tagSel, ["全部", ...tagsForScene(parent)], state.tag);
    }
    reload();
  });

  $(".yp-search", wrap).addEventListener("input", (e) => {
    const inputEl = e.target;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      if (!inputEl.isConnected || !$("#yp-overlay") || $(".yp-search") !== inputEl) return;
      state.q = inputEl.value.trim();
      reload();
    }, 260);
  });

  $(".yp-clean-chk", wrap).addEventListener("change", (e) => {
    if (!state.node) return;
    if (!isNodeAlive(state.node)) {
      toast("该节点已不在画布上，请先重新添加节点", false);
      closeModal();
      return;
    }
    setWidget(state.node, "clean_text", !!e.target.checked);
    state.node.__ypPanel?.sync();
    renderModalPrompt();
  });

  $(".yp-use", wrap).addEventListener("click", useSelected);
  $(".yp-copy", wrap).addEventListener("click", async () => {
    if (!state.selected) return;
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
      toast("已复制提示词");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      toast(ok ? "已复制提示词" : "复制失败，请手动全选复制", ok);
    }
  });

  if (!window.__ypEscBound) {
    window.__ypEscBound = true;
    document.addEventListener("keydown", (e) => {
      const ov = $("#yp-overlay");
      if (e.key === "Escape" && ov && isTopOverlay(ov)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal();
      }
    }, true);
  }
}

function closeModal() {
  $("#yp-overlay")?.remove();
  clearTimeout(searchTimer);
  searchTimer = null;
  state._gen = (state._gen || 0) + 1;
  state._openSeq = (state._openSeq || 0) + 1;
  state._seq = (state._seq || 0) + 1;
  state.loading = false;
  state._loadingGen = -1;
  state._pendingBottom = false;
  state.node = null;
  state._pendingNode = null;
  state.selected = null;
  state.fullLoaded = false;
  state.fullRaw = "";
  state.fullClean = "";
}

function fillSelect(sel, values, current) {
  sel.innerHTML = "";
  for (const v of values) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v || "—";
    sel.appendChild(o);
  }
  sel.value = values.includes(current) ? current : values[0];
  state[sel.dataset.k] = sel.value;
}


function tagsForScene(scene) {
  const f = state.facets;
  if (!f) return [];
  const all = f.tags || [];
  if (!scene || scene === "全部") return all;
  const map = f.tag_scene || {};
  if (!Object.keys(map).length) return all; 
  return all.filter((t) => (map[t] || t) === scene);
}

async function loadFacets(force = false) {
  if (state.facets && !force) return state.facets;
  const r = await api.fetchApi("/luori_photoset/info");
  if (!r.ok) throw new Error("HTTP " + r.status);
  const f = await r.json();
  if (!f || !Array.isArray(f.scenes) || !Array.isArray(f.tags)) throw new Error("词库信息格式异常");
  if (!f.tag_scene || !Object.keys(f.tag_scene).length) {
    try {
      const rr = await fetch("/extensions/ComfyUI-Luori-Sunset/photoset_tag_scene.json");
      if (rr.ok) f.tag_scene = await rr.json();
    } catch (e) {
    }
  }
  state.facets = f;
  return f;
}



function cardEl(item) {
  const d = document.createElement("div");
  d.className = "yp-card";
  d.dataset.i = item.i;
  const img = document.createElement("img");
  img.loading = "lazy";
  img.decoding = "async";
  img.draggable = false;
  img.src = api.apiURL(item.thumb);
  img.alt = "#" + item.i;
  const n = document.createElement("b");
  n.textContent = "#" + item.i;
  const t = document.createElement("i");
  t.textContent = item.tag || item.scene || "—";
  d.append(img, n, t);

  d.addEventListener("click", () => selectItem(item, d));
  d.addEventListener("dblclick", () => {
    selectItem(item, d);
    useSelected();
  });
  return d;
}

const gridEl = () => $(".yp-grid");

async function reload() {
  state._gen = (state._gen || 0) + 1;
  state.offset = 0;
  state.total = 0;
  state.selected = null;
  state.fullLoaded = false;
  state.fullRaw = "";
  state.fullClean = "";
  state.loading = false;
  state._loadingGen = -1;
  state._pendingBottom = false;
  state._failUntil = 0;
  autoFill = 0;
  const grid = gridEl();
  if (grid) grid.innerHTML = "";
  const side = $(".yp-side");
  if (side) {
    $(".yp-meta").textContent = "未选择";
    $(".yp-prompt").textContent = "";
    $(".yp-big").removeAttribute("src");
  }
  await loadMore();
}

let autoFill = 0;

async function loadMore() {
  const gen = state._gen || 0;
  if (state._failUntil && Date.now() < state._failUntil) return;
  if (state.loading && state._loadingGen === gen) return;
  if (state.total && state.offset >= state.total) return;
  state.loading = true;
  state._loadingGen = gen;
  const startOffset = state.offset;
  const grid = gridEl();
  let failed = false;
  try {
    const p = new URLSearchParams({
      lib: state.lib, scene: state.scene, tag: state.tag, q: state.q,
      offset: String(startOffset), limit: String(PAGE),
    });
    const r = await api.fetchApi("/luori_photoset/list?" + p.toString());
    if (gen !== (state._gen || 0)) return;
    if (!r.ok) throw new Error("HTTP " + r.status);
    const data = await r.json();
    if (gen !== (state._gen || 0)) return;
    state.total = data.total;
    $(".yp-count").textContent = `共 ${data.total} 条`;
    if (!data.items.length && startOffset === 0) {
      grid.innerHTML = '<div class="yp-empty">这个筛选下没有内容</div>';
    }
    for (const it of data.items) grid.appendChild(cardEl(it));
    state.offset = startOffset + data.items.length;
    if (!data.items.length && startOffset > 0) state.offset = state.total;
  } catch (e) {
    failed = true;
    state._failUntil = Date.now() + 1000;
    state._pendingBottom = false;
    if (gen === (state._gen || 0)) {
      console.error("[提示词库]", e);
      if (grid && grid.isConnected) {
        if (grid.querySelectorAll(".yp-card").length === 0) {
          grid.innerHTML = '<div class="yp-empty">加载失败，请检查网络或稍后重试</div>';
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
    if (grid && grid.isConnected && state.offset < state.total && autoFill < 3 && grid.scrollHeight <= grid.clientHeight + 8) {
      autoFill++;
      return loadMore();
    }
  }
}

function renderModalPrompt() {
  const el = $(".yp-prompt");
  if (!el || !state.selected) return;
  const clean = widgetOf(state.node, "clean_text")?.value !== false;
  if (state.fullLoaded) {
    el.textContent = (clean ? (state.fullClean || state.fullRaw) : state.fullRaw) || "";
  } else {
    el.textContent = state.fullRaw ? state.fullRaw + "\n…（摘要预览，完整原文加载失败）" : itemSnippetFallback();
  }
}

function itemSnippetFallback() {
  return state.selected ? (state.selected.snippet || "") + "…" : "";
}

async function fetchFullPrompt(seq) {
  const it = state.selected;
  if (!it) return false;
  try {
    const r = await api.fetchApi("/luori_photoset/item?i=" + it.i);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    if (seq != null && state._seq !== seq) return false;
    if (state.selected?.i !== it.i) return false;
    state.fullRaw = d.prompt || "";
    state.fullClean = d.prompt_clean || state.fullRaw;
    state.fullLoaded = true;
    renderModalPrompt();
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
  const clean = widgetOf(state.node, "clean_text")?.value !== false;
  return (clean ? (state.fullClean || state.fullRaw) : state.fullRaw) || "";
}

async function selectItem(item, el) {
  const seq = (state._seq = (state._seq || 0) + 1);
  state.selected = item;
  state.fullLoaded = false;
  state.fullRaw = "";
  state.fullClean = "";
  document.querySelectorAll(".yp-card.on").forEach((n) => n.classList.remove("on"));
  el?.classList.add("on");

  $(".yp-big").src = api.apiURL(item.thumb);
  $(".yp-meta").textContent = `#${item.i} · ${item.scene}/${item.tag || "—"}`;
  $(".yp-prompt").textContent = item.snippet + "…";

  const ok = await fetchFullPrompt(seq);
  if (!ok && state._seq === seq && state.selected?.i === item.i) {
    state.fullRaw = item.snippet || "";
    renderModalPrompt();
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
  
  setWidget(node, "library", "全部");
  setWidget(node, "mode", "自选");
  setWidget(node, "index", it.i);
  
  const sc = it.scene;
  setWidget(node, "scene", sc || "全部");
  setWidget(node, "tag", sc ? (it.tag || "全部") : "全部");
  node.__ypPanel?.sync();
  node.__ypPanel?.setPreview(it.i);
  toast(`已选 #${it.i}，排队后生效`);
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
  let f;
  try {
    f = await loadFacets(true);
  } catch (e) {
    if (state._pendingNode === node) state._pendingNode = null;
    toast("写真集词库信息加载失败", false);
    return;
  }
  if (state._openSeq !== openSeq || state._pendingNode !== node) return;
  state._pendingNode = null;
  if (!isNodeAlive(node)) return;
  buildModal();
  state.node = node;
  state.q = "";
  $(".yp-search").value = "";
  const cleanChk = $(".yp-clean-chk");
  if (cleanChk) cleanChk.checked = widgetOf(node, "clean_text")?.value !== false;
  
  state.lib = "全部";
  const wantTag = widgetOf(node, "tag")?.value || "全部";
  state.tag = wantTag;
  fillSelect($('select[data-k="scene"]'), ["全部", ...f.scenes], widgetOf(node, "scene")?.value);
  
  const parentOfTag = f.tag_scene?.[wantTag];
  if (wantTag !== "全部" && parentOfTag && state.scene === "全部") {
    state.scene = parentOfTag;
    $('select[data-k="scene"]').value = parentOfTag;
  }
  fillSelect($('select[data-k="tag"]'), ["全部", ...tagsForScene(state.scene)], wantTag);

  await reload();
  if (state._openSeq !== openSeq || state.node !== node || !isNodeAlive(node)) return;
  const searchEl = $(".yp-search");
  if (searchEl && isTopOverlay($("#yp-overlay"))) searchEl.focus();
}



const SCENE_SKIN = {
  "室内": ["#3a1530", "#FF2E93"],
  "私房诱惑": ["#2a1426", "#FF5C8A"],
  "室外": ["#0d2e38", "#22D3EE"],
  "棚拍": ["#3a1a10", "#FF8A3D"],
  "未分类": ["#241634", "#8B2FF7"],
  "18+": ["#3a0d1c", "#FF3366"],
};

function skinOf(scene) {
  return SCENE_SKIN[scene] || ["#241634", "#8B2FF7"];
}

function mk(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function buildNodePanel(node) {
  injectCSS();
  const wrap = mk("div", "yp-node");
  wrap.style.width = "100%";

  const head = mk("div", "yp-n-head");
  head.append(mk("span", "dot"), document.createTextNode("写真集"));
  const browse = mk("button", "yp-n-browse", "🖼 图库");
  browse.title = "打开图库逐张挑（自选）";
  browse.onclick = (e) => { stopEv(e); openPicker(node); };
  head.append(browse);

  const sceneBox = mk("div", "yp-n-grid yp-scenes");
  const capTag = mk("div", "yp-n-cap", "细分 ");
  const curEm = mk("em", null, "");
  capTag.append(curEm);
  const tagBox = mk("div", "yp-n-grid yp-tags");

  
  const modeBar = mk("div", "yp-n-modes");
  const mRand = mk("button", "yp-n-mode", "∞ 随机");
  const mPick = mk("button", "yp-n-mode", "📌 自选");
  mRand.title = "同一个 seed 抽同一条，改 seed 换一条";
  mPick.title = "固定使用图库里钉住的那条";
  modeBar.append(mRand, mPick);

  const seedRow = mk("div", "yp-n-seedrow");
  const seedIn = mk("input", "yp-n-seedin");
  seedIn.type = "text";
  seedIn.spellcheck = false;
  seedIn.title = "同一个 seed 抽同一条；点右侧按钮切换固定/随机";
  const lockBtn = mk("button", "yp-n-lock");
  seedRow.append(seedIn, lockBtn);

  const trgRow = mk("div", "yp-n-trgrow");
  const trg = mk("input", "yp-n-trg");
  trg.placeholder = "填在这里，打开右侧开关才生效";
  trg.spellcheck = false;
  const trgSw = mk("button", "yp-n-trgsw");
  trgSw.title = "关：写了也不拼。开：拼到提示词最前面";
  trgRow.append(trg, trgSw);

  const cleanBtn = mk("button", "yp-n-cleansw");
  const paintClean = () => {
    const clean = widgetOf(node, "clean_text")?.value !== false;
    cleanBtn.classList.toggle("on", clean);
    cleanBtn.textContent = clean ? "净化水印：开（删文字/字体描述）" : "原样输出：不删字（净化已关）";
    cleanBtn.title = "点一下切换。开：自动删掉画面水印/logo/文字字体描述；关：原词原样输出";
  };
  cleanBtn.onclick = () => {
    const next = widgetOf(node, "clean_text")?.value === false;
    setWidget(node, "clean_text", next);
    paintClean();
  };

  
  const capPrev = mk("div", "yp-n-cap", "当前提示词 · 缩略图");
  const prev = mk("div", "yp-n-prev empty");
  const prevImg = document.createElement("img");
  prevImg.alt = "当前提示词缩略图";
  prevImg.decoding = "async";
  prevImg.draggable = false;
  prevImg.style.display = "none";
  prev.append(prevImg);
  prev.title = "点一下打开图库换一张";
  prev.onclick = (e) => { stopEv(e); openPicker(node); };

  wrap.append(
    head,
    mk("div", "yp-n-cap", "种子 / SEED"),
    seedRow,
    mk("div", "yp-n-cap", "分类 · 每类一色"),
    sceneBox,
    capTag,
    tagBox,
    modeBar,
    mk("div", "yp-n-cap", "触发词 / TRIGGER"),
    trgRow,
    mk("div", "yp-n-cap", "净化水印开关"),
    cleanBtn,
    capPrev,
    prev,
  );

  let facets = null;
  let panelH = 640;
  let currentPreviewIdx = 0;
  let previewSeq = 0;
  let refreshSeq = 0;

  const chip = (name, n, base, onClick, sub) => {
    const [bg, glow] = skinOf(base);
    const b = mk("button", sub ? "yp-chip sub" : "yp-chip");
    b.style.setProperty("--cb", bg);
    b.style.setProperty("--cd", glow + "77");
    b.style.setProperty("--cg", glow);
    b.append(mk("b", null, name), mk("i", null, String(n)));
    b.onclick = onClick;
    return b;
  };

  function paintScenes() {
    if (!facets) return;
    const cur = widgetOf(node, "scene")?.value || "全部";
    sceneBox.innerHTML = "";
    const rows = [["全部", facets.total]].concat(
      facets.scenes.map((s) => [s, facets.scene_counts?.[s] || 0]),
    );
    for (const [name, n] of rows) {
      const b = chip(name, n, name, () => {
        if ((widgetOf(node, "library")?.value || "全部") !== "全部") setWidget(node, "library", "全部");
        setWidget(node, "scene", name);
        setWidget(node, "tag", "全部");
        paintScenes();
        paintTags();
        paintMode();
        relayout();
      });
      if (name === cur) b.classList.add("on");
      sceneBox.append(b);
    }
  }

  function paintTags() {
    if (!facets) return;
    const sc = widgetOf(node, "scene")?.value || "全部";
    const cur = widgetOf(node, "tag")?.value || "全部";
    const tags = tagsForScene(sc);
    curEm.textContent = sc === "全部" ? `· 全部 ${facets.total} 条` : `· ${sc}`;
    tagBox.innerHTML = "";
    const rows = [
      ["全部", sc === "全部" ? facets.total : facets.scene_counts?.[sc] || 0],
    ].concat(tags.map((t) => [t, facets.tag_counts?.[t] || 0]));
    for (const [name, n] of rows) {
      const base = name === "全部" ? sc : facets.tag_scene?.[name] || sc;
      const b = chip(name, n, base, () => {
        if ((widgetOf(node, "library")?.value || "全部") !== "全部") setWidget(node, "library", "全部");
        setWidget(node, "tag", name);
        if (name !== "全部") {
          const p = facets.tag_scene?.[name];
          if (p) setWidget(node, "scene", p);
        }
        paintScenes();
        paintTags();
        paintMode();
        relayout();
      }, true);
      if (name === cur) b.classList.add("on");
      tagBox.append(b);
    }
  }

  function setPreview(i) {
    const n = Math.trunc(Number(i) || 0);
    const mySeq = ++previewSeq;
    const maxN = Number(facets?.total || 0);
    if (!(n > 0) || (maxN > 0 && n > maxN)) {
      currentPreviewIdx = 0;
      prev.classList.add("empty");
      prevImg.style.display = "none";
      prevImg.onload = null;
      prevImg.onerror = null;
      prevImg.removeAttribute("src");
      return;
    }
    const url = `/luori_photoset/thumb/${String(n).padStart(5, "0")}.webp`;
    const src = api.apiURL(url);
    if (prevImg.getAttribute("src") === src && prevImg.style.display !== "none" && !prev.classList.contains("empty") && prevImg.complete && prevImg.naturalWidth > 0) {
      currentPreviewIdx = n;
      return;
    }
    currentPreviewIdx = n;
    prev.classList.remove("empty");
    prevImg.style.display = "block";
    prevImg.onload = () => {
      if (previewSeq !== mySeq || prevImg.getAttribute("src") !== src) return;
      prev.classList.remove("empty");
      prevImg.style.display = "block";
    };
    prevImg.onerror = () => {
      if (previewSeq !== mySeq) return;
      currentPreviewIdx = 0;
      prev.classList.add("empty");
      prevImg.style.display = "none";
    };
    if (prevImg.getAttribute("src") === src) prevImg.removeAttribute("src");
    prevImg.src = src;
  }

  function paintMode() {
    const m = widgetOf(node, "mode")?.value || "随机";
    const idx = widgetOf(node, "index")?.value || 1;
    const sc = widgetOf(node, "scene")?.value || "全部";
    const tg = widgetOf(node, "tag")?.value || "全部";
    const scope = tg !== "全部" ? tg : sc !== "全部" ? sc : "全部分类";
    const picked = m === "自选";
    mRand.classList.toggle("on", !picked);
    mPick.classList.toggle("on", picked);
    mRand.textContent = `∞ 随机 · ${scope}`;
    mPick.textContent = `📌 自选 #${idx}`;
    if (picked) setPreview(idx);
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

  const SEED_MAX = "9007199254740991";
  const seedStr = () => String(widgetOf(node, "seed")?.value ?? 0);
  const paintSeed = () => { if (document.activeElement !== seedIn) seedIn.value = seedStr(); };
  seedIn.addEventListener("change", () => {
    let v = String(seedIn.value || "").trim();
    if (!/^\d+$/.test(v)) { seedIn.value = seedStr(); return; }
    if (v.length > SEED_MAX.length || (v.length === SEED_MAX.length && v > SEED_MAX)) {
      seedIn.value = seedStr();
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
    lockBtn.style.color = fixed ? "#FFD08A" : "#B9A7E0";
    lockBtn.style.borderColor = fixed ? "rgba(255,208,138,.45)" : "rgba(255,255,255,.16)";
    lockBtn.style.background = fixed ? "rgba(255,208,138,.10)" : "rgba(255,255,255,.05)";
    lockBtn.title = fixed
      ? `已锁定：每次都用种子 ${seedStr()}\n点一下切回随机（每次自动换）`
      : `随机中：每次运行自动换种子\n点一下锁定当前值 ${seedStr()}`;
  };
  const stopEv = (e) => {
    if (!e) return;
    try { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); } catch (_) { }
  };
  lockBtn.addEventListener("pointerdown", (e) => stopEv(e), true);
  lockBtn.addEventListener("mousedown", (e) => stopEv(e), true);
  lockBtn.addEventListener("click", (e) => {
    stopEv(e);
    const c = ctrlOf();
    if (c) {
      const v = isFixed() ? "randomize" : "fixed";
      c.value = v;
      try { c.callback?.(v, app.canvas, node); } catch (_) { }
    }
    paintLock();
  });
  paintSeed();
  paintLock();

  const trgOn = () => {
    const w = widgetOf(node, "trigger_on");
    if (w) return w.value !== false;
    return node.__ypTrgOn !== false;
  };
  const paintTrgSw = () => {
    const on = trgOn();
    trgSw.textContent = on ? "✅ 生效" : "⛔ 关闭";
    trgSw.classList.toggle("on", on);
    trgSw.style.color = on ? "#fff" : "#9A90C4";
    trgSw.title = on ? "触发词生效中（会拼到提示词最前面）· 点一下关闭" : "触发词已关闭（写了也不拼）· 点一下开启";
  };
  trgSw.addEventListener("click", () => {
    const next = !trgOn();
    node.__ypTrgOn = next;
    setWidget(node, "trigger_on", next);
    paintTrgSw();
  });
  paintTrgSw();

  
  
  
  function syncWidth() {
    const nodeW = Math.round(node.size?.[0] || 400);
    const dw = node.widgets?.find((w) => w.name === "yp_panel");
    if (dw && Math.abs((dw.width || 0) - nodeW) > 1) dw.width = nodeW;
    if (wrap.style.width !== "100%") wrap.style.width = "100%";
  }

  
  
  function measureReliable() {
    return !!(wrap.isConnected && wrap.clientWidth >= 200);
  }

  function measureNaturalH() {
    if (!measureReliable()) return panelH;
    const lastEl = wrap.lastElementChild;
    const naturalH = lastEl ? Math.ceil(lastEl.offsetTop + lastEl.offsetHeight) + 10 : 0;
    return naturalH > 80 ? naturalH : panelH;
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
      panelH = h;
      let w = Math.round(node.size?.[0] || 400);
      if (clampW) w = Math.max(w, 400);
      
      const cs = node.computeSize?.();
      const need = Math.max(Math.ceil(h + 24), Math.ceil((cs && cs[1]) || 0) + 12);
      const curW = Math.round(node.size?.[0] || 0);
      const curH = Math.round(node.size?.[1] || 0);
      if (Math.abs(curH - need) < 2 && Math.abs(curW - w) < 2) return;
      node.setSize?.([w, need]);
      setTimeout(syncWidth, 0);
      node.setDirtyCanvas?.(true, true);
    });
  }

  if (typeof ResizeObserver === "function") {
    let roTimer = null;
    const ro = new ResizeObserver(() => {
      if (!measureReliable()) return;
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
    paintScenes,
    paintTags,
    paintMode,
    paintSeed,
    paintLock,
    paintClean,
    paintTrg,
    paintTrgSw,
    setPreview,
    relayout,
    syncWidth,
    getH() {
      return measureNaturalH() + 12;
    },
    sync() {
      paintScenes();
      paintTags();
      paintMode();
      paintSeed();
      paintLock();
      paintTrgSw();
      paintClean();
      paintTrg();
      relayout();
    },
    setInfo() {
    },
    async refresh(retry = 0) {
      const seq = retry === 0 ? ++refreshSeq : refreshSeq;
      let f;
      try {
        f = await loadFacets(true);
      } catch (e) {
        console.warn("[写真集] 词库信息加载失败，稍后重试：", e);
        if (seq === refreshSeq && retry < 5 && isNodeAlive(node)) {
          setTimeout(() => {
            if (seq === refreshSeq && isNodeAlive(node)) node.__ypPanel?.refresh(retry + 1);
          }, 1200 * (retry + 1));
        }
        return;
      }
      if (seq !== refreshSeq) return;
      facets = f;
      paintScenes();
      paintTags();
      paintMode();
      paintTrg();
      paintSeed();
      paintLock();
      paintTrgSw();
      paintClean();
      const idx = Number(widgetOf(node, "index")?.value || 0);
      if (idx > 0) setPreview(idx);
      relayout(true);
    },
  };
}



const YP_TITLE_H = 30;

function ypChain(obj, key, fn) {
  const prev = obj[key];
  obj[key] = function (...args) {
    let out;
    try { out = prev?.apply(this, args); } catch (e) { }
    try { fn.apply(this, args); } catch (e) { }
    return out;
  };
}

function ypSize(node) {
  const s = node.renderingSize || node.size || [200, 100];
  return [s[0] || 200, s[1] || 100];
}

function ypRR(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
}

function ypPaintBackground(ctx, node) {
  if (node.flags?.collapsed) return;
  const [w, h] = ypSize(node);
  const th = YP_TITLE_H;
  ctx.save();

  const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
  g.addColorStop(0, "#1D1438");
  g.addColorStop(1, "#100B1F");
  ypRR(ctx, 0, 0, w, h, 12);
  ctx.fillStyle = g;
  ctx.fill();

  const halo1 = ctx.createRadialGradient(w, 0, 0, w, 0, w * 0.9);
  halo1.addColorStop(0, "rgba(255,46,147,.22)");
  halo1.addColorStop(1, "rgba(255,46,147,0)");
  ypRR(ctx, 0, 0, w, h, 12);
  ctx.fillStyle = halo1;
  ctx.fill();

  const halo2 = ctx.createRadialGradient(0, h, 0, 0, h, w * 0.9);
  halo2.addColorStop(0, "rgba(139,47,247,.28)");
  halo2.addColorStop(1, "rgba(139,47,247,0)");
  ypRR(ctx, 0, 0, w, h, 12);
  ctx.fillStyle = halo2;
  ctx.fill();

  const tg = ctx.createLinearGradient(0, 0, w, 0);
  tg.addColorStop(0, "rgba(255,138,61,.92)");
  tg.addColorStop(0.48, "rgba(255,46,147,.92)");
  tg.addColorStop(1, "rgba(139,47,247,.92)");
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(0, -th, w, th, [12, 12, 0, 0]);
  } else {
    ctx.beginPath();
    ctx.rect(0, -th, w, th);
  }
  ctx.fillStyle = tg;
  ctx.fill();

  ctx.restore();
}

function ypPaintFrame(ctx, node) {
  if (node.flags?.collapsed) return;
  const [w, h] = ypSize(node);
  const th = YP_TITLE_H;
  ctx.save();
  const g = ctx.createLinearGradient(0, -th, w, h);
  g.addColorStop(0.0, "#FF8A3D");
  g.addColorStop(0.38, "#FF2E93");
  g.addColorStop(0.74, "#8B2FF7");
  g.addColorStop(1.0, "#22D3EE");
  ypRR(ctx, -1, -th - 1, w + 2, h + th + 2, 13);
  ctx.strokeStyle = g;
  ctx.lineWidth = 1.6;
  ctx.shadowColor = "rgba(255,46,147,.7)";
  ctx.shadowBlur = 15;
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.restore();
}

function ypInstallPainting(node) {
  if (node.__ypPainted) return;
  node.__ypPainted = true;
  try {
    node.bgcolor = "#100B1F";
    node.color = "#3A2A6A";
  } catch (e) { }
  ypChain(node, "onDrawBackground", function (ctx) {
    ypPaintBackground(ctx, this);
  });
  ypChain(node, "onDrawForeground", function (ctx) {
    ypPaintFrame(ctx, this);
  });
}

app.registerExtension({
  name: "luori.photoset",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_NAME) return;

    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
      const node = this;

      
      for (const n of ["library", "scene", "tag", "mode", "index", "clean_text", "trigger", "trigger_on", "seed", "control_after_generate"]) {
        const w = widgetOf(node, n);
        if (!w) continue;
        w.hidden = true;
        w.computeSize = () => [0, -4];
        w.draw = () => {};
      }

      const panel = buildNodePanel(node);
      node.__ypPanel = panel;
      const syncByWidget = {
        library: () => panel.sync(),
        scene: () => { panel.paintScenes(); panel.paintTags(); panel.paintMode(); panel.relayout(); },
        tag: () => { panel.paintScenes(); panel.paintTags(); panel.paintMode(); panel.relayout(); },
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
        
        const dw = node.addDOMWidget("yp_panel", "yp_panel", panel.wrap);
        dw.serialize = false;
        if (dw.options) dw.options.serialize = false;
        
        
        dw.width = Math.round(node.size?.[0] || 400);
        dw.computeSize = () => { dw.width = Math.round(node.size?.[0] || 400); return [dw.width, panel.getH()]; };
        dw.computeLayoutSize = () => ({ minHeight: panel.getH(), maxHeight: panel.getH(), minWidth: 200 });
      } else {
        node.addWidget("button", "🖼 浏览提示词库", null, () => openPicker(node));
      }

      
      const prevExecuted = node.onExecuted;
      node.onExecuted = function (message) {
        try { prevExecuted?.call(this, message); } catch (_) { }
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
        try { panel.relayout(); } catch (_) { }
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
        node.__ypPanel?.syncWidth();
        return rr;
      };

      ypInstallPainting(node);

      panel.refresh();
      return r;
    };
  },
});
