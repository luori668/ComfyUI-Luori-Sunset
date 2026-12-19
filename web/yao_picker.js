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
  facets: null,
};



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
.yp-actions{display:flex;gap:8px}
.yp-actions button{flex:1;height:34px;border-radius:8px;border:1px solid var(--border-color,#3a3b44);
  background:rgba(255,255,255,.06);color:inherit;cursor:pointer;font-size:13px}
.yp-actions button.main{background:#3b6fd4;border-color:#4f8cff;color:#fff;font-weight:600}
.yp-actions button:hover{filter:brightness(1.15)}
.yp-empty{grid-column:1/-1;text-align:center;opacity:.5;padding:40px 0}
.yp-node{display:flex;flex-direction:column;gap:7px;padding:10px;box-sizing:border-box;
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
  if ($("#yp-overlay")) return;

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
    if (state.loading) return;
    if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 360) loadMore();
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

  let timer = null;
  $(".yp-search", wrap).addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = e.target.value.trim();
      reload();
    }, 260);
  });

  $(".yp-use", wrap).addEventListener("click", useSelected);
  $(".yp-copy", wrap).addEventListener("click", async () => {
    if (!state.selected) return;
    const txt = $(".yp-prompt", wrap).textContent || "";
    try {
      await navigator.clipboard.writeText(txt);
      toast("已复制提示词");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast("已复制提示词");
    }
  });

  if (!window.__ypEscBound) {
    window.__ypEscBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("#yp-overlay")) closeModal();
    });
  }
}

function closeModal() {
  $("#yp-overlay")?.remove();
  state.node = null;
  state.selected = null;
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

async function loadFacets() {
  if (state.facets) return state.facets;
  const r = await api.fetchApi("/luori_photoset/info");
  state.facets = await r.json();
  
  if (!state.facets.tag_scene || !Object.keys(state.facets.tag_scene).length) {
    try {
      const rr = await fetch("/extensions/ComfyUI-Luori-Sunset/yao_tag_scene.json");
      if (rr.ok) state.facets.tag_scene = await rr.json();
    } catch (e) {
      
    }
  }
  return state.facets;
}



function cardEl(item) {
  const d = document.createElement("div");
  d.className = "yp-card";
  d.dataset.i = item.i;
  const img = document.createElement("img");
  img.loading = "lazy";
  img.decoding = "async";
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
  state.offset = 0;
  state.total = 0;
  state.selected = null;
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
  if (state.loading) return;
  if (state.total && state.offset >= state.total) return; 
  state.loading = true;
  const grid = gridEl();
  try {
    const p = new URLSearchParams({
      lib: state.lib, scene: state.scene, tag: state.tag, q: state.q,
      offset: String(state.offset), limit: String(PAGE),
    });
    const r = await api.fetchApi("/luori_photoset/list?" + p.toString());
    const data = await r.json();
    state.total = data.total;
    $(".yp-count").textContent = `共 ${data.total} 条`;
    if (!data.items.length && state.offset === 0) {
      grid.innerHTML = '<div class="yp-empty">这个筛选下没有内容</div>';
    }
    for (const it of data.items) grid.appendChild(cardEl(it));
    state.offset += data.items.length;
  } catch (e) {
    console.error("[提示词库]", e);
    grid.innerHTML = '<div class="yp-empty">加载失败，检查控制台</div>';
  } finally {
    state.loading = false;
  }

  
  if (
    grid && state.offset < state.total && autoFill < 3 &&
    grid.scrollHeight <= grid.clientHeight + 8
  ) {
    autoFill++;
    return loadMore();
  }
}

async function selectItem(item, el) {
  state.selected = item;
  document.querySelectorAll(".yp-card.on").forEach((n) => n.classList.remove("on"));
  el?.classList.add("on");

  $(".yp-big").src = api.apiURL(item.thumb);
  $(".yp-meta").textContent = `#${item.i} · ${item.scene}/${item.tag || "—"}`;
  $(".yp-prompt").textContent = item.snippet + "…";

  try {
    const r = await api.fetchApi("/luori_photoset/item?i=" + item.i);
    const d = await r.json();
    if (state.selected?.i === item.i) {
      $(".yp-prompt").textContent = d.prompt_clean || d.prompt;
    }
  } catch (e) {
    
  }
}

function useSelected() {
  if (!state.selected || !state.node) return;
  const node = state.node;
  const it = state.selected;
  
  setWidget(node, "library", "全部");
  setWidget(node, "mode", "自选");
  setWidget(node, "index", it.i);
  
  const sc = it.scene;
  if (sc && sc !== "未分类") {
    setWidget(node, "scene", sc);
    setWidget(node, "tag", it.tag || "全部");
  }
  node.__ypPanel?.sync();
  node.__ypPanel?.setPreview(it.i);
  toast(`已选 #${it.i}，排队后生效`);
  closeModal();
}



async function openPicker(node) {
  injectCSS();
  buildModal();
  state.node = node;
  state.q = "";
  $(".yp-search").value = "";

  const f = await loadFacets();
  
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
  $(".yp-search").focus();
}



const SCENE_SKIN = {
  "室内": ["#3a1530", "#FF2E93"],
  "室外": ["#0d2e38", "#22D3EE"],
  "棚拍": ["#3a1a10", "#FF8A3D"],
  "未分类": ["#241634", "#8B2FF7"],
  "18+": ["#3a0d1c", "#FF3366"],
};
let PANEL_H = 640; 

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
  browse.onclick = () => openPicker(node);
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

  
  const capPrev = mk("div", "yp-n-cap", "当前提示词 · 缩略图");
  const prev = mk("div", "yp-n-prev empty");
  const prevImg = document.createElement("img");
  prevImg.alt = "当前提示词缩略图";
  prevImg.decoding = "async";
  prevImg.style.display = "none"; 
  prev.append(prevImg);
  prev.title = "点一下打开图库换一张";
  prev.onclick = () => openPicker(node);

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
    capPrev,
    prev,
  );

  let facets = null;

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
    const n = Number(i) || 0;
    if (!(n > 0)) {
      prev.classList.add("empty");
      prevImg.removeAttribute("src");
      prevImg.style.display = "none";
      return;
    }
    prev.classList.remove("empty");
    const url = `/luori_photoset/thumb/${String(n).padStart(5, "0")}.webp`;
    const src = api.apiURL(url);
    if (prevImg.getAttribute("src") !== src) prevImg.src = src;
    prevImg.style.display = "block";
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

  const SEED_MAX = "18446744073709551615";
  const seedStr = () => String(widgetOf(node, "seed")?.value ?? 0);
  const paintSeed = () => { if (document.activeElement !== seedIn) seedIn.value = seedStr(); };
  seedIn.addEventListener("change", () => {
    let v = String(seedIn.value || "").trim();
    if (!/^\d+$/.test(v)) { seedIn.value = seedStr(); return; }
    if (v.length > SEED_MAX.length || (v.length === SEED_MAX.length && v > SEED_MAX)) {
      seedIn.value = seedStr();
      toast?.("种子超出范围，已还原");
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

  
  
  function relayout(clampW = false, retry = 0) {
    requestAnimationFrame(() => {
      syncWidth();
      const h = Math.ceil(wrap.offsetHeight) || 0;
      if (h < 80) {
        if (retry < 6) setTimeout(() => relayout(clampW, retry + 1), 80);
        return;
      }
      PANEL_H = h;
      let w = Math.round(node.size?.[0] || 400);
      if (clampW) w = Math.min(Math.max(w, 400), 460);
      
      const cs = node.computeSize?.();
      const need = Math.max(Math.ceil(h + 12), Math.ceil((cs && cs[1]) || 0));
      const curW = Math.round(node.size?.[0] || 0);
      const curH = Math.round(node.size?.[1] || 0);
      if (Math.abs(curH - need) < 2 && Math.abs(curW - w) < 2) return;
      node.setSize?.([w, need]);
      setTimeout(syncWidth, 0);
      node.setDirtyCanvas?.(true, true);
    });
  }

  return {
    wrap,
    paintMode,
    setPreview,
    relayout,
    syncWidth,
    sync() {
      paintScenes();
      paintTags();
      paintMode();
      paintSeed();
      paintLock();
      paintTrgSw();
      relayout();
    },
    setInfo() {
      
    },
    async refresh() {
      facets = await loadFacets();
      paintScenes();
      paintTags();
      paintMode();
      trg.value = widgetOf(node, "trigger")?.value || trg.value;
      paintSeed();
      paintLock();
      paintTrgSw();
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
      if (typeof node.addDOMWidget === "function") {
        
        const dw = node.addDOMWidget("yp_panel", "yp_panel", panel.wrap);
        dw.serialize = false;
        if (dw.options) dw.options.serialize = false;
        
        
        dw.width = Math.round(node.size?.[0] || 400);
        dw.computeSize = () => { dw.width = Math.round(node.size?.[0] || 400); return [dw.width, PANEL_H]; };
      } else {
        node.addWidget("button", "🖼 浏览提示词库", null, () => openPicker(node));
      }

      
      node.onExecuted = function (message) {
        const idx = message?.index?.[0];
        if (typeof idx === "number") {
          setWidget(node, "index", idx);
          panel.setPreview(idx);
        }
        panel.paintMode();
        try { panel.sync(); } catch (_) { }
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
