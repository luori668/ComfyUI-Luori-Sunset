import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const SAVER_CLASS = "LuoriGallerySaver";
const PENDING = new Map();
const TTL = 600000;

const field = (out, detail, key) => {
  const a = (out && out[key]) || (detail && detail[key]);
  if (!Array.isArray(a) || !a.length) return "";
  const v = a[a.length - 1];
  return String(v == null ? "" : v);
};

const nodeClass = (id) => {
  try {
    const g = app.graph;
    if (!g) return "";
    const n = typeof g.getNodeById === "function"
      ? g.getNodeById(id)
      : (g._nodes || []).find((x) => String(x.id) === String(id));
    return String((n && (n.comfyClass || n.type)) || "");
  } catch (e) {
    return "";
  }
};

const hook = () => {
  api.addEventListener("executed", (ev) => {
    const detail = (ev && ev.detail) || ev || {};
    const out = detail.output || detail;
    const text = field(out, detail, "gallery_text").trim();
    const auto = field(out, detail, "gallery_auto") === "1";
    if (!text && !auto) return;
    const node = String(detail.node != null ? detail.node : field(out, detail, "gallery_node"));
    const cls = node ? nodeClass(node) : "";
    if (cls && cls !== SAVER_CLASS) return;
    const pid = String((detail && detail.prompt_id) || "");
    PENDING.set(node + "|" + pid + "|" + (text.slice(0, 48) || "auto"), {
      prompt: text,
      auto: auto,
      pid: pid,
      seed: field(out, detail, "gallery_seed"),
      source: field(out, detail, "gallery_source") || "手动存档",
      at: Date.now(),
    });
  });

  const drop = () => { PENDING.clear(); };
  api.addEventListener("execution_error", drop);
  api.addEventListener("execution_interrupted", drop);

  let backendAutoPromise = null;
  const backendAutoOn = () => {
    if (!backendAutoPromise) {
      backendAutoPromise = api.fetchApi("/luori/api/settings", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => !!(d && d.settings && d.settings.auto_collect))
        .catch(() => false);
      setTimeout(() => { backendAutoPromise = null; }, 30000);
    }
    return backendAutoPromise;
  };

  api.addEventListener("execution_success", async (ev) => {
    const pid = ev && ev.detail && ev.detail.prompt_id;
    if (!PENDING.size || !pid) return;
    const jobs = [];
    for (const [k, job] of PENDING) {
      const mine = job.pid ? job.pid === pid : true;
      if (mine || Date.now() - job.at > TTL) {
        PENDING.delete(k);
        if (mine) jobs.push(job);
      }
    }
    if (!jobs.length) return;
    const skipAuto = await backendAutoOn();
    for (const job of jobs) {
      if (skipAuto && job.auto) continue;
      if (Date.now() - job.at > TTL) continue;
      try {
        const res = await api.fetchApi("/luori/k2/gallery", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: job.prompt,
            seed: job.seed,
            source: job.source,
            rarity: "",
            prompt_id: pid,
            require_image: true,
            node_id: "",
          }),
        });
        if (!res.ok) {
          console.warn("[落日词图库] 存档失败", res.status);
        } else {
          const data = await res.json().catch(() => null);
          if (data && data.skipped) console.warn("[落日词图库] 已跳过", data.skipped);
        }
      } catch (e) { }
    }
  });
};

app.registerExtension({
  name: "luorisunset.GallerySaver",
  async setup() {
    hook();
  },
});
