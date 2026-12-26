import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from PIL import Image
from aiohttp import web
from server import PromptServer

from . import k2_gallery as kg

PAGE_DIR = Path(__file__).resolve().parent / "web" / "gallery_page"
_SAFE_NAME = re.compile(r"^[A-Za-z0-9_.-]{1,100}$")
_MIME = {
    "index.html": "text/html; charset=utf-8",
    "gallery.css": "text/css; charset=utf-8",
    "gallery.js": "application/javascript; charset=utf-8",
    "favicon.svg": "image/svg+xml",
    "favicon-32x32.png": "image/png",
}
_BYTES_CACHE = [0.0, 0]
_MODEL_BADGE_RULES = [
    (re.compile(r"krea[\s_.\-]*2|(?:^|[/\\\s_.\-])(?:k2|kr2)(?:[/\\\s_.\-]|$)"), "K2"),
    (re.compile(r"moss"), "MI"),
    (re.compile(r"anima"), "ANI"),
    (re.compile(r"z[\s_.\-]*image[\s_.\-]*turbo|(?:^|[/\\\s_.\-])zit(?:[/\\\s_.\-]|$)"), "ZIT"),
    (re.compile(r"z[\s_.\-]*image|(?:^|[/\\\s_.\-])zib(?:[/\\\s_.\-]|$)"), "ZIB"),
    (re.compile(r"qwen[\s_.\-]*(?:2|image[\s_.\-]*2)"), "QWN2"),
    (re.compile(r"qwen"), "QWEN"),
    (re.compile(r"klein.*9b.*base"), "FK9B"),
    (re.compile(r"klein.*9b"), "FK9"),
    (re.compile(r"klein.*4b.*base"), "FK4B"),
    (re.compile(r"klein.*4b"), "FK4"),
    (re.compile(r"flux[\s_.\-]*2|flux2"), "F2D"),
    (re.compile(r"kontext"), "F1KX"),
    (re.compile(r"krea"), "F1KR"),
    (re.compile(r"flux.*schnell|flux[\s_.\-]*1[\s_.\-]*s(?:[^0-9]|$)"), "F1S"),
    (re.compile(r"flux"), "F1D"),
    (re.compile(r"hidream.*o1|hio1"), "HIO1"),
    (re.compile(r"illustrious"), "IL"),
    (re.compile(r"noobai|noob[\s_.\-]*ai"), "NAI"),
    (re.compile(r"pony.*v7|ponyv7"), "PNY7"),
    (re.compile(r"pony"), "PONY"),
    (re.compile(r"sdxl|sd[\s_.\-]*xl|(?:^|[/\\\s_.\-])xl(?:[/\\\s_.\-]|$)"), "XL"),
    (re.compile(r"sd[\s_.\-]*3[\s_.\-]*5"), "SD3"),
    (re.compile(r"sd[\s_.\-]*3"), "SD3"),
    (re.compile(r"sd[\s_.\-]*2[\s_.\-]*[01]|sd[\s_.\-]*2"), "SD2"),
    (re.compile(r"sd[\s_.\-]*1[\s_.\-]*[45]|sd[\s_.\-]*1"), "SD1"),
    (re.compile(r"wan[\s_.\-]*image.*2[\s_.\-]*7|wi27"), "WI27"),
    (re.compile(r"wan[\s_.\-]*video|wan[\s_.\-]*2|(?:^|[/\\\s_.\-])wan(?:[/\\\s_.\-]|$)"), "WAN"),
    (re.compile(r"hunyuan.*video|hunyuanvideo"), "HYV"),
    (re.compile(r"hunyuan"), "HY"),
    (re.compile(r"ltxv?[\s_.\-]*2[\s_.\-]*3"), "LTX"),
    (re.compile(r"ltxv?[\s_.\-]*2"), "LTV2"),
    (re.compile(r"ltxv|ltx"), "LTXV"),
    (re.compile(r"hidream"), "HID"),
    (re.compile(r"aura[\s_.\-]*flow"), "AF"),
    (re.compile(r"chroma"), "CHR"),
    (re.compile(r"pixart.*(?:\be\b|[-_.]e)"), "PXE"),
    (re.compile(r"pixart"), "PXA"),
    (re.compile(r"lumina"), "L"),
    (re.compile(r"kolors"), "KLR"),
    (re.compile(r"cogvideo"), "CVX"),
    (re.compile(r"mochi"), "MCHI"),
    (re.compile(r"(?:^|[/\\\s_.\-])svd(?:[/\\\s_.\-]|$)"), "SVD"),
    (re.compile(r"ernie.*turbo"), "ETRB"),
    (re.compile(r"ernie"), "ERNI"),
    (re.compile(r"nucleus"), "NUCL"),
    (re.compile(r"ace[\s_.\-]*audio"), "ACE"),
    (re.compile(r"boogu"), "BOOG"),
    (re.compile(r"(?:^|[/\\\s_.\-])grok(?:[/\\\s_.\-]|$)"), "GROK"),
    (re.compile(r"happy[\s_.\-]*horse"), "HAPP"),
    (re.compile(r"ideogram"), "ID40"),
    (re.compile(r"(?:^|[/\\\s_.\-])lens(?:[/\\\s_.\-]|$)"), "LENS"),
    (re.compile(r"(?:^|[/\\\s_.\-])mai(?:[/\\\s_.\-]|$)"), "MAI"),
    (re.compile(r"upscal"), "UPSC"),
    (re.compile(r"seedream"), "SDR"),
    (re.compile(r"nano[\s_.\-]*banana"), "NB"),
    (re.compile(r"gpt[\s_.\-]*image"), "GPTI"),
]


def _match_badge(hay):
    low = str(hay or "").lower()
    if not low:
        return ""
    for pat, tag in _MODEL_BADGE_RULES:
        if pat.search(low):
            return tag
    return ""


def _model_clean(row, params):
    raw = str(params.get("model") or "").replace("\\", "/").rstrip("/")
    name = raw.rsplit("/", 1)[-1] if raw else ""
    for ext in (".safetensors", ".ckpt", ".gguf", ".pt", ".pth", ".bin"):
        if name.lower().endswith(ext):
            name = name[:-len(ext)]
            break
    return name or str(row.get("badge") or "") or str(row.get("source") or "")


def _model_badge(row, cover, params):
    manual = str(row.get("badge") or "").strip()
    if manual:
        return manual[:16]
    imgs = kg._row_images(row)
    model_hay = "\n".join([
        str(params.get("model") or ""),
        str(cover.get("filename") or row.get("image", {}).get("filename") or ""),
        " ".join(str(im.get("filename") or "") for im in imgs if isinstance(im, dict)),
        " ".join(str(s.get("model") or "") for s in (row.get("stages") or []) if isinstance(s, dict)),
    ])
    tag = _match_badge(model_hay)
    if tag:
        return tag
    lora_names = " ".join(str(x.get("name") or "") for x in (params.get("lora_details") or []) if isinstance(x, dict))
    return _match_badge("\n".join([str(params.get("loras") or ""), lora_names]))


def _find_row(item_id):
    return kg.find_row_fast(item_id)


def _total_bytes():
    return kg.dir_bytes_cached()


def _summary(row, dup_map, trashed=False):
    imgs = kg._row_images(row)
    cover = imgs[0] if imgs else {}
    params = row.get("params") or {}
    tabs = [str(x.get("tab") or "") for x in imgs]
    stages = [str(s.get("label") or "") for s in (row.get("stages") or [])]
    text = str(row.get("prompt") or "")
    return {
        "id": row.get("id"),
        "prompt": text,
        "snippet": text[:220],
        "star": bool(row.get("star")),
        "staged": bool(row.get("staged")),
        "nsfw": bool(row.get("nsfw")),
        "nsfw_score": row.get("nsfw_score"),
        "trashed": bool(trashed),
        "created": row.get("created") or "",
        "source": row.get("source") or "",
        "model": params.get("model") or "",
        "model_clean": _model_clean(row, params),
        "model_tag": _model_badge(row, cover, params),
        "n_images": len(imgs),
        "tabs": tabs,
        "stage_labels": list(dict.fromkeys([s for s in stages if s])),
        "w": cover.get("w") or 0,
        "h": cover.get("h") or 0,
        "thumb_url": "/luori/api/img?id=%s&idx=0&kind=thumb" % row.get("id") if (cover.get("thumb") or row.get("thumb")) else "",
        "dup": dup_map.get(text.strip(), 1),
    }


def _matches(row, q, star_only, dup_map, model):
    if star_only and not row.get("star"):
        return False
    if model and (row.get("params") or {}).get("model") != model:
        return False
    if not q:
        return True
    params = row.get("params") or {}
    hay = "\n".join([
        str(row.get("prompt") or ""),
        str(row.get("negative") or ""),
        str(params.get("model") or ""),
        str(params.get("loras") or ""),
        str(row.get("source") or ""),
        " ".join(str(im.get("filename") or "") for im in kg._row_images(row)),
    ]).lower()
    tokens = [t for t in q.lower().split() if t]
    pos = [t for t in tokens if not (t.startswith("-") and len(t) > 1)]
    neg = [t[1:] for t in tokens if t.startswith("-") and len(t) > 1]
    return all(t in hay for t in pos) and not any(t in hay for t in neg)


async def page_index(request):
    target = PAGE_DIR / "index.html"
    if not target.is_file():
        return web.Response(text="gallery_page/index.html missing", status=404)
    return web.Response(text=target.read_text(encoding="utf-8"), content_type="text/html", charset="utf-8",
                        headers={"Cache-Control": "no-cache"})


async def page_asset(request):
    name = request.match_info.get("name", "")
    if not _SAFE_NAME.fullmatch(name) or name not in _MIME:
        raise web.HTTPNotFound()
    target = (PAGE_DIR / name).resolve()
    if not target.is_relative_to(PAGE_DIR.resolve()) or not target.is_file():
        raise web.HTTPNotFound()
    ctype = _MIME[name].split(";")[0]
    kwargs = {"charset": "utf-8"} if ctype.startswith("text/") or "javascript" in ctype or ctype.endswith("svg+xml") else {}
    return web.Response(body=target.read_bytes(), content_type=ctype,
                        headers={"Cache-Control": "no-cache"}, **kwargs)


async def api_settings_get(request):
    return web.json_response({"settings": kg.get_settings(), "limits": kg.LIMIT}, headers={"Cache-Control": "no-store"})


async def api_settings_post(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    st = await asyncio.to_thread(kg.update_settings, body if isinstance(body, dict) else {})
    return web.json_response({"settings": st})


async def api_list(request):
    q = request.rel_url.query
    view = q.get("view") or "main"
    search = (q.get("q") or "").strip()
    star_only = q.get("star") == "1"
    dup_only = q.get("dup") == "1"
    nsfw_filter = q.get("nsfw_filter") or ""
    model = q.get("model") or ""
    sort = q.get("sort") or "new"
    sim_id = (q.get("sim_id") or "").strip()
    try:
        sim_th = min(32, max(0, int(q.get("sim_th") or 14)))
    except ValueError:
        sim_th = 14
    try:
        page = max(1, int(q.get("page") or 1))
    except ValueError:
        page = 1
    try:
        size = min(200, max(12, int(q.get("size") or 60)))
    except ValueError:
        size = 60
    _maybe_auto_clean_trash()
    def _work():
        main_items = list(kg._read_cached().get("items", []))
        staged_all = [r for r in main_items if r.get("staged")]
        main_formal = [r for r in main_items if not r.get("staged")]
        trash_items = list(kg.trash_items_cached())
        if view == "staged":
            pool = staged_all
        elif view == "trash":
            pool = trash_items
        else:
            pool = main_formal
        dup_map = {}
        for r in pool:
            key = str(r.get("prompt") or "").strip()
            dup_map[key] = dup_map.get(key, 0) + 1
        models = {}
        for r in pool:
            m = (r.get("params") or {}).get("model")
            if m:
                models[m] = models.get(m, 0) + 1
        sim_dist = {}
        if sim_id:
            target_row = next((r for r in main_items if r.get("id") == sim_id), None)
            if target_row is None:
                target_row = next((r for r in trash_items if r.get("id") == sim_id), None)
            rows_for_hash = ([target_row] if target_row else []) + [r for r in pool if r.get("id") != sim_id]
            hmap = _ensure_phashes(rows_for_hash)
            thash = hmap.get(sim_id)
            for r in pool:
                rid = r.get("id")
                if rid == sim_id or rid not in hmap or not thash:
                    continue
                d = _hamming_hex(thash, hmap[rid])
                if d <= sim_th:
                    sim_dist[rid] = d
            filtered = sorted([r for r in pool if r.get("id") in sim_dist], key=lambda r: (sim_dist[r["id"]], str(r.get("created") or "")), reverse=False)
        else:
            filtered = [r for r in pool if _matches(r, search, star_only, dup_map, model)]
            if dup_only:
                filtered = [r for r in filtered if dup_map.get(str(r.get("prompt") or "").strip(), 1) > 1]
            if nsfw_filter == "hide":
                filtered = [r for r in filtered if not r.get("nsfw")]
            elif nsfw_filter == "only":
                filtered = [r for r in filtered if r.get("nsfw")]
            if sort == "old":
                filtered.sort(key=lambda r: str(r.get("created") or ""))
            elif sort == "star":
                filtered.sort(key=lambda r: (not r.get("star"), str(r.get("created") or "")), reverse=False)
                filtered.sort(key=lambda r: not r.get("star"))
            else:
                filtered.sort(key=lambda r: str(r.get("created") or ""), reverse=True)
        total_filtered = len(filtered)
        pages = max(1, (total_filtered + size - 1) // size)
        cur_page = min(page, pages)
        chunk = filtered[(cur_page - 1) * size:cur_page * size]
        items = []
        for r in chunk:
            s = _summary(r, dup_map, trashed=(view == "trash"))
            if r.get("id") in sim_dist:
                s["sim_dist"] = sim_dist[r["id"]]
            items.append(s)
        return web.json_response({
            "items": items,
            "total_filtered": total_filtered,
            "page": cur_page,
            "pages": pages,
            "size": size,
            "counts": {"main": len(main_formal), "staged": len(staged_all), "trash": len(trash_items)},
            "bytes": _total_bytes(),
            "settings": kg.get_settings(),
            "models": sorted(models.items(), key=lambda kv: -kv[1])[:40],
        }, headers={"Cache-Control": "no-store"})
    return await asyncio.to_thread(_work)


def _has_workflow_file(row, imgs_meta):
    ent = (kg._row_images(row) or [{}])[0]
    loc = kg._locate_image(row, ent)
    if not loc or not loc.is_file():
        return False
    try:
        if loc.parent in (kg.UPLOADS, kg.UPLOADS.resolve()):
            side = loc.parent / (loc.name + ".meta.json")
            if side.is_file():
                s = json.loads(side.read_text(encoding="utf-8"))
                wf = _read_json_field((s or {}).get("workflow")) if isinstance(s, dict) else None
                if isinstance(wf, dict) and wf:
                    return True
        with Image.open(loc) as im:
            info = dict(im.info or {})
        for k, v in info.items():
            if str(k).lower() == "workflow":
                wf = _read_json_field(v)
                if isinstance(wf, dict) and wf:
                    return True
    except Exception:
        pass
    return False


def _detail_payload(row, trashed):
    imgs = []
    for idx, ent in enumerate(kg._row_images(row)):
        loc = kg._locate_image(row, ent)
        stage = dict(ent.get("stage") or {})
        imgs.append({
            "idx": idx,
            "tab": ent.get("tab") or ("图%d" % (idx + 1)),
            "label": ent.get("label") or "",
            "stage": stage,
            "w": ent.get("w") or 0,
            "h": ent.get("h") or 0,
            "bytes": ent.get("bytes") or (loc.stat().st_size if loc and loc.is_file() else 0),
            "filename": ent.get("filename") or (loc.name if loc else ""),
            "subfolder": ent.get("subfolder") or "",
            "available": bool(loc and loc.is_file()),
            "has_stored": bool(ent.get("stored") or (row.get("stored") if idx == 0 else False)),
            "url": "/luori/api/img?id=%s&idx=%d&kind=full" % (row["id"], idx),
            "thumb": "/luori/api/img?id=%s&idx=%d&kind=thumb" % (row["id"], idx),
        })
    row_params = dict(row.get("params") or {})
    imgs_meta = list(row.get("images") or [])
    return {
        "id": row["id"],
        "trashed": trashed,
        "staged": bool(row.get("staged")),
        "star": bool(row.get("star")),
        "nsfw": bool(row.get("nsfw")),
        "nsfw_score": row.get("nsfw_score"),
        "prompt": row.get("prompt") or "",
        "negative": row.get("negative") or "",
        "seed": row.get("seed") or "",
        "source": row.get("source") or "",
        "rarity": row.get("rarity") or "",
        "created": row.get("created") or "",
        "prompt_id": row.get("prompt_id") or "",
        "model_tag": _model_badge(row, imgs[0] if imgs else {}, row_params),
        "badge": row.get("badge") or "",
        "model_clean": _model_clean(row, row_params),
        "params": row_params,
        "stages": row.get("stages") or [],
        "images": imgs,
        "has_workflow": _has_workflow_file(row, imgs_meta),
    }


async def api_detail(request):
    item_id = request.rel_url.query.get("id") or ""
    row, trashed = _find_row(item_id)
    if row is None:
        return web.json_response({"error": "not_found"}, status=404)
    return web.json_response(await asyncio.to_thread(_detail_payload, row, trashed), headers={"Cache-Control": "no-store"})


async def api_img(request):
    q = request.rel_url.query
    item_id = q.get("id") or ""
    kind = q.get("kind") or "full"
    try:
        idx = max(0, int(q.get("idx") or 0))
    except ValueError:
        idx = 0
    row, _trashed = _find_row(item_id)
    if row is None:
        raise web.HTTPNotFound()
    imgs = kg._row_images(row)
    if idx >= len(imgs):
        idx = 0
    ent = imgs[idx] if imgs else {}
    if kind == "thumb":
        tname = ent.get("thumb") or (row.get("thumb") if idx == 0 else "") or ""
        if tname:
            target = (kg.THUMBS / tname).resolve()
            if target.is_relative_to(kg.THUMBS.resolve()) and target.is_file():
                return web.FileResponse(target, headers={"Cache-Control": "private, max-age=3600"})
    target = kg._locate_image(row, ent)
    if target and target.is_file():
        return web.FileResponse(target, headers={"Cache-Control": "private, max-age=60"})
    tname = ent.get("thumb") or (row.get("thumb") if idx == 0 else "") or ""
    if tname:
        target = (kg.THUMBS / tname).resolve()
        if target.is_relative_to(kg.THUMBS.resolve()) and target.is_file():
            return web.FileResponse(target, headers={"Cache-Control": "no-store"})
    raise web.HTTPNotFound()


async def api_star(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    try:
        row = await asyncio.to_thread(kg.toggle_star, str(body.get("id") or ""), bool(body.get("star")))
        return web.json_response({"item": row})
    except KeyError:
        return web.json_response({"error": "not_found"}, status=404)


async def api_stage_in(request):
    body = await request.json()
    def _work():
        ids = {str(x) for x in (body.get("ids") or []) if x}
        move_all = bool(body.get("all"))
        moved = 0
        with kg._save_lock:
            data = kg._read()
            for row in data.get("items", []):
                if row.get("staged") and (move_all or row.get("id") in ids):
                    row["staged"] = False
                    row["source"] = "手动入库" if row.get("source") == "暂存池" else row.get("source")
                    moved += 1
            if moved:
                kg._write(data)
        return web.json_response({"moved": moved})
    return await asyncio.to_thread(_work)


def _output_root():
    return Path(kg.folder_paths.get_output_directory()).resolve()


def _row_output_paths(rows):
    out_root = _output_root()
    found = set()
    for row in rows or []:
        for ent in kg._row_images(row):
            if str(ent.get("type") or "output").lower() != "output":
                continue
            p = kg._output_path(ent.get("filename"), ent.get("subfolder"), "output")
            if p and p.resolve().is_relative_to(out_root):
                found.add(p.resolve())
    return found


def _delete_output_originals(rows, keep_rows):
    shared = _row_output_paths(keep_rows)
    targets = _row_output_paths(rows) - shared
    deleted = 0
    out_root = _output_root()
    for p in targets:
        if p.is_relative_to(out_root) and p.is_file():
            try:
                p.unlink()
                deleted += 1
            except OSError:
                pass
    return deleted


def _quarantine_outputs(rows, other_rows):
    shared = _row_output_paths(other_rows)
    moved = 0
    skipped = 0
    out_root = _output_root()
    base = kg.TRASH_BIN.resolve()
    base.mkdir(parents=True, exist_ok=True)
    for row in rows:
        claimed = []
        for idx, ent in enumerate(kg._row_images(row)):
            if str(ent.get("type") or "output").lower() != "output":
                continue
            p = kg._output_path(ent.get("filename"), ent.get("subfolder"), "output")
            if not p or not p.resolve().is_relative_to(out_root):
                continue
            p = p.resolve()
            if p in shared:
                skipped += 1
                continue
            safe_name = Path(str(ent.get("filename") or p.name)).name
            dst_dir = (base / str(row.get("id") or "")).resolve()
            if not dst_dir.is_relative_to(base):
                continue
            dst = dst_dir / ("%d_%s" % (idx, safe_name))
            n = 1
            while dst.exists():
                dst = dst_dir / ("%d_%d_%s" % (idx, n, safe_name))
                n += 1
            try:
                dst_dir.mkdir(parents=True, exist_ok=True)
                shutil.move(str(p), str(dst))
                claimed.append({"orig": str(p), "rel": dst.relative_to(base).as_posix(), "idx": idx})
                shared.add(p)
                moved += 1
            except OSError:
                skipped += 1
        if claimed:
            row["_out_moved"] = list(row.get("_out_moved") or []) + claimed
    return moved, skipped


def _apply_restored_name(row, orig, target, out_root, idx_hint, used_pos):
    new_name = target.name
    try:
        rp = target.parent.resolve().relative_to(out_root.resolve()).as_posix()
        new_sub = "" if rp == "." else rp
    except ValueError:
        new_sub = None
    touched = []

    def _set(d):
        old = (d.get("filename"), d.get("subfolder"))
        d["filename"] = new_name
        if new_sub is not None:
            d["subfolder"] = new_sub
        touched.append((d, old[0], old[1]))

    row_imgs = row.get("images") if isinstance(row.get("images"), list) else []
    target_ent = None
    target_pos = -1
    if isinstance(idx_hint, int) and not isinstance(idx_hint, bool) and 0 <= idx_hint < len(row_imgs) and idx_hint not in used_pos:
        cand = row_imgs[idx_hint]
        if isinstance(cand, dict) and Path(str(cand.get("filename") or "")).name == orig.name:
            target_ent, target_pos = cand, idx_hint
    if target_ent is None and row_imgs:
        try:
            orig_sub = orig.parent.resolve().relative_to(out_root.resolve()).as_posix()
            orig_sub = "" if orig_sub == "." else orig_sub.strip("/")
        except ValueError:
            orig_sub = None
        for strict_sub in (True, False):
            if target_ent is not None:
                break
            for pi, cand in enumerate(row_imgs):
                if pi in used_pos or not isinstance(cand, dict):
                    continue
                if str(cand.get("type") or "output").lower() != "output":
                    continue
                if Path(str(cand.get("filename") or "")).name != orig.name:
                    continue
                cand_sub = str(cand.get("subfolder") or "").replace(chr(92), "/").strip("/")
                if strict_sub and orig_sub is not None and cand_sub != orig_sub:
                    continue
                target_ent, target_pos = cand, pi
                break
    if target_ent is not None:
        used_pos.add(target_pos)
        _set(target_ent)
        if target_pos == 0 and isinstance(row.get("image"), dict):
            _set(row["image"])
    elif not row_imgs and isinstance(row.get("image"), dict):
        im = row["image"]
        if Path(str(im.get("filename") or "")).name == orig.name:
            _set(im)
    return touched


def _restore_outputs(rows, update_refs=True):
    base = kg.TRASH_BIN.resolve()
    out_root = _output_root()
    restored = 0
    renamed = 0
    undo_pack = []
    for row in rows:
        records = list(row.pop("_out_moved", []) or [])
        remaining = []
        pairs = []
        refs = []
        used_pos = set()
        for rec in records:
            src = (base / str(rec.get("rel") or "")).resolve()
            orig = Path(str(rec.get("orig") or "")).resolve()
            if not src.is_relative_to(base) or not orig.is_relative_to(out_root):
                continue
            if not src.is_file():
                continue
            target = orig
            if target.exists():
                k = 1
                while target.exists():
                    target = orig.with_name("%s_restored%d%s" % (orig.stem, k, orig.suffix))
                    k += 1
                renamed += 1
            try:
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(src), str(target))
            except OSError:
                remaining.append(rec)
                continue
            restored += 1
            pairs.append((src, target))
            if update_refs:
                refs.extend(_apply_restored_name(row, orig, target, out_root, rec.get("idx"), used_pos))
        if remaining:
            row["_out_moved"] = remaining
        _clean_quarantine_dir(row.get("id"), remove_leftovers=False)
        undo_pack.append({"row": row, "records": records, "pairs": pairs, "refs": refs})
    return restored, renamed, undo_pack


def _rollback_restored_outputs(undo_pack):
    for u in reversed(undo_pack or []):
        for d, old_fn, old_sub in reversed(u.get("refs") or []):
            if old_fn is None:
                d.pop("filename", None)
            else:
                d["filename"] = old_fn
            if old_sub is None:
                d.pop("subfolder", None)
            else:
                d["subfolder"] = old_sub
        for src, target in reversed(u.get("pairs") or []):
            try:
                if target.exists() and not src.exists():
                    src.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(target), str(src))
            except OSError:
                pass
        if u.get("records"):
            u["row"]["_out_moved"] = list(u["records"])
        else:
            u["row"].pop("_out_moved", None)


def _clean_quarantine_dir(row_id, remove_leftovers=True):
    if not row_id:
        return
    base = kg.TRASH_BIN.resolve()
    d = (base / str(row_id)).resolve()
    if not d.is_relative_to(base) or not d.is_dir():
        return
    if remove_leftovers:
        for child in d.iterdir():
            if child.is_file():
                try:
                    child.unlink()
                except OSError:
                    pass
    try:
        d.rmdir()
    except OSError:
        pass


async def api_badge(request):
    body = await request.json()
    item_id = str(body.get("id") or "")
    tag = re.sub(r"\s+", "", str(body.get("badge") or ""))[:16]

    def _work():
        with kg._save_lock:
            for is_trash in (False, True):
                with kg._CACHE_LOCK:
                    data, hit_row = kg._cow_row_locked(item_id, is_trash)
                if hit_row is not None:
                    hit_row["badge"] = tag
                    if is_trash:
                        kg._write_trash(data)
                    else:
                        kg._write(data)
                    params = hit_row.get("params") or {}
                    cover = (kg._row_images(hit_row) or [{}])[0]
                    return web.json_response({"ok": True, "model_tag": _model_badge(hit_row, cover, params), "badge": tag, "model_clean": _model_clean(hit_row, params)})
        return web.json_response({"error": "not_found"}, status=404)

    return await asyncio.to_thread(_work)


def _clean_num(v, integer=False):
    if v is None or v == "":
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v)[:200]
    if integer:
        return int(round(f))
    return round(f, 6)


async def api_update(request):
    body = await request.json()
    item_id = str(body.get("id") or "")
    def _work():
        with kg._save_lock:
            for fname in ("main", "trash"):
                data = kg._read() if fname == "main" else kg._read_trash()
                hit_row = None
                for row in data.get("items", []):
                    if row.get("id") == item_id:
                        hit_row = row
                        break
                if hit_row is None:
                    continue
                if "prompt" in body:
                    hit_row["prompt"] = str(body.get("prompt") or "")
                if "negative" in body:
                    hit_row["negative"] = str(body.get("negative") or "")
                if "source" in body:
                    hit_row["source"] = str(body.get("source") or "").strip()[:80] or "手动"
                if "nsfw" in body:
                    hit_row["nsfw"] = bool(body.get("nsfw"))
                if "badge" in body:
                    hit_row["badge"] = re.sub(r"\s+", "", str(body.get("badge") or ""))[:16]
                params = dict(hit_row.get("params") or {})
                in_params = body.get("params") if isinstance(body.get("params"), dict) else {}
                sync_stages = bool(body.get("sync_stages", True))
                if "model" in in_params:
                    params["model"] = str(in_params.get("model") or "").strip()
                if "size" in in_params:
                    params["size"] = str(in_params.get("size") or "").strip()
                for k in ("seed", "steps", "cfg", "sampler", "scheduler", "denoise"):
                    if k not in in_params:
                        continue
                    raw = in_params.get(k)
                    if raw is None or str(raw).strip() == "":
                        params.pop(k, None)
                        if k == "seed":
                            hit_row["seed"] = ""
                        continue
                    if k == "seed":
                        val = _clean_num(raw, integer=True)
                        hit_row["seed"] = str(val)
                    elif k == "steps":
                        val = _clean_num(raw, integer=True)
                    elif k in ("cfg", "denoise"):
                        val = _clean_num(raw, integer=False)
                    else:
                        val = str(raw).strip()[:120]
                    if val is not None and val != "":
                        params[k] = val
                if "lora_details" in body:
                    raw_loras = body.get("lora_details")
                    clean_loras = []
                    if isinstance(raw_loras, list):
                        for it in raw_loras[:64]:
                            if not isinstance(it, dict):
                                continue
                            nm = str(it.get("name") or "").strip()[:300]
                            if not nm:
                                continue
                            clean_loras.append({
                                "name": nm,
                                "model_strength": _clean_num(it.get("model_strength"), integer=False),
                                "clip_strength": _clean_num(it.get("clip_strength"), integer=False),
                            })
                    params["lora_details"] = clean_loras
                    params["loras"] = ", ".join(x["name"] for x in clean_loras)
                hit_row["params"] = params
                if sync_stages:
                    stage_keys = ("seed", "steps", "cfg", "sampler", "scheduler", "denoise")
                    patch = {k: params[k] for k in stage_keys if k in params}
                    for st in (hit_row.get("stages") or []):
                        if isinstance(st, dict):
                            for k in stage_keys:
                                if k in patch:
                                    st[k] = patch[k]
                                elif k in in_params and (in_params.get(k) is None or str(in_params.get(k)).strip() == ""):
                                    st.pop(k, None)
                    imgs_list = hit_row.get("images")
                    if not (isinstance(imgs_list, list) and imgs_list):
                        imgs_list = [dict(im) for im in kg._row_images(hit_row)]
                        hit_row["images"] = imgs_list
                    for ent in imgs_list:
                        if isinstance(ent, dict):
                            st = ent.get("stage")
                            if isinstance(st, dict):
                                for k in stage_keys:
                                    if k in patch:
                                        st[k] = patch[k]
                                    elif k in in_params and (in_params.get(k) is None or str(in_params.get(k)).strip() == ""):
                                        st.pop(k, None)
                if fname == "main":
                    kg._write(data)
                else:
                    kg._write_trash(data)
                out = _detail_payload(hit_row, fname == "trash")
                out["ok"] = True
                return web.json_response(out, headers={"Cache-Control": "no-store"})
        return web.json_response({"error": "not_found"}, status=404)
    return await asyncio.to_thread(_work)


async def api_trash_add(request):
    body = await request.json()
    def _work():
        ids = {str(x) for x in (body.get("ids") or []) if x}
        all_staged = bool(body.get("all_staged"))
        moved = 0
        purged = 0
        out_moved = 0
        out_deleted = 0
        moved_ids = []
        with kg._save_lock:
            st = kg.get_settings()
            data = kg._read()
            tdata = kg._read_trash()
            titems_old = list(tdata.get("items", []))
            keep = []
            moving = []
            for row in data.get("items", []):
                hit = (row.get("id") in ids) or (all_staged and row.get("staged"))
                if hit:
                    moving.append(row)
                else:
                    keep.append(row)
            if moving:
                data["items"] = keep
                if st["use_trash"]:
                    now_ts = time.time()
                    for row in moving:
                        row["trashed_ts"] = now_ts
                    if st["delete_output"]:
                        out_moved, _skip = _quarantine_outputs(moving, keep + titems_old)
                    tdata["items"] = moving[::-1] + titems_old
                    try:
                        kg._write_trash(tdata)
                    except Exception:
                        if out_moved:
                            _restore_outputs(moving, update_refs=False)
                        raise
                    try:
                        kg._write(data, force_backup=bool(all_staged or len(ids) > 1))
                    except Exception:
                        if out_moved:
                            _restore_outputs(moving, update_refs=False)
                        tdata["items"] = titems_old
                        try:
                            kg._write_trash(tdata)
                        except Exception:
                            pass
                        raise
                    moved = len(moving)
                    moved_ids = [r.get("id") for r in moving]
                else:
                    kg._write(data, force_backup=bool(all_staged or len(ids) > 1))
                    _unlink_trash_files(moving, keep + titems_old)
                    if st["delete_output"]:
                        out_deleted = _delete_output_originals(moving, keep + titems_old)
                    purged = len(moving)
        return web.json_response({"moved": moved, "purged": purged, "trashed": bool(moved), "moved_ids": moved_ids, "output_moved": out_moved, "output_deleted": out_deleted})
    return await asyncio.to_thread(_work)


async def api_trash_restore(request):
    body = await request.json()
    def _work():
        ids = {str(x) for x in (body.get("ids") or []) if x}
        restore_all = bool(body.get("all"))
        restored = 0
        out_restored = 0
        with kg._save_lock:
            tdata = kg._read_trash()
            keep = []
            moving = []
            for row in tdata.get("items", []):
                if restore_all or row.get("id") in ids:
                    moving.append(row)
                else:
                    keep.append(row)
            if moving:
                data = kg._read()
                items = data.get("items", [])
                orig_main_items = list(items)
                orig_trash_items = list(tdata.get("items", []))
                have = {r.get("id") for r in items}
                for row in moving:
                    if row.get("id") not in have:
                        items.append(row)
                        restored += 1
                restore_targets = [r for r in moving if r.get("_out_moved")]
                _out_rest, _renamed, undo_pack = _restore_outputs(restore_targets)
                out_restored = _out_rest
                data["items"] = items
                tdata["items"] = keep
                try:
                    kg._write(data)
                    kg._write_trash(tdata)
                except Exception:
                    data["items"] = orig_main_items
                    tdata["items"] = orig_trash_items
                    try:
                        kg._write(data)
                    except Exception:
                        pass
                    try:
                        kg._write_trash(tdata)
                    except Exception:
                        pass
                    _rollback_restored_outputs(undo_pack)
                    raise
        return web.json_response({"restored": restored, "output_restored": out_restored})
    return await asyncio.to_thread(_work)


def _unlink_trash_files(rows, keep_rows=None):
    removed, _freed = kg.unlink_library_files(rows, keep_rows or [])
    return removed


_AUTO_CLEAN_TRACK = {"last_ts": 0.0}


def _maybe_auto_clean_trash():
    now = time.time()
    if now - _AUTO_CLEAN_TRACK["last_ts"] < 300:
        return
    _AUTO_CLEAN_TRACK["last_ts"] = now
    try:
        days = int(kg.get_settings().get("trash_auto_days") or 0)
        if days <= 0:
            return
        tlist = kg.trash_items_cached()
        if not tlist:
            return
        asyncio.get_running_loop().create_task(asyncio.to_thread(_purge_expired_trash_rows_sync, days))
    except Exception:
        pass


def _purge_expired_trash_rows_sync(days):
    cutoff = time.time() - max(0, int(days or 0)) * 86400.0
    with kg._save_lock:
        tdata = kg._read_trash()
        keep, purging = [], []
        for row in tdata.get("items", []):
            try:
                ts_val = float(row.get("trashed_ts") or 0.0)
            except (TypeError, ValueError):
                ts_val = 0.0
            if ts_val > 0 and ts_val <= cutoff:
                purging.append(row)
            else:
                keep.append(row)
        if not purging:
            return {"purged": 0, "files_deleted": 0}
        main_rows = list(kg._read_cached().get("items", []))
        tdata["items"] = keep
        kg._write_trash(tdata)
        removed = _unlink_trash_files(purging, main_rows + keep)
        for row in purging:
            _clean_quarantine_dir(row.get("id"))
        return {"purged": len(purging), "files_deleted": removed}


async def api_trash_auto_clean(request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    st = kg.get_settings()
    days = (body or {}).get("days", st.get("trash_auto_days") or 0)
    try:
        days = int(days or 0)
    except (TypeError, ValueError):
        days = 0
    res = await asyncio.to_thread(_purge_expired_trash_rows_sync, days)
    res["ok"] = True
    res["days"] = days
    return web.json_response(res, headers={"Cache-Control": "no-store"})


async def api_trash_empty(request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    def _work():
        ids = {str(x) for x in (body.get("ids") or []) if x}
        purge_all = bool(body.get("all"))
        with kg._save_lock:
            tdata = kg._read_trash()
            main_rows = list(kg._read_cached().get("items", []))
            keep = []
            purging = []
            for row in tdata.get("items", []):
                if purge_all or (bool(ids) and row.get("id") in ids):
                    purging.append(row)
                else:
                    keep.append(row)
            tdata["items"] = keep
            kg._write_trash(tdata)
            removed = _unlink_trash_files(purging, main_rows + keep)
            for row in purging:
                _clean_quarantine_dir(row.get("id"))
        return web.json_response({"purged": len(purging), "files_deleted": removed})
    return await asyncio.to_thread(_work)


def _tree_bytes(path):
    total = 0
    p = Path(path)
    try:
        if not p.is_dir():
            return 0
        for entry in p.rglob("*"):
            if entry.is_file():
                try:
                    total += entry.stat().st_size
                except OSError:
                    pass
    except OSError:
        pass
    return total


def _referenced_upload_names(main_rows, trash_rows):
    used = set()
    for row in list(main_rows or []) + list(trash_rows or []):
        for s in _stored_names_of(row):
            used.add(s)
            used.add(s + ".meta.json")
    return used


def _stored_names_of(row):
    names = set()
    if not isinstance(row, dict):
        return names
    if row.get("stored"):
        names.add(str(row["stored"]))
    for ent in kg._row_images(row):
        if isinstance(ent, dict) and ent.get("stored"):
            names.add(str(ent["stored"]))
    return names


def _orphan_upload_files(main_rows, trash_rows):
    used = _referenced_upload_names(main_rows, trash_rows)
    orphans = []
    total = 0
    try:
        for f in kg.UPLOADS.iterdir():
            if not f.is_file():
                continue
            if f.name not in used:
                try:
                    sz = f.stat().st_size
                except OSError:
                    sz = 0
                orphans.append((f, sz))
                total += sz
    except OSError:
        pass
    return orphans, total


async def api_storage_info(request):
    def _compute():
        main_rows = list(kg._read_cached().get("items", []))
        trash_rows = list(kg.trash_items_cached())
        orphans, orphan_bytes = _orphan_upload_files(main_rows, trash_rows)
        stored_names, thumb_names = set(), set()
        for r in trash_rows:
            stored_names |= _stored_names_of(r)
            for ent in kg._row_images(r):
                if isinstance(ent, dict) and ent.get("thumb"):
                    thumb_names.add(str(ent["thumb"]))
            if r.get("thumb"):
                thumb_names.add(str(r["thumb"]))
        trash_bytes = _tree_bytes(kg.TRASH_BIN)
        for name in stored_names:
            fp = (kg.UPLOADS / name).resolve()
            if fp.is_relative_to(kg.UPLOADS.resolve()) and fp.is_file():
                try:
                    trash_bytes += fp.stat().st_size
                except OSError:
                    pass
        for name in thumb_names:
            fp = (kg.THUMBS / name).resolve()
            if fp.is_relative_to(kg.THUMBS.resolve()) and fp.is_file():
                try:
                    trash_bytes += fp.stat().st_size
                except OSError:
                    pass
        return {
            "ok": True,
            "uploads_bytes": _tree_bytes(kg.UPLOADS),
            "thumbs_bytes": _tree_bytes(kg.THUMBS),
            "trash_bin_bytes": _tree_bytes(kg.TRASH_BIN),
            "trash_files_bytes": trash_bytes,
            "trash_count": len(trash_rows),
            "orphan_count": len(orphans),
            "orphan_bytes": orphan_bytes,
            "trash_auto_days": kg.get_settings()["trash_auto_days"],
        }
    return web.json_response(await asyncio.to_thread(_compute), headers={"Cache-Control": "no-store"})


async def api_storage_clean_orphans(request):
    def _work():
        with kg._save_lock:
            main_rows = list(kg._read_cached().get("items", []))
            trash_rows = list(kg.trash_items_cached())
            orphans, _sz = _orphan_upload_files(main_rows, trash_rows)
            deleted = 0
            freed = 0
            for f, sz in orphans:
                try:
                    f.unlink()
                    deleted += 1
                    freed += sz
                except OSError:
                    pass
        return web.json_response({"ok": True, "deleted": deleted, "bytes_freed": freed}, headers={"Cache-Control": "no-store"})
    return await asyncio.to_thread(_work)


def _read_json_field(raw):
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, (bytes, bytearray)):
        raw = raw.decode("utf-8", "replace")
    if isinstance(raw, str) and raw.strip():
        try:
            obj = json.loads(raw)
            return obj if isinstance(obj, dict) else None
        except Exception:
            return None
    return None


async def api_workflow(request):
    q = request.rel_url.query
    item_id = q.get("id") or ""
    try:
        idx = max(0, int(q.get("idx") or 0))
    except ValueError:
        idx = 0
    row, _trashed = _find_row(item_id)
    if row is None:
        return web.json_response({"error": "not_found"}, status=404)
    imgs = kg._row_images(row)
    ent = imgs[idx] if idx < len(imgs) else (imgs[0] if imgs else {})
    def _work():
        loc = kg._locate_image(row, ent)
        wf = None
        api_prompt = None
        meta_texts = {}
        if loc and loc.is_file():
            if loc.parent == kg.UPLOADS.resolve() or loc.parent == kg.UPLOADS:
                side = loc.parent / (loc.name + ".meta.json")
                if side.is_file():
                    try:
                        s = json.loads(side.read_text(encoding="utf-8"))
                        if isinstance(s, dict):
                            wf = _read_json_field(s.get("workflow"))
                            api_prompt = _read_json_field(s.get("prompt"))
                    except Exception:
                        pass
            try:
                with Image.open(loc) as im:
                    info = dict(im.info or {})
                lower_map = {str(k).lower(): v for k, v in info.items()}
                if wf is None:
                    wf = _read_json_field(lower_map.get("workflow"))
                if api_prompt is None:
                    api_prompt = _read_json_field(lower_map.get("prompt"))
                for k, v in info.items():
                    if k in ("workflow", "prompt"):
                        continue
                    if isinstance(v, (str, int, float)) and str(v).strip():
                        meta_texts[str(k)] = str(v)[:3000]
            except Exception:
                pass
        return {"workflow": wf, "api_prompt": api_prompt, "meta": meta_texts,
                "file": str(loc) if loc else ""}
    return web.json_response(await asyncio.to_thread(_work), headers={"Cache-Control": "no-store"})


async def api_open_folder(request):
    body = await request.json()
    row, _t = _find_row(str(body.get("id") or ""))
    if row is None:
        return web.json_response({"ok": False}, status=404)
    try:
        idx = max(0, int(body.get("idx") or 0))
    except ValueError:
        idx = 0
    imgs = kg._row_images(row)
    ent = imgs[idx] if idx < len(imgs) else (imgs[0] if imgs else {})
    loc = kg._locate_image(row, ent)
    target = loc or (kg.ROOT if kg.ROOT.is_dir() else None)
    if not target:
        return web.json_response({"ok": False}, status=404)
    try:
        if os.name == "nt":
            if loc and loc.is_file():
                subprocess.Popen(["explorer", "/select,", str(loc)])
            else:
                os.startfile(str(target))
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(target)])
        else:
            subprocess.Popen(["xdg-open", str(target)])
        return web.json_response({"ok": True})
    except Exception as exc:
        return web.json_response({"ok": False, "error": str(exc)[:120]})


async def api_open_output(request):
    try:
        target = kg._open_output_dir()
        return web.json_response({"ok": True, "path": str(target)})
    except Exception as exc:
        return web.json_response({"ok": False, "error": str(exc)[:120]}, status=500)


routes = PromptServer.instance.routes


def _auto_tag_for(meta, filename=""):
    params = meta.get("params") or {}
    hay = "\n".join([str(params.get("model") or ""), str(filename or "")])
    tag = _match_badge(hay)
    if tag:
        return tag
    loras = meta.get("loras") or []
    lnames = " ".join(str(x.get("name") or "") for x in loras if isinstance(x, dict))
    return _match_badge(lnames)


def _meta_public(meta, filename=""):
    return {
        "has_meta": bool(meta.get("has_meta")),
        "source_type": meta.get("source_type") or "unknown",
        "prompt": meta.get("prompt") or "",
        "negative": meta.get("negative") or "",
        "params": meta.get("params") or {},
        "loras": meta.get("loras") or [],
        "has_workflow": bool(meta.get("has_workflow")),
        "badge_auto": _auto_tag_for(meta, filename),
    }


async def api_parse_meta(request):
    try:
        multipart = await request.multipart()
        payload = None
        name = ""
        async for part in multipart:
            if part.name == "image" and part.filename is not None:
                chunks = []
                size = 0
                while True:
                    chunk = await part.read_chunk()
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > kg.MAX_UPLOAD:
                        return web.json_response({"error": "too_large"}, status=413)
                    chunks.append(chunk)
                payload = b"".join(chunks)
                name = part.filename or ""
        if payload is None:
            return web.json_response({"error": "image_required"}, status=400)
        suffix = Path(name).suffix.lower()
        if suffix not in kg._IMG_SUFFIXES:
            suffix = ".png"
        tmp = kg.UPLOADS.parent / ("_meta_probe_" + os.urandom(6).hex() + suffix)

        def _write_and_parse():
            kg._ensure()
            tmp.write_bytes(payload)
            return kg.parse_image_metadata(tmp)

        ai_res = None
        ai_err = ""
        try:
            meta = await asyncio.to_thread(_write_and_parse)
            if kg.get_settings()["auto_nsfw_detect"]:
                try:
                    ai_res = await kg.detect_nsfw_async(tmp)
                except Exception as exc:
                    ai_err = str(exc)[:200]
        finally:
            try:
                tmp.unlink()
            except OSError:
                pass
        out = _meta_public(meta, name)
        out["ok"] = True
        if ai_res is not None:
            out["nsfw_ai"] = bool(ai_res["nsfw"])
            out["nsfw_score"] = ai_res["score"]
            out["nsfw_threshold"] = ai_res["threshold"]
        if ai_err:
            out["nsfw_ai_error"] = ai_err
        return web.json_response(out, headers={"Cache-Control": "no-store"})
    except Exception as exc:
        return web.json_response({"error": str(exc)[:120]}, status=400)


async def api_nsfw_model_status(request):
    info = kg.nsfw_model_info()
    info["ok"] = True
    return web.json_response(info, headers={"Cache-Control": "no-store"})


async def api_nsfw_model_prepare(request):
    if kg.nsfw_model_info().get("downloading"):
        return web.json_response({"ok": True, "already": True}, headers={"Cache-Control": "no-store"})
    try:
        r = await kg.prepare_nsfw_model_async()
        return web.json_response({"ok": True, "installed": bool(r.get("installed"))}, headers={"Cache-Control": "no-store"})
    except Exception as exc:
        return web.json_response({"ok": False, "error": str(exc)[:240]}, status=500)


async def api_nsfw_model_load(request):
    try:
        r = await kg.load_nsfw_model_async()
        info = kg.nsfw_model_info()
        info.update(r)
        info["ok"] = True
        return web.json_response(info, headers={"Cache-Control": "no-store"})
    except Exception as exc:
        info = kg.nsfw_model_info()
        info.update({"ok": False, "error": str(exc)[:240]})
        return web.json_response(info, status=500, headers={"Cache-Control": "no-store"})


async def api_nsfw_model_unload(request):
    try:
        r = await kg.unload_nsfw_model_async()
        info = kg.nsfw_model_info()
        info.update(r)
        info["ok"] = True
        return web.json_response(info, headers={"Cache-Control": "no-store"})
    except Exception as exc:
        return web.json_response({"ok": False, "error": str(exc)[:200]}, status=500)


async def api_detect_nsfw(request):
    ctype = (request.content_type or "").lower()
    if "multipart/form-data" in ctype:
        try:
            multipart = await request.multipart()
            payload = None
            async for part in multipart:
                if part.name == "image":
                    payload = await part.read()
            if not payload:
                return web.json_response({"error": "image_required"}, status=400)
            if len(payload) > kg.MAX_UPLOAD:
                return web.json_response({"error": "too_large"}, status=413)
            res = await kg.detect_nsfw_async(payload)
            out = dict(res)
            out["ok"] = True
            return web.json_response(out, headers={"Cache-Control": "no-store"})
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)[:240]}, status=400)
    try:
        body = await request.json()
    except Exception:
        body = {}
    item_id = str((body or {}).get("id") or "")
    if item_id:
        target_row, target_trash = await asyncio.to_thread(kg.find_row_fast, item_id)
        if target_row is None:
            return web.json_response({"ok": False, "error": "not_found"}, status=404)
        probe = await asyncio.to_thread(kg._row_nsfw_probe_path, target_row)
        if not probe:
            return web.json_response({"ok": False, "error": "找不到该卡片的图片文件，无法识别"}, status=400)
        try:
            res = await kg.detect_nsfw_async(str(probe))
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)[:240]}, status=400)

        def _write_res():
            with kg._save_lock:
                with kg._CACHE_LOCK:
                    data2, r2 = kg._cow_row_locked(item_id, target_trash)
                if r2 is not None:
                    r2["nsfw"] = bool(res["nsfw"])
                    r2["nsfw_score"] = res["score"]
                    if target_trash:
                        kg._write_trash(data2)
                    else:
                        kg._write(data2)

        await asyncio.to_thread(_write_res)
        return web.json_response({"ok": True, "id": item_id, "nsfw": bool(res["nsfw"]), "score": res["score"], "threshold": res["threshold"]}, headers={"Cache-Control": "no-store"})
    return web.json_response({"ok": False, "error": "bad_request"}, status=400)


async def api_nsfw(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    item_id = str(body.get("id") or "")
    flag = bool(body.get("nsfw"))

    def _work():
        with kg._save_lock:
            for is_trash in (False, True):
                with kg._CACHE_LOCK:
                    data, row = kg._cow_row_locked(item_id, is_trash)
                if row is not None:
                    row["nsfw"] = flag
                    if is_trash:
                        kg._write_trash(data)
                    else:
                        kg._write(data)
                    return web.json_response({"ok": True, "id": item_id, "nsfw": flag})
        return web.json_response({"error": "not_found"}, status=404)

    return await asyncio.to_thread(_work)


def _rescan_probe_sync(hit_row, idx):
    imgs = kg._row_images(hit_row)
    ent = imgs[idx] if idx < len(imgs) else (imgs[0] if imgs else {})
    candidates = []
    loc = kg._locate_image(hit_row, ent)
    if loc and loc.is_file():
        candidates.append(loc)
    out_loc = kg._output_path(ent.get("filename"), ent.get("subfolder"), ent.get("type"))
    if out_loc and out_loc.is_file() and out_loc not in candidates:
        candidates.append(out_loc)
    best_meta = None
    for cand in candidates:
        try:
            m = kg.parse_image_metadata(cand)
        except Exception:
            continue
        if m.get("has_meta"):
            best_meta = m
            if m.get("prompt") and m.get("params"):
                break
    return best_meta, candidates


def _rescan_apply_sync(item_id, is_trash, best_meta, candidates):
    with kg._save_lock:
        data = kg._read_trash() if is_trash else kg._read()
        hit_row = None
        for row in data.get("items", []):
            if row.get("id") == item_id:
                hit_row = row
                break
        if hit_row is None:
            return web.json_response({"error": "not_found"}, status=404)
        if best_meta.get("prompt"):
            hit_row["prompt"] = best_meta["prompt"]
        if best_meta.get("negative"):
            hit_row["negative"] = best_meta["negative"]
        kg._apply_params_to_row(hit_row, best_meta.get("params") or {})
        params = dict(hit_row.get("params") or {})
        if best_meta.get("loras"):
            clean_loras = kg._clean_lora_list(best_meta["loras"])
            params["lora_details"] = clean_loras
            params["loras"] = ", ".join(x["name"] for x in clean_loras)
        hit_row["params"] = params
        stage_keys = ("seed", "steps", "cfg", "sampler", "scheduler", "denoise")
        patch = {k: params[k] for k in stage_keys if k in params}
        for st in (hit_row.get("stages") or []):
            if isinstance(st, dict):
                st.update(patch)
        for e in (hit_row.get("images") or []):
            if isinstance(e, dict) and isinstance(e.get("stage"), dict):
                e["stage"].update(patch)
        for cand in candidates:
            if cand.parent.resolve() == kg.UPLOADS.resolve() and (best_meta.get("_workflow") or best_meta.get("_api_prompt")):
                side_path = cand.parent / (cand.name + ".meta.json")
                existing = {}
                if side_path.is_file():
                    try:
                        loaded = json.loads(side_path.read_text(encoding="utf-8"))
                        if isinstance(loaded, dict):
                            existing = loaded
                    except Exception:
                        pass
                if best_meta.get("_workflow"):
                    existing["workflow"] = best_meta["_workflow"]
                if best_meta.get("_api_prompt"):
                    existing["prompt"] = best_meta["_api_prompt"]
                try:
                    side_path.write_text(json.dumps(existing, ensure_ascii=False), encoding="utf-8")
                except Exception:
                    pass
                break
        if is_trash:
            kg._write_trash(data)
        else:
            kg._write(data)
        return web.json_response({
            "ok": True,
            "found": True,
            "meta": _meta_public(best_meta),
            "detail": _detail_payload(hit_row, is_trash),
        }, headers={"Cache-Control": "no-store"})


async def api_rescan(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    item_id = str(body.get("id") or "")
    try:
        idx = max(0, int(body.get("idx") or 0))
    except ValueError:
        idx = 0
    row0, is_trash = await asyncio.to_thread(kg.find_row_fast, item_id)
    if row0 is None:
        return web.json_response({"error": "not_found"}, status=404)
    best_meta, candidates = await asyncio.to_thread(_rescan_probe_sync, row0, idx)
    if best_meta is None:
        return web.json_response({"ok": True, "found": False, "message": "未找到元数据，请自行添加"}, headers={"Cache-Control": "no-store"})
    return await asyncio.to_thread(_rescan_apply_sync, item_id, is_trash, best_meta, candidates)


async def api_purge(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    def _work():
        item_id = str(body.get("id") or "")
        del_output = body.get("delete_output", True) is not False
        with kg._save_lock:
            data = kg._read()
            tdata = kg._read_trash()
            removed_rows = [r for r in data.get("items", []) if r.get("id") == item_id]
            removed_rows += [r for r in tdata.get("items", []) if r.get("id") == item_id and r not in removed_rows]
            if not removed_rows:
                return web.json_response({"error": "not_found"}, status=404)
            keep_main = [r for r in data.get("items", []) if r.get("id") != item_id]
            keep_trash = [r for r in tdata.get("items", []) if r.get("id") != item_id]
            data["items"] = keep_main
            tdata["items"] = keep_trash
            keep_all = keep_main + keep_trash
            kg._write(data, force_backup=True)
            kg._write_trash(tdata)
            shared_stored = set()
            shared_thumbs = set()
            for r in keep_all:
                for ent in kg._row_images(r):
                    if ent.get("stored"):
                        shared_stored.add(str(ent["stored"]))
                    if ent.get("thumb"):
                        shared_thumbs.add(str(ent["thumb"]))
                if r.get("stored"):
                    shared_stored.add(str(r["stored"]))
                if r.get("thumb"):
                    shared_thumbs.add(str(r["thumb"]))
            files_to_del = set()
            thumbs_to_del = set()
            for row in removed_rows:
                if row.get("stored"):
                    files_to_del.add(str(row["stored"]))
                if row.get("thumb"):
                    thumbs_to_del.add(str(row["thumb"]))
                for ent in kg._row_images(row):
                    if ent.get("stored"):
                        files_to_del.add(str(ent["stored"]))
                    if ent.get("thumb"):
                        thumbs_to_del.add(str(ent["thumb"]))
            files_deleted = 0
            for name in files_to_del - shared_stored:
                target = (kg.UPLOADS / name).resolve()
                if target.is_relative_to(kg.UPLOADS.resolve()) and target.is_file():
                    try:
                        target.unlink()
                        files_deleted += 1
                        side = target.parent / (target.name + ".meta.json")
                        if side.is_file():
                            side.unlink()
                    except OSError:
                        pass
            for name in thumbs_to_del - shared_thumbs:
                target = (kg.THUMBS / name).resolve()
                if target.is_relative_to(kg.THUMBS.resolve()) and target.is_file():
                    try:
                        target.unlink()
                        files_deleted += 1
                    except OSError:
                        pass
            output_deleted = _delete_output_originals(removed_rows, keep_all) if del_output else 0
            for row in removed_rows:
                _clean_quarantine_dir(row.get("id"))
            return web.json_response({
                "ok": True,
                "purged": len(removed_rows),
                "files_deleted": files_deleted,
                "output_deleted": output_deleted,
                "delete_output": del_output,
            }, headers={"Cache-Control": "no-store"})
    return await asyncio.to_thread(_work)
async def api_open_dir(request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    key = str((body or {}).get("target") or "root")
    mapping = {
        "root": kg.ROOT,
        "uploads": kg.UPLOADS,
        "thumbs": kg.THUMBS,
        "trash_bin": kg.TRASH_BIN,
        "backups": kg._backup_dir(),
    }
    target = mapping.get(key)
    if target is None:
        return web.json_response({"ok": False, "error": "unknown_dir"}, status=400)
    try:
        target = Path(target).resolve()
        target.mkdir(parents=True, exist_ok=True)
        if os.name == "nt":
            os.startfile(str(target))
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(target)])
        else:
            subprocess.Popen(["xdg-open", str(target)])
        return web.json_response({"ok": True, "path": str(target)})
    except Exception as exc:
        return web.json_response({"ok": False, "error": str(exc)[:120]}, status=500)


_PHASH_LOCK = threading.Lock()
_PHASH_MEM = {"mtime": None, "data": {}}
_DCT_CACHE = [None]
_HASH_HEX_RE = re.compile(r"^[0-9a-f]{16}$")


def _phash_path():
    return kg.INDEX.parent / "phashes.json"


def _dct_matrix():
    if _DCT_CACHE[0] is None:
        import numpy as np
        n = 32
        k = np.arange(n, dtype=np.float64).reshape(-1, 1)
        x = np.arange(n, dtype=np.float64).reshape(1, -1)
        m = np.cos(np.pi * (2 * x + 1) * k / (2 * n)) * np.sqrt(2.0 / n)
        m[0, :] = m[0, :] / np.sqrt(2.0)
        _DCT_CACHE[0] = m
    return _DCT_CACHE[0]


def _compute_phash_hex(path):
    import numpy as np
    with Image.open(path) as im:
        arr = np.asarray(im.convert("L").resize((32, 32), Image.Resampling.LANCZOS), dtype=np.float64)
    low = (_dct_matrix() @ arr @ _dct_matrix().T)[:8, :8].flatten()
    med = float(np.median(low[1:]))
    bits = 0
    for v in low:
        bits = (bits << 1) | (1 if float(v) > med else 0)
    return "%016x" % bits


def _cover_hash_key(row):
    cover = (kg._row_images(row) or [{}])[0]
    s = str(cover.get("stored") or row.get("stored") or "")
    if s:
        return "s:" + s
    t = str(cover.get("thumb") or row.get("thumb") or "")
    if t:
        return "t:" + t
    return "id:" + str(row.get("id"))


def _hash_probe_path(row):
    cover = (kg._row_images(row) or [{}])[0]
    tname = str(cover.get("thumb") or row.get("thumb") or "")
    if tname:
        t = (kg.THUMBS / tname).resolve()
        if t.is_relative_to(kg.THUMBS.resolve()) and t.is_file():
            return t
    loc = kg._locate_image(row, cover)
    return loc if loc and loc.is_file() else None


def _load_phash_disk():
    p = _phash_path()
    try:
        mt = p.stat().st_mtime_ns if p.is_file() else 0
    except OSError:
        mt = 0
    if mt == _PHASH_MEM["mtime"] and _PHASH_MEM["data"] is not None:
        return _PHASH_MEM["data"]
    data = {}
    if mt:
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and isinstance(raw.get("hashes"), dict):
                data = {str(k): str(v) for k, v in raw["hashes"].items() if _HASH_HEX_RE.match(str(v))}
        except Exception:
            data = {}
    _PHASH_MEM["mtime"] = mt
    _PHASH_MEM["data"] = data
    return data


def _save_phash_disk(data):
    p = _phash_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name("phashes.tmp.json")
    tmp.write_text(json.dumps({"version": 1, "hashes": data}, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, p)
    try:
        _PHASH_MEM["mtime"] = p.stat().st_mtime_ns
    except OSError:
        _PHASH_MEM["mtime"] = 0
    _PHASH_MEM["data"] = data


def _ensure_phashes(rows):
    with _PHASH_LOCK:
        cache = dict(_load_phash_disk())
        out = {}
        changed = False
        for row in rows or []:
            rid = str(row.get("id") or "")
            if not rid:
                continue
            key = _cover_hash_key(row)
            h = cache.get(key)
            if not h:
                probe = _hash_probe_path(row)
                if not probe:
                    continue
                try:
                    h = _compute_phash_hex(probe)
                except Exception:
                    continue
                cache[key] = h
                changed = True
            out[rid] = h
        if changed:
            _save_phash_disk(cache)
        return out


def _hamming_hex(h1, h2):
    return (int(h1, 16) ^ int(h2, 16)).bit_count()


def _group_priority_key(row):
    cover = (kg._row_images(row) or [{}])[0]
    area = int(cover.get("w") or row.get("w") or 0) * int(cover.get("h") or row.get("h") or 0)
    loc = kg._locate_image(row, cover)
    bsize = 0
    try:
        bsize = int(cover.get("bytes") or 0) or (loc.stat().st_size if loc and loc.is_file() else 0)
    except OSError:
        bsize = 0
    return (not bool(row.get("star")), -area, -bsize, str(row.get("created") or "")), bsize


_SWAR_K = (1, 2, 4, 56, 0x5555555555555555, 0x3333333333333333, 0x0F0F0F0F0F0F0F0F, 0x0101010101010101)


def _build_similar_groups(rows, threshold, max_groups=200):
    import numpy as np
    hmap = _ensure_phashes(rows)
    candidates = [r for r in rows if r.get("id") in hmap]
    meta_bytes = {}
    for r in candidates:
        key, bsize = _group_priority_key(r)
        meta_bytes[r["id"]] = (key, bsize)
    candidates.sort(key=lambda r: meta_bytes[r["id"]][0])
    raw_groups = []
    if candidates:
        arr = np.array([int(str(hmap[r["id"]]), 16) & 0xFFFFFFFFFFFFFFFF for r in candidates], dtype=np.uint64)
        k1, k2, k4, k56, m1, m2, m3, m4 = [np.uint64(v) for v in _SWAR_K]
        used_mask = np.zeros(len(candidates), dtype=bool)
        n_rows = len(candidates)
        for i in range(n_rows):
            if used_mask[i]:
                continue
            x = arr ^ arr[i]
            x1 = x - ((x >> k1) & m1)
            x2 = (x1 & m2) + ((x1 >> k2) & m2)
            x3 = (x2 + (x2 >> k4)) & m3
            dists = (x3 * m4) >> k56
            member_pos = np.nonzero((dists <= threshold) & ~used_mask)[0].tolist()
            if not member_pos:
                member_pos = [i]
            used_mask[member_pos] = True
            if len(member_pos) >= 2:
                raw_groups.append([candidates[p] for p in member_pos])
    group_count = len(raw_groups)
    raw_groups.sort(key=lambda g: -len(g))
    groups = []
    for members in raw_groups[:max_groups]:
        dup_map = {}
        items = []
        for m in members:
            cover = (kg._row_images(m) or [{}])[0]
            bsize = meta_bytes[m["id"]][1]
            s = _summary(m, dup_map, trashed=False)
            s["file_bytes"] = bsize
            s["pixels"] = int(cover.get("w") or 0) * int(cover.get("h") or 0)
            items.append(s)
        default_check = [it["id"] for it in items[1:] if not it.get("star")]
        groups.append({
            "keep": items[0]["id"],
            "ids": [it["id"] for it in items],
            "default_check": default_check,
            "items": items,
        })
    return groups, len(candidates), group_count


async def api_similar_groups(request):
    q = request.rel_url.query
    view = q.get("view") or "main"
    try:
        threshold = min(12, max(0, int(q.get("threshold") or 6)))
    except ValueError:
        threshold = 6
    all_items = kg._read_cached().get("items", [])
    if view == "staged":
        pool = [r for r in all_items if r.get("staged")]
    else:
        view = "main"
        pool = [r for r in all_items if not r.get("staged")]
    groups, scanned, group_count = await asyncio.to_thread(_build_similar_groups, pool, threshold)
    return web.json_response({
        "ok": True,
        "view": view,
        "threshold": threshold,
        "scanned": scanned,
        "group_count": group_count,
        "groups": groups,
    }, headers={"Cache-Control": "no-store"})


async def api_backups_info(request):
    info = await asyncio.to_thread(kg.backup_info)
    info["ok"] = True
    return web.json_response(info, headers={"Cache-Control": "no-store"})


async def api_backups_create(request):
    def _work():
        res = kg.create_manual_backup()
        return res, kg.backup_info()
    res, info = await asyncio.to_thread(_work)
    info["ok"] = True
    info["created"] = bool(res.get("created"))
    info["message"] = res.get("message") or ("已创建备份 " + str(res.get("name") or ""))
    return web.json_response(info, headers={"Cache-Control": "no-store"})


async def api_backups_restore(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "bad_request"}, status=400)
    name = str((body or {}).get("name") or "")
    def _work():
        res = kg.restore_backup(name)
        return res, kg.backup_info()
    res, info = await asyncio.to_thread(_work)
    info.update(res)
    info["ok"] = True
    return web.json_response(info, headers={"Cache-Control": "no-store"})


def _guard(fn):
    async def wrapper(request):
        try:
            return await fn(request)
        except kg.GalleryDataError as exc:
            return web.json_response({"ok": False, "error": str(exc), "code": getattr(exc, "code", "index_broken")}, status=409)
        except KeyError:
            return web.json_response({"ok": False, "error": "not_found"}, status=404)
        except (ValueError, TypeError) as exc:
            return web.json_response({"ok": False, "error": str(exc)[:200]}, status=400)
    wrapper.__name__ = fn.__name__
    return wrapper


routes.get("/luori")(page_index)
routes.get("/luori/")(page_index)
routes.get("/luori_assets/{name}")(page_asset)
for _m, _p, _h in [
    ("GET", "/luori/api/settings", api_settings_get),
    ("POST", "/luori/api/settings", api_settings_post),
    ("GET", "/luori/api/list", api_list),
    ("GET", "/luori/api/detail", api_detail),
    ("GET", "/luori/api/img", api_img),
    ("POST", "/luori/api/star", api_star),
    ("POST", "/luori/api/badge", api_badge),
    ("POST", "/luori/api/update", api_update),
    ("POST", "/luori/api/stage_in", api_stage_in),
    ("POST", "/luori/api/trash", api_trash_add),
    ("POST", "/luori/api/trash/restore", api_trash_restore),
    ("POST", "/luori/api/trash/empty", api_trash_empty),
    ("POST", "/luori/api/trash/auto_clean", api_trash_auto_clean),
    ("GET", "/luori/api/storage_info", api_storage_info),
    ("POST", "/luori/api/storage/clean_orphans", api_storage_clean_orphans),
    ("GET", "/luori/api/workflow", api_workflow),
    ("POST", "/luori/api/open_folder", api_open_folder),
    ("POST", "/luori/api/open_output", api_open_output),
    ("POST", "/luori/api/parse_meta", api_parse_meta),
    ("POST", "/luori/api/nsfw", api_nsfw),
    ("GET", "/luori/api/nsfw_model_status", api_nsfw_model_status),
    ("POST", "/luori/api/nsfw_model_prepare", api_nsfw_model_prepare),
    ("POST", "/luori/api/nsfw_model_load", api_nsfw_model_load),
    ("POST", "/luori/api/nsfw_model_unload", api_nsfw_model_unload),
    ("POST", "/luori/api/detect_nsfw", api_detect_nsfw),
    ("POST", "/luori/api/rescan", api_rescan),
    ("POST", "/luori/api/purge", api_purge),
    ("POST", "/luori/api/open_dir", api_open_dir),
    ("GET", "/luori/api/similar_groups", api_similar_groups),
    ("GET", "/luori/api/backups", api_backups_info),
    ("POST", "/luori/api/backups/create", api_backups_create),
    ("POST", "/luori/api/backups/restore", api_backups_restore),
]:
    routes.route(_m, _p)(_guard(_h))
