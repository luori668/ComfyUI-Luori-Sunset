import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

from PIL import Image

import folder_paths
from aiohttp import web
from server import PromptServer

ROOT = Path(folder_paths.get_user_directory()).resolve() / "luori_krea2"
THUMBS = ROOT / "thumbs"
UPLOADS = ROOT / "uploads"
INDEX = ROOT / "gallery.json"
TRASH_FILE = ROOT / "trash.json"
SETTINGS_FILE = ROOT / "settings.json"
TRASH_BIN = ROOT / "trash_bin"
LIMIT = 10000
WARN_AT = 9500
THUMB_MAX = 480
MAX_UPLOAD = 20 * 1024 * 1024
LOCK = threading.Lock()
_save_lock = threading.Lock()

_DEFAULT_SETTINGS = {
    "auto_collect": True,
    "mode": "auto",
    "limit": 10000,
    "copy_original": True,
    "include_preview": False,
    "use_trash": True,
    "delete_output": False,
}


def get_settings():
    s = dict(_DEFAULT_SETTINGS)
    try:
        if SETTINGS_FILE.is_file():
            raw = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                for k in s:
                    if k in raw:
                        s[k] = raw[k]
    except Exception:
        pass
    s["auto_collect"] = bool(s["auto_collect"])
    s["mode"] = "staged" if s["mode"] == "staged" else "auto"
    s["copy_original"] = bool(s["copy_original"])
    s["include_preview"] = bool(s["include_preview"])
    s["use_trash"] = bool(s["use_trash"])
    s["delete_output"] = bool(s["delete_output"])
    try:
        s["limit"] = max(0, int(s["limit"]))
    except Exception:
        s["limit"] = 10000
    return s


def update_settings(patch):
    with _save_lock:
        cur = get_settings()
        if isinstance(patch, dict):
            for k in _DEFAULT_SETTINGS:
                if k in patch:
                    cur[k] = patch[k]
        _ensure()
        tmp = SETTINGS_FILE.with_name("settings.tmp.json")
        tmp.write_text(json.dumps(cur, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, SETTINGS_FILE)
    return get_settings()


def _ensure():
    ROOT.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)


def _empty():
    return {"version": 1, "items": []}


def _read():
    _ensure()
    if not INDEX.is_file():
        return _empty()
    try:
        data = json.loads(INDEX.read_text(encoding="utf-8"))
    except Exception:
        return _empty()
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        return _empty()
    return data


def _write(data):
    _ensure()
    temp = INDEX.with_name("gallery.tmp.json")
    with open(temp, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(data, ensure_ascii=False, indent=1))
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp, INDEX)


def _read_trash():
    _ensure()
    if not TRASH_FILE.is_file():
        return {"version": 1, "items": []}
    try:
        data = json.loads(TRASH_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {"version": 1, "items": []}
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        return {"version": 1, "items": []}
    return data


def _write_trash(data):
    _ensure()
    temp = TRASH_FILE.with_name("trash.tmp.json")
    with open(temp, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(data, ensure_ascii=False, indent=1))
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp, TRASH_FILE)


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _new_id():
    return "g-" + time.strftime("%Y%m%d%H%M%S") + "-" + uuid.uuid4().hex[:6]


def _thumb(source, target):
    with Image.open(source) as image:
        image = image.convert("RGB")
        image.thumbnail((THUMB_MAX, THUMB_MAX))
        image.save(target, format="WEBP", quality=82, method=6)


def _same(path, root):
    try:
        return Path(path).resolve().is_relative_to(Path(root).resolve())
    except Exception:
        return False


def _image_base(kind):
    kind = str(kind or "output").lower()
    if kind == "temp":
        return Path(folder_paths.get_temp_directory()).resolve()
    if kind == "input":
        return Path(folder_paths.get_input_directory()).resolve()
    return Path(folder_paths.get_output_directory()).resolve()


def _open_output_dir():
    target = Path(folder_paths.get_output_directory()).resolve()
    target.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        os.startfile(str(target))
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(target)])
    return target


def _output_path(filename, subfolder="", kind="output"):
    base = _image_base(kind)
    target = (base / str(subfolder or "") / str(filename or "")).resolve()
    if not target.is_relative_to(base):
        return None
    return target if target.is_file() else None


def _first_image(prompt_id):
    try:
        history = PromptServer.instance.prompt_queue.get_history(prompt_id=prompt_id)
    except Exception:
        return None
    entry = (history or {}).get(prompt_id) or {}
    status = entry.get("status") or {}
    if str(status.get("status_str") or "") == "error":
        return None
    outputs = entry.get("outputs") or {}
    fallback = None
    for node_id in outputs:
        node_out = outputs.get(node_id) or {}
        images = node_out.get("images")
        if not isinstance(images, list):
            continue
        for first in images:
            if not isinstance(first, dict) or not first.get("filename"):
                continue
            if str(first.get("type") or "output").lower() == "output":
                return first
            if fallback is None:
                fallback = first
    return fallback


def _locate(row):
    image = row.get("image") or {}
    if row.get("stored"):
        target = (UPLOADS / row.get("stored")).resolve()
        if target.is_relative_to(UPLOADS) and target.is_file():
            return target
    if not image.get("filename"):
        return None
    return _output_path(image.get("filename"), image.get("subfolder"), image.get("type"))


def _row_images(row):
    imgs = row.get("images")
    if isinstance(imgs, list) and imgs:
        return imgs
    im = row.get("image") or {}
    return [{
        "filename": im.get("filename") or "",
        "subfolder": im.get("subfolder") or "",
        "type": im.get("type") or "output",
        "stored": row.get("stored") or "",
        "thumb": row.get("thumb") or "",
        "tab": "最终图",
        "label": "",
        "stage": {},
    }]


def _locate_image(row, entry):
    entry = entry or {}
    stored = entry.get("stored") or row.get("stored")
    if stored:
        target = (UPLOADS / str(stored)).resolve()
        if target.is_relative_to(UPLOADS) and target.is_file():
            return target
    fn = entry.get("filename")
    if fn:
        got = _output_path(fn, entry.get("subfolder"), entry.get("type"))
        if got:
            return got
    return _locate(row)


def _public(row):
    imgs = _row_images(row)
    cover = imgs[0] if imgs else {}
    return {
        "id": row.get("id"),
        "prompt": row.get("prompt", ""),
        "seed": row.get("seed", ""),
        "source": row.get("source", ""),
        "rarity": row.get("rarity", ""),
        "star": bool(row.get("star")),
        "created": row.get("created", ""),
        "has_image": bool(row.get("thumb") or row.get("stored") or row.get("image") or imgs),
        "thumb_url": "/luori/k2/gallery/thumb/" + row.get("id", "") if row.get("thumb") else "",
        "params": row.get("params") or {},
        "stages": row.get("stages") or [],
        "file": str((row.get("image") or {}).get("filename") or row.get("stored") or ""),
        "staged": bool(row.get("staged")),
        "badge": row.get("badge") or "",
        "image_count": len(imgs),
        "w": cover.get("w") or 0,
        "h": cover.get("h") or 0,
    }


def _dir_bytes(path):
    total = 0
    try:
        for entry in Path(path).iterdir():
            if entry.is_file():
                try:
                    total += entry.stat().st_size
                except OSError:
                    pass
    except OSError:
        pass
    return total


def list_payload():
    data = _read()
    items = [r for r in data.get("items", []) if not r.get("staged")]
    counts = {}
    for row in items:
        key = str(row.get("prompt") or "").strip()
        counts[key] = counts.get(key, 0) + 1
    public_items = []
    for row in items:
        item = _public(row)
        item["dup"] = counts.get(str(row.get("prompt") or "").strip(), 1)
        public_items.append(item)
    st = get_settings()
    lim = st["limit"]
    return {
        "items": public_items,
        "total": len(items),
        "limit": lim,
        "warn": int(lim * 0.95) if lim else 0,
        "bytes": _dir_bytes(THUMBS) + _dir_bytes(UPLOADS),
    }


_MISSING = object()
SKIP_NO_IMAGE = "no_image"
SKIP_DUPLICATE = "duplicate"
SKIP_UNUSED = "unused"


def _on_image_chain(prompt_id, node_id):
    if not prompt_id or node_id is None or str(node_id) == "":
        return True
    try:
        history = PromptServer.instance.prompt_queue.get_history(prompt_id=prompt_id)
    except Exception:
        return True
    entry = (history or {}).get(prompt_id) or {}
    item = entry.get("prompt")
    graph = item[2] if isinstance(item, (list, tuple)) and len(item) > 2 else None
    if not isinstance(graph, dict):
        return True
    roots = []
    for nid, out in (entry.get("outputs") or {}).items():
        if not isinstance(out, dict):
            continue
        for key in ("images", "gifs", "videos"):
            val = out.get(key)
            if isinstance(val, list) and val:
                roots.append(str(nid))
                break
    if not roots:
        return True
    target = str(node_id)
    seen = set()
    stack = list(roots)
    while stack:
        nid = stack.pop()
        if nid == target:
            return True
        if nid in seen:
            continue
        seen.add(nid)
        spec = graph.get(nid)
        if not isinstance(spec, dict):
            continue
        inputs = spec.get("inputs")
        if not isinstance(inputs, dict):
            continue
        for val in inputs.values():
            if isinstance(val, (list, tuple)) and len(val) == 2:
                stack.append(str(val[0]))
    return False


def _prompt_graph(prompt_id):
    if not prompt_id:
        return None, None
    try:
        history = PromptServer.instance.prompt_queue.get_history(prompt_id=prompt_id)
    except Exception:
        return None, None
    entry = (history or {}).get(prompt_id) or {}
    item = entry.get("prompt")
    graph = item[2] if isinstance(item, (list, tuple)) and len(item) > 2 else None
    if not isinstance(graph, dict):
        return None, None
    return graph, entry


def _chain_nodes(graph, entry):
    roots = []
    for nid, out in (entry.get("outputs") or {}).items():
        if not isinstance(out, dict):
            continue
        for key in ("images", "gifs", "videos"):
            val = out.get(key)
            if isinstance(val, list) and val:
                roots.append(str(nid))
                break
    if not roots:
        return None
    seen = set()
    stack = list(roots)
    while stack:
        nid = stack.pop()
        if nid in seen:
            continue
        seen.add(nid)
        spec = graph.get(nid)
        inputs = spec.get("inputs") if isinstance(spec, dict) else None
        if isinstance(inputs, dict):
            for val in inputs.values():
                if isinstance(val, (list, tuple)) and len(val) == 2:
                    stack.append(str(val[0]))
    return seen


def _resolve_value(graph, val, hops=0):
    if isinstance(val, (list, tuple)) and val:
        if hops >= 5:
            return None
        up = graph.get(str(val[0]))
        ins = up.get("inputs") if isinstance(up, dict) else None
        if isinstance(ins, dict):
            for key in ("seed", "noise_seed", "sampler_name", "scheduler", "value", "int", "number", "steps", "cfg"):
                if key in ins:
                    return _resolve_value(graph, ins[key], hops + 1)
        return None
    if isinstance(val, (dict, list, tuple)):
        return None
    return val


def _sampler_depth(graph, nid, sset, seen):
    if nid in seen:
        return 0
    seen = set(seen)
    seen.add(nid)
    spec = graph.get(nid)
    ins = spec.get("inputs") if isinstance(spec, dict) else None
    best = 0
    if isinstance(ins, dict):
        for val in ins.values():
            if isinstance(val, (list, tuple)) and val:
                up = str(val[0])
                if up in graph:
                    d = _sampler_depth(graph, up, sset, seen)
                    if up in sset:
                        d += 1
                    if d > best:
                        best = d
    return best


def _node_key(nid):
    try:
        return (0, int(nid))
    except Exception:
        return (1, str(nid))


def _build_stages(graph, ids, chain):
    if chain is not None:
        ids = [n for n in ids if n in chain]
    if not ids:
        return []
    sset = set(ids)
    depth = {n: _sampler_depth(graph, n, sset, set()) for n in ids}
    ids.sort(key=lambda n: (depth[n], _node_key(n)))
    labels = ["一采", "二采", "三采", "四采", "五采", "六采", "七采", "八采", "九采", "十采"]
    fields = [("seed", ("seed", "noise_seed")), ("steps", ("steps",)), ("cfg", ("cfg",)),
              ("sampler", ("sampler_name", "sampler")), ("scheduler", ("scheduler",)),
              ("denoise", ("denoise",)), ("start", ("start_at_step",)), ("end", ("end_at_step",))]
    out = []
    for i, nid in enumerate(ids):
        spec = graph.get(nid)
        ins = spec.get("inputs") if isinstance(spec, dict) else None
        if not isinstance(ins, dict):
            continue
        st = {"label": labels[i] if i < len(labels) else str(i + 1) + "采",
              "node": "#" + str(nid), "kind": str(spec.get("class_type") or "")}
        for key, sources in fields:
            for src in sources:
                if src not in ins:
                    continue
                val = _resolve_value(graph, ins[src])
                if val is not None and val != "" and not isinstance(val, (list, tuple, dict)):
                    st[key] = val
                    break
        out.append(st)
    return out


def _extract_all(prompt_id):
    graph, entry = _prompt_graph(prompt_id)
    if graph is None:
        return {"params": {}, "stages": []}
    out = {}
    fields = {"steps": "steps", "cfg": "cfg", "sampler_name": "sampler",
              "scheduler": "scheduler", "denoise": "denoise"}
    loras = []
    lora_details = []
    sampler_ids = []
    chain = _chain_nodes(graph, entry)
    all_ids = sorted(graph.keys(), key=_node_key)
    if chain:
        ordered_ids = [n for n in all_ids if str(n) in chain] + [n for n in all_ids if str(n) not in chain]
    else:
        ordered_ids = all_ids
    for nid in ordered_ids:
        spec = graph.get(nid)
        if not isinstance(spec, dict):
            continue
        ct = str(spec.get("class_type") or "")
        ins = spec.get("inputs")
        if not isinstance(ins, dict):
            continue
        low = ct.lower()
        if "sampler" in low and "select" not in low:
            sampler_ids.append(str(nid))
        if "sampler" in low or "scheduler" in low:
            for key, field in fields.items():
                val = ins.get(key)
                if field not in out and not isinstance(val, (list, tuple, dict)) and val not in (None, ""):
                    out[field] = val
        if any(tag in low for tag in ("checkpointloader", "unetloader", "modelloader", "diffusionloader")):
            for key in ("ckpt_name", "unet_name", "model_name", "checkpoint_name"):
                val = ins.get(key)
                if isinstance(val, str) and val and "model" not in out:
                    out["model"] = val
        if ct.startswith("Empty") and "Latent" in ct:
            width = ins.get("width")
            height = ins.get("height")
            if isinstance(width, int) and isinstance(height, int) and "size" not in out:
                out["size"] = str(width) + "x" + str(height)
        if "lora" in low:
            val = ins.get("lora_name")
            if isinstance(val, str) and val and val not in loras and len(loras) < 32:
                loras.append(val)
                lora_details.append({
                    "name": val,
                    "model_strength": _resolve_value(graph, ins.get("strength_model")),
                    "clip_strength": _resolve_value(graph, ins.get("strength_clip")),
                })
            raw_lora_text = ins.get("text") if isinstance(ins.get("text"), str) else ""
            for tag in re.finditer(r"<lora:([^:<>]+):([0-9.]+)(?::([0-9.]+))?>", raw_lora_text):
                nm = tag.group(1).strip()
                if not nm or nm in loras or len(loras) >= 32:
                    continue
                sm = float(tag.group(2))
                sc = float(tag.group(3)) if tag.group(3) is not None else sm
                loras.append(nm)
                lora_details.append({"name": nm, "model_strength": sm, "clip_strength": sc})
    if loras:
        out["loras"] = ", ".join(loras)
        out["lora_details"] = lora_details
    return {"params": out, "stages": _build_stages(graph, sampler_ids, chain)}


def _extract_params(prompt_id):
    return _extract_all(prompt_id)["params"]


def _extract_stages(prompt_id):
    return _extract_all(prompt_id)["stages"]


def _as_text(val):
    return val.strip() if isinstance(val, str) else ""


def _outputs_text(entry, chain):
    found = []
    outputs = entry.get("outputs") or {}
    for nid in sorted(outputs, key=_node_key):
        if chain is not None and str(nid) not in chain:
            continue
        spec = outputs.get(nid)
        if not isinstance(spec, dict):
            continue
        for key in ("text", "string"):
            val = spec.get(key)
            rows = val if isinstance(val, (list, tuple)) else [val]
            for row in rows:
                s = _as_text(row)
                if s and s not in found and not s.startswith("（未开启"):
                    found.append(s)
    return found


def _upstream(graph, seeds):
    seen = set()
    stack = list(seeds)
    while stack:
        nid = stack.pop()
        if nid in seen:
            continue
        seen.add(nid)
        spec = graph.get(nid)
        ins = spec.get("inputs") if isinstance(spec, dict) else None
        if isinstance(ins, dict):
            for val in ins.values():
                if isinstance(val, (list, tuple)) and len(val) == 2:
                    stack.append(str(val[0]))
    return seen


def _graph_texts(graph, chain):
    pos_seeds = []
    neg_seeds = []
    for spec in graph.values():
        ins = spec.get("inputs") if isinstance(spec, dict) else None
        if not isinstance(ins, dict):
            continue
        for key, seeds in (("positive", pos_seeds), ("negative", neg_seeds)):
            val = ins.get(key)
            if isinstance(val, (list, tuple)) and len(val) == 2:
                seeds.append(str(val[0]))
    neg = _upstream(graph, neg_seeds) - _upstream(graph, pos_seeds)
    found = []
    for nid in sorted(graph, key=_node_key):
        if chain is not None and str(nid) not in chain:
            continue
        if str(nid) in neg:
            continue
        spec = graph.get(nid)
        ct = str(spec.get("class_type") or "") if isinstance(spec, dict) else ""
        if "TextEncode" not in ct and ct not in ("PrimitiveNode", "PrimitiveString", "Text"):
            continue
        ins = spec.get("inputs")
        if not isinstance(ins, dict):
            continue
        for key in ("text", "value", "string"):
            s = _as_text(ins.get(key))
            if s and s not in found:
                found.append(s)
                break
    return found


def auto_prompt(prompt_id):
    graph, entry = _prompt_graph(prompt_id)
    if graph is None:
        return ""
    chain = _chain_nodes(graph, entry)
    rows = _outputs_text(entry, chain)
    for s in _graph_texts(graph, chain):
        if not any(s in r for r in rows):
            rows.append(s)
    return "\n".join(rows[:6])[:4000]


def _cond_texts(graph, cond_vals, exclude_nodes):
    found = []
    seen_nodes = set()
    queue = [str(v[0]) for v in cond_vals if isinstance(v, (list, tuple)) and len(v) == 2]
    while queue:
        nid = queue.pop(0)
        if nid in seen_nodes or nid in exclude_nodes:
            continue
        seen_nodes.add(nid)
        spec = graph.get(nid)
        if not isinstance(spec, dict):
            continue
        ct = str(spec.get("class_type") or "")
        if ct == "ConditioningZeroOut":
            continue
        ins = spec.get("inputs")
        if not isinstance(ins, dict):
            continue
        if any(k in ct for k in ("TextEncode", "Prompt", "Text", "Primitive")):
            for key in ("text", "value", "string"):
                s = _as_text(ins.get(key))
                if s and s not in found:
                    found.append(s)
                if s:
                    break
        for v in ins.values():
            if isinstance(v, (list, tuple)) and len(v) == 2:
                up = str(v[0])
                if up not in seen_nodes and up not in exclude_nodes:
                    queue.append(up)
    return found


def _cond_graph_prompts(pid):
    graph, entry = _prompt_graph(pid)
    if graph is None or entry is None:
        return "", ""
    pos_seeds = []
    neg_seeds = []
    for spec in graph.values():
        ins = spec.get("inputs") if isinstance(spec, dict) else None
        if not isinstance(ins, dict):
            continue
        for key, bag in (("positive", pos_seeds), ("negative", neg_seeds)):
            val = ins.get(key)
            if isinstance(val, (list, tuple)) and len(val) == 2:
                bag.append(val)
    pos_ids = _upstream(graph, [str(v[0]) for v in pos_seeds]) if pos_seeds else set()
    neg_ids = _upstream(graph, [str(v[0]) for v in neg_seeds]) if neg_seeds else set()
    neg_only = neg_ids - pos_ids
    pos_roots = {str(v[0]) for v in pos_seeds}
    neg_roots = {str(v[0]) for v in neg_seeds}
    pos_list = _cond_texts(graph, pos_seeds, neg_only)
    neg_exclude = (pos_ids - neg_ids) | (pos_roots - neg_roots)
    neg_list = _cond_texts(graph, neg_seeds, neg_exclude)
    return "\n".join(pos_list[:8]), "\n".join(neg_list[:8])


_IMG_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp", ".bmp")


def _png_meta(source):
    try:
        with Image.open(source) as im:
            info = dict(im.info or {})
            size = im.size
        return size[0], size[1], info
    except Exception:
        return 0, 0, {}


def _write_webp_original(source, target, info):
    with Image.open(source) as im:
        im.convert("RGB").save(target, format="WEBP", quality=95, method=6)
    side = {}
    for key in ("workflow", "prompt"):
        val = info.get(key)
        if isinstance(val, (str, dict)):
            side[key] = val
    if side:
        (target.parent / (target.name + ".meta.json")).write_text(
            json.dumps(side, ensure_ascii=False), encoding="utf-8"
        )


def _single_image_entry(row_id, image, copy_original, start_idx=0):
    entry = {
        "filename": str(image.get("filename") or ""),
        "subfolder": str(image.get("subfolder") or ""),
        "type": str(image.get("type") or "output"),
        "save_node": "",
        "label": "",
        "tab": "最终图",
        "stage": {},
        "w": 0,
        "h": 0,
        "bytes": 0,
        "stored": "",
        "thumb": "",
    }
    src = _output_path(entry["filename"], entry["subfolder"], entry["type"])
    if not src or src.suffix.lower() not in _IMG_SUFFIXES:
        return None
    tag = "%s_%d" % (row_id, start_idx)
    w, h, info = _png_meta(src)
    entry["w"], entry["h"] = w, h
    try:
        entry["bytes"] = src.stat().st_size
    except OSError:
        pass
    _ensure()
    try:
        if copy_original:
            suffix = src.suffix.lower()
            if suffix not in _IMG_SUFFIXES:
                suffix = ".png"
            name = tag + suffix
            shutil.copy2(str(src), str(UPLOADS / name))
            entry["stored"] = name
        else:
            name = tag + ".webp"
            _write_webp_original(src, UPLOADS / name, info)
            entry["stored"] = name
    except Exception:
        entry["stored"] = ""
    try:
        tname = tag + ".webp"
        _thumb(src, THUMBS / tname)
        entry["thumb"] = tname
    except Exception:
        entry["thumb"] = ""
    return entry


def _build_image_entries(row_id, pid, allow_preview=False, copy_original=True, skip_keys=None, start_idx=0, ext=None):
    graph, entry = _prompt_graph(pid)
    if graph is None or entry is None:
        return []
    ext = ext or _extract_all(pid)
    stages = ext.get("stages") or []
    smap = {}
    for st in stages:
        node = str(st.get("node") or "").lstrip("#")
        if node:
            smap[node] = st
    sset = set(smap.keys())
    for nid, spec in graph.items():
        if isinstance(spec, dict):
            low = str(spec.get("class_type") or "").lower()
            if "sampler" in low and "select" not in low:
                sset.add(str(nid))
    raw = []
    outputs = entry.get("outputs") or {}
    for nid in sorted(outputs, key=_node_key):
        node_out = outputs.get(nid)
        if not isinstance(node_out, dict):
            continue
        imgs = node_out.get("images")
        if not isinstance(imgs, list):
            continue
        for im in imgs:
            if not isinstance(im, dict) or not im.get("filename"):
                continue
            fn = str(im.get("filename") or "")
            if not fn.lower().endswith(_IMG_SUFFIXES):
                continue
            meta = im.get("metadata")
            if isinstance(meta, dict) and str(meta.get("kind") or "").lower() in ("video", "audio"):
                continue
            typ = str(im.get("type") or "output").lower()
            up = _upstream(graph, [str(nid)])
            my_samps = [s for s in sset if s in up]
            best_s = max(my_samps, key=lambda s: _sampler_depth(graph, s, sset, set())) if my_samps else ""
            depth_val = _sampler_depth(graph, best_s, sset, set()) if best_s else 0
            st = smap.get(best_s) or {}
            raw.append({
                "filename": str(im.get("filename")),
                "subfolder": str(im.get("subfolder") or ""),
                "type": typ,
                "save_node": str(nid),
                "label": str(st.get("label") or ""),
                "depth": depth_val,
                "stage": {k: st[k] for k in ("label", "node", "seed", "steps", "cfg", "sampler", "scheduler", "denoise", "start", "end") if k in st},
            })
    formal = [r for r in raw if r["type"] == "output"]
    chosen = formal if formal else (raw if allow_preview else [])
    chosen.sort(key=lambda r: (-r["depth"], _node_key(r["save_node"])))
    skip_keys = skip_keys or set()
    out = []
    used_tabs = set()
    cur_idx = start_idx
    for item in chosen:
        key = (item["filename"], item["subfolder"], item["type"])
        if key in skip_keys:
            continue
        skip_keys.add(key)
        st_entry = _single_image_entry(row_id, item, copy_original, cur_idx)
        if not st_entry:
            continue
        cur_idx += 1
        st_entry["save_node"] = item["save_node"]
        st_entry["label"] = item["label"]
        st_entry["stage"] = item["stage"]
        base_tab = "最终图" if not out and start_idx == 0 else ((item["label"] + "图") if item["label"] else ("节点" + item["save_node"]))
        tab = base_tab
        n = 2
        while tab in used_tabs:
            tab = "%s %d" % (base_tab, n)
            n += 1
        used_tabs.add(tab)
        st_entry["tab"] = tab
        out.append(st_entry)
    return out


def _stage_seed(row):
    imgs = row.get("images") or []
    if imgs and isinstance(imgs[0], dict):
        st = imgs[0].get("stage") or {}
        if st.get("seed") not in (None, ""):
            return str(st["seed"])
    params = row.get("params") or {}
    return str(params.get("seed") or "") if params.get("seed") not in (None, "") else ""


def add_item(prompt, seed="", source="", rarity="", prompt_id="", require_image=False, image=_MISSING, node_id="",
             explicit_prompt=False, staged=False, auto_images=False, allow_empty=False):
    pid = str(prompt_id or "")
    text = str(prompt or "").strip()
    explicit = bool(explicit_prompt or prompt and str(prompt).strip())
    neg_text = ""
    if pid and (not text or auto_images):
        try:
            pos_auto, neg_auto = _cond_graph_prompts(pid)
            neg_text = neg_auto
            if not text and auto_images and pos_auto:
                text = pos_auto
        except Exception:
            pass
    if not text and pid:
        text = auto_prompt(pid)
    if not text:
        if allow_empty and auto_images:
            text = "（无文本提示词）"
        else:
            raise ValueError("empty_prompt")
    with _save_lock:
        data = _read()
        items = data.get("items", [])
        existing = None
        if pid:
            for old in reversed(items):
                if str(old.get("prompt_id") or "") == pid:
                    existing = old
                    break
        if existing is not None:
            changed = False
            if explicit and text and text != existing.get("prompt"):
                existing["prompt"] = text
                changed = True
            if neg_text and not existing.get("negative"):
                existing["negative"] = neg_text
                changed = True
            if auto_images:
                st = get_settings()
                cur_imgs = _row_images(existing)
                have = {(x.get("filename"), x.get("subfolder") or "", x.get("type") or "output") for x in cur_imgs}
                fresh = _build_image_entries(
                    str(existing.get("id")), pid,
                    allow_preview=(bool(existing.get("staged")) and st["include_preview"]),
                    copy_original=st["copy_original"],
                    skip_keys=have,
                    start_idx=len(cur_imgs),
                    ext={"params": existing.get("params") or {}, "stages": existing.get("stages") or []},
                )
                if fresh:
                    if isinstance(existing.get("images"), list) and existing["images"]:
                        existing["images"].extend(fresh)
                    else:
                        existing["images"] = cur_imgs + fresh
                    changed = True
            if changed:
                _write(data)
                return _public(existing)
            return SKIP_DUPLICATE
        lim = get_settings()["limit"]
        if lim > 0 and len(items) >= lim:
            raise OverflowError("full")
        if not auto_images and not _on_image_chain(pid, node_id):
            return SKIP_UNUSED
        st = get_settings()
        ext = _extract_all(pid) if pid else {"params": {}, "stages": []}
        row_id = _new_id()
        imgs = []
        if auto_images and pid:
            imgs = _build_image_entries(
                row_id, pid,
                allow_preview=(bool(staged) and st["include_preview"]),
                copy_original=st["copy_original"],
                ext=ext,
            )
        if image is _MISSING and pid and not auto_images:
            image = _first_image(pid)
        if not imgs and isinstance(image, dict) and image.get("filename"):
            single = _single_image_entry(row_id, image, st["copy_original"])
            if single:
                imgs = [single]
        if require_image and not imgs:
            return SKIP_NO_IMAGE
        cover = imgs[0] if imgs else {}
        cover_image = ({"filename": cover.get("filename"), "subfolder": cover.get("subfolder"), "type": cover.get("type")}
                       if cover.get("filename") else (image if isinstance(image, dict) else {}))
        row = {
            "id": row_id,
            "prompt": text,
            "negative": neg_text,
            "prompt_id": pid,
            "seed": str(seed or "") or _stage_seed({"images": imgs, "params": ext["params"]}),
            "source": str(source or ""),
            "rarity": str(rarity or ""),
            "created": _now(),
            "star": False,
            "staged": bool(staged),
            "params": ext["params"],
            "stages": ext["stages"],
            "image": cover_image or {},
            "images": imgs,
            "thumb": cover.get("thumb") or "",
            "stored": cover.get("stored") or "",
        }
        items.append(row)
        data["items"] = items
        _write(data)
        return _public(row)


def _clean_badge(value):
    return re.sub(r"\s+", "", str(value or ""))[:12]


def _model_from_info(info):
    raw = (info or {}).get("prompt")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = None
    if not isinstance(raw, dict):
        return ""
    for spec in raw.values():
        if not isinstance(spec, dict):
            continue
        ins = spec.get("inputs") or {}
        for key in ("unet_name", "ckpt_name", "model_name"):
            val = ins.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return ""


def add_upload(data_bytes, prompt, filename="", source="手动", badge=""):
    text = str(prompt or "").strip()
    if not text:
        raise ValueError("empty_prompt")
    if len(data_bytes) > MAX_UPLOAD:
        raise OverflowError("too_large")
    with _save_lock:
        data = _read()
        items = data.get("items", [])
        lim = get_settings()["limit"]
        if lim > 0 and len(items) >= lim:
            raise OverflowError("full")
        tag = _clean_badge(badge)
        row = {
            "id": _new_id(),
            "prompt": text,
            "negative": "",
            "seed": "",
            "source": str(source or "手动"),
            "rarity": "",
            "created": _now(),
            "star": False,
            "staged": False,
            "badge": tag,
            "params": {},
            "stages": [],
            "image": {"filename": str(filename or "")},
            "images": [],
            "thumb": "",
            "stored": "",
        }
        _ensure()
        suffix = Path(str(filename or "")).suffix.lower()
        if suffix not in _IMG_SUFFIXES:
            suffix = ".png"
        stored = row["id"] + suffix
        target = UPLOADS / stored
        with open(target, "wb") as handle:
            handle.write(data_bytes)
        try:
            with Image.open(target) as probe:
                probe.verify()
            w, h, _info = _png_meta(target)
            auto_model = _model_from_info(_info)
            if auto_model:
                row["params"]["model"] = auto_model
            tname = row["id"] + ".webp"
            _thumb(target, THUMBS / tname)
            row["stored"] = stored
            row["thumb"] = tname
            row["images"] = [{
                "filename": str(filename or ""),
                "subfolder": "",
                "type": "upload",
                "save_node": "",
                "label": "",
                "tab": "最终图",
                "stage": {},
                "w": w,
                "h": h,
                "bytes": len(data_bytes),
                "stored": stored,
                "thumb": tname,
            }]
        except Exception:
            try:
                target.unlink()
            except OSError:
                pass
            raise ValueError("bad_image")
        items.append(row)
        data["items"] = items
        _write(data)
        return _public(row)


def toggle_star(item_id, star):
    with _save_lock:
        data = _read()
        for row in data.get("items", []):
            if row.get("id") == item_id:
                row["star"] = bool(star)
                _write(data)
                return _public(row)
    raise KeyError(item_id)


def remove_item(item_id, purge=False):
    with _save_lock:
        data = _read()
        items = data.get("items", [])
        keep = []
        found = None
        for row in items:
            if row.get("id") == item_id and found is None:
                found = row
                continue
            keep.append(row)
        if found is None:
            raise KeyError(item_id)
        if not purge:
            tdata = _read_trash()
            titems = tdata.get("items", [])
            titems.insert(0, found)
            tdata["items"] = titems
            data["items"] = keep
            _write(data)
            _write_trash(tdata)
            return {"removed": item_id, "purged": False, "trashed": True}
        purged = False
        if purge:
            target = _locate(found)
            if target and _same(target, folder_paths.get_output_directory()):
                try:
                    target.unlink()
                    purged = True
                except OSError:
                    purged = False
        thumb = found.get("thumb")
        if thumb:
            try:
                (THUMBS / thumb).unlink()
            except OSError:
                pass
        stored = found.get("stored")
        if stored:
            try:
                (UPLOADS / stored).unlink()
            except OSError:
                pass
        data["items"] = keep
        _write(data)
        return {"removed": item_id, "purged": purged}


def export_text(only_star=False):
    data = _read()
    lines = []
    for row in data.get("items", []):
        if only_star and not row.get("star"):
            continue
        lines.append(str(row.get("prompt", "")).replace("\n", " ").strip())
    return "\n".join(line for line in lines if line)


routes = PromptServer.instance.routes


@routes.get("/luori/k2/gallery")
async def gallery_list(request):
    try:
        return web.json_response(list_payload(), headers={"Cache-Control": "no-store"})
    except Exception as exc:
        return web.json_response({"error": str(exc)[:120]}, status=500)


@routes.post("/luori/k2/gallery")
async def gallery_add(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    if not isinstance(body, dict):
        return web.json_response({"error": "bad_request"}, status=400)
    pid = str(body.get("prompt_id") or "")
    strict = bool(body.get("require_image"))
    text = str(body.get("prompt") or "").strip()
    want_auto = not text and bool(pid)
    image = _first_image(pid) if pid else None
    if want_auto:
        text = auto_prompt(pid)
    for _ in range(12):
        if (not strict or image is not None) and not (want_auto and not text):
            break
        if not pid:
            break
        await asyncio.sleep(0.08)
        if image is None:
            image = _first_image(pid)
        if want_auto and not text:
            text = auto_prompt(pid)
    try:
        row = add_item(
            text,
            body.get("seed", ""),
            body.get("source", ""),
            body.get("rarity", ""),
            pid,
            require_image=strict,
            image=image,
            node_id=body.get("node_id", ""),
        )
        if isinstance(row, str):
            return web.json_response({"skipped": row}, status=200)
        return web.json_response({"item": row, "total": len(_read().get("items", []))}, status=201)
    except OverflowError:
        return web.json_response({"error": "full", "limit": get_settings()["limit"]}, status=409)
    except ValueError:
        return web.json_response({"error": "empty_prompt"}, status=400)


@routes.post("/luori/k2/gallery/manual")
async def gallery_manual(request):
    try:
        multipart = await request.multipart()
        payload = None
        text = ""
        name = ""
        badge = ""
        async for part in multipart:
            if part.name == "image" and part.filename is not None:
                chunks = []
                size = 0
                while True:
                    chunk = await part.read_chunk()
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_UPLOAD:
                        return web.json_response({"error": "too_large"}, status=413)
                    chunks.append(chunk)
                payload = b"".join(chunks)
                name = part.filename
            elif part.name == "prompt":
                text = (await part.read()).decode("utf-8", "replace")
            elif part.name == "badge":
                badge = (await part.read()).decode("utf-8", "replace")
        if payload is None:
            return web.json_response({"error": "image_required"}, status=400)
        row = add_upload(payload, text, name, badge=badge)
        return web.json_response({"item": row, "total": len(_read().get("items", []))}, status=201)
    except OverflowError as exc:
        if str(exc) == "full":
            return web.json_response({"error": "full", "limit": get_settings()["limit"]}, status=409)
        return web.json_response({"error": "too_large"}, status=413)
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:
        return web.json_response({"error": str(exc)[:120]}, status=500)


@routes.post("/luori/k2/gallery/star")
async def gallery_star(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    try:
        row = toggle_star(str(body.get("id", "")), bool(body.get("star")))
        return web.json_response({"item": row})
    except KeyError:
        return web.json_response({"error": "not_found"}, status=404)


@routes.delete("/luori/k2/gallery/{item_id}")
async def gallery_delete(request):
    item_id = request.match_info.get("item_id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", item_id or ""):
        return web.json_response({"error": "bad_id"}, status=400)
    purge = request.query.get("mode", "keep") == "purge"
    try:
        return web.json_response(remove_item(item_id, purge))
    except KeyError:
        return web.json_response({"error": "not_found"}, status=404)


@routes.get("/luori/k2/gallery/thumb/{item_id}")
async def gallery_thumb(request):
    item_id = request.match_info.get("item_id", "")
    for row in _read().get("items", []):
        if row.get("id") == item_id and row.get("thumb"):
            target = (THUMBS / row["thumb"]).resolve()
            if target.is_relative_to(THUMBS) and target.is_file():
                return web.FileResponse(target, headers={"Cache-Control": "private, max-age=86400"})
    raise web.HTTPNotFound()


@routes.get("/luori/k2/gallery/image/{item_id}")
async def gallery_image(request):
    item_id = request.match_info.get("item_id", "")
    for row in _read().get("items", []):
        if row.get("id") == item_id:
            target = _locate(row)
            if target:
                return web.FileResponse(target, headers={"Cache-Control": "private, max-age=60"})
    raise web.HTTPNotFound()


@routes.get("/luori/k2/gallery/export")
async def gallery_export(request):
    only_star = request.query.get("star", "") == "1"
    body = export_text(only_star)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    return web.Response(
        text=body,
        content_type="text/plain",
        charset="utf-8",
        headers={"Content-Disposition": 'attachment; filename="luori_prompts_%s.txt"' % stamp},
    )


@routes.post("/luori/k2/gallery/open_output")
async def gallery_open_output(request):
    try:
        target = _open_output_dir()
        return web.json_response({"ok": True, "path": str(target)})
    except Exception as exc:
        return web.json_response({"ok": False, "error": str(exc)[:120]}, status=500)


def _auto_collect_bg(prompt_id):
    pid = str(prompt_id or "")
    if not pid or not get_settings().get("auto_collect"):
        return
    for _ in range(20):
        if not get_settings().get("auto_collect"):
            return
        try:
            graph, entry = _prompt_graph(pid)
        except Exception:
            return
        if graph is not None and entry is not None:
            status = str(((entry.get("status") or {}).get("status_str")) or "")
            if status == "error":
                return
            has_out = False
            for _nid, spec in (entry.get("outputs") or {}).items():
                if not isinstance(spec, dict):
                    continue
                for im in (spec.get("images") or []):
                    if isinstance(im, dict) and im.get("filename") and str(im.get("type") or "output").lower() == "output" and str(im.get("filename") or "").lower().endswith(_IMG_SUFFIXES):
                        if _output_path(im.get("filename"), im.get("subfolder"), im.get("type")):
                            has_out = True
                            break
                if has_out:
                    break
            if has_out:
                st = get_settings()
                try:
                    add_item("", "", "自动入库" if st["mode"] == "auto" else "暂存池", "", pid,
                             require_image=True, auto_images=True,
                             staged=(st["mode"] == "staged"), allow_empty=True)
                except Exception:
                    pass
                return
        time.sleep(0.15)


def _install_auto_collect():
    try:
        q = PromptServer.instance.prompt_queue
    except Exception:
        return False
    if q is None or getattr(q, "_luori_auto_wrapped", False):
        return False
    orig = q.task_done

    def wrapped(item_id, history_result, status=None, process_item=None):
        pid = ""
        try:
            cur = (getattr(q, "currently_running", {}) or {}).get(item_id)
            if isinstance(cur, (list, tuple)) and len(cur) > 1:
                pid = str(cur[1] or "")
        except Exception:
            pid = ""
        res = orig(item_id, history_result, status=status, process_item=process_item)
        if pid:
            try:
                threading.Thread(target=_auto_collect_bg, args=(pid,), daemon=True).start()
            except Exception:
                pass
        return res

    q.task_done = wrapped
    q._luori_auto_wrapped = True
    return True


try:
    _install_auto_collect()
except Exception:
    pass
