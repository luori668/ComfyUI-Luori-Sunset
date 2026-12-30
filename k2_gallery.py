"""
ComfyUI-Luori-Sunset - 许可证与版本划线
v1.2.0 起：本仓库采用 GPL-3.0-or-later，并附加依 GPL 第 7 条 (b)(c)(d) 拟定的条款 —— 保留作者归属与法律声明、修改版须显著标注「已修改 + 日期」与来源、不得以原作者名义宣传。条款全文见根目录 NOTICE，许可证全文见 LICENSE。
AI 工具读取与再创作同样适用：使用 AI 工具（含大语言模型、代码助手、自动化分析或抓取脚本）读取、总结、改写、再创作或再分发本仓库内容时，同样须遵守上述 GPL-3.0-or-later 许可证及 NOTICE 中的归属保留与附加条款；基于本仓库内容产生的衍生或再分发内容，亦须显著保留作者署名 luori668 与原仓库地址 https://github.com/luori668/ComfyUI-Luori-Sunset。
Copyright (C) 2026 luori668 | SPDX-License-Identifier: GPL-3.0-or-later | https://github.com/luori668/ComfyUI-Luori-Sunset
"""

import asyncio
import copy
import gc
import gzip
import hashlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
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
    "store_mode": "lossless",
    "include_preview": False,
    "use_trash": True,
    "delete_output": False,
    "trash_auto_days": 0,
    "nsfw_blur": False,
    "manual_default_badge": "",
    "auto_nsfw_detect": True,
    "nsfw_score_threshold": 0.9,
    "nsfw_use_cpu": False,
    "nsfw_when_idle": False,
}

_SETTINGS_CACHE = {"sig": None, "data": None}


def _settings_sig():
    try:
        st = SETTINGS_FILE.stat()
        return (str(SETTINGS_FILE), int(st.st_mtime_ns), int(st.st_size))
    except OSError:
        return (str(SETTINGS_FILE), None, 0)


def _normalize_settings(s, store_explicit=None):
    s["auto_collect"] = bool(s["auto_collect"])
    s["mode"] = "staged" if s["mode"] == "staged" else "auto"
    sm = str(s.get("store_mode") or "").lower()
    if store_explicit is False:
        sm = "lossless" if s.get("copy_original") else "webp"
    if sm not in ("lossless", "webp", "link"):
        sm = "lossless" if s.get("copy_original", True) else "webp"
    s["store_mode"] = sm
    s["copy_original"] = (sm == "lossless")
    s["include_preview"] = bool(s["include_preview"])
    s["use_trash"] = bool(s["use_trash"])
    s["delete_output"] = bool(s["delete_output"])
    s["nsfw_blur"] = bool(s["nsfw_blur"])
    s["manual_default_badge"] = re.sub(r"\s+", "", str(s.get("manual_default_badge") or ""))[:16]
    s["auto_nsfw_detect"] = bool(s["auto_nsfw_detect"])
    s["nsfw_use_cpu"] = bool(s.get("nsfw_use_cpu"))
    s["nsfw_when_idle"] = bool(s.get("nsfw_when_idle"))
    try:
        s["nsfw_score_threshold"] = min(0.99, max(0.5, float(s["nsfw_score_threshold"])))
    except Exception:
        s["nsfw_score_threshold"] = 0.9
    try:
        s["limit"] = max(0, int(s["limit"]))
    except Exception:
        s["limit"] = 10000
    try:
        s["trash_auto_days"] = min(3650, max(0, int(s.get("trash_auto_days") or 0)))
    except Exception:
        s["trash_auto_days"] = 0
    return s


def get_settings():
    sig = _settings_sig()
    if _SETTINGS_CACHE["sig"] == sig and _SETTINGS_CACHE["data"] is not None:
        return dict(_SETTINGS_CACHE["data"])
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
    s = _normalize_settings(s)
    _SETTINGS_CACHE["sig"] = _settings_sig()
    _SETTINGS_CACHE["data"] = dict(s)
    return s


def update_settings(patch):
    with _save_lock:
        cur = get_settings()
        if isinstance(patch, dict):
            for k in _DEFAULT_SETTINGS:
                if k in patch:
                    cur[k] = patch[k]
        store_explicit = None
        if isinstance(patch, dict):
            if "store_mode" in patch:
                store_explicit = True
            elif "copy_original" in patch:
                store_explicit = False
        cur = _normalize_settings(cur, store_explicit=store_explicit)
        _ensure()
        tmp = SETTINGS_FILE.with_name("settings.tmp.json")
        tmp.write_text(json.dumps(cur, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, SETTINGS_FILE)
        _SETTINGS_CACHE["sig"] = _settings_sig()
        _SETTINGS_CACHE["data"] = dict(cur)
    return dict(cur)


def _ensure():
    ROOT.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)


def _empty():
    return {"version": 1, "items": []}


class GalleryDataError(RuntimeError):
    def __init__(self, message, code="index_broken"):
        super().__init__(message)
        self.code = code


MAX_BACKUPS = 20
BACKUP_INTERVAL_SEC = 60
_CACHE = {"sig": None, "data": None}
_BROKEN = {"broken": False, "sig": None, "msg": ""}
_MAIN_MAP = {"ref": None, "map": {}}
_TRASH_CACHE = {"sig": None, "data": None}
_TRASH_BROKEN = {"broken": False, "sig": None, "msg": "", "quarantined_sig": None}
_TRASH_MAP = {"ref": None, "map": {}}
_BACKUP_TRACK = {"last_ts": 0.0}
_CACHE_LOCK = threading.RLock()


def _index_sig():
    try:
        st = INDEX.stat()
        return (int(st.st_mtime_ns), int(st.st_size))
    except OSError:
        return None


def _parse_index_bytes(raw):
    try:
        text = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else str(raw)
        data = json.loads(text)
    except Exception as exc:
        raise GalleryDataError("gallery.json 解析失败（文件可能损坏）：%s" % str(exc)[:100]) from exc
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise GalleryDataError("gallery.json 结构不正确（缺少 items 列表）")
    return data


def _mark_broken(msg, sig):
    first = not _BROKEN["broken"]
    _BROKEN["broken"] = True
    _BROKEN["sig"] = sig
    _BROKEN["msg"] = msg
    _CACHE["sig"] = None
    _CACHE["data"] = None
    if first:
        print("[Luori图库] " + msg + "。已启用写保护，禁止用空数据覆盖原 gallery.json；可在图库「设置 → 数据备份」中从历史备份恢复。", flush=True)


def _read_cached_locked():
    _ensure()
    sig = _index_sig()
    if _BROKEN["broken"]:
        if sig is not None and sig != _BROKEN["sig"]:
            data = _parse_index_bytes(INDEX.read_bytes())
            _BROKEN["broken"] = False
            _BROKEN["sig"] = None
            _BROKEN["msg"] = ""
            _CACHE["sig"] = _index_sig()
            _CACHE["data"] = data
            return data
        raise GalleryDataError("gallery.json 当前处于损坏保护状态，已禁止写入覆盖；请在图库设置里从历史备份恢复，或手动修复该文件")
    if sig is None:
        if not INDEX.exists():
            _CACHE["sig"] = None
            _CACHE["data"] = _empty()
            return _CACHE["data"]
        raise GalleryDataError("无法读取 gallery.json（文件不可访问）")
    if _CACHE["sig"] == sig and _CACHE["data"] is not None:
        return _CACHE["data"]
    try:
        data = _parse_index_bytes(INDEX.read_bytes())
    except GalleryDataError as exc:
        _mark_broken(str(exc), _index_sig())
        raise
    except OSError as exc:
        raise GalleryDataError("读取 gallery.json 失败：%s" % str(exc)[:100]) from exc
    _CACHE["sig"] = _index_sig() or sig
    _CACHE["data"] = data
    return data


def _read():
    ref = _read_cached()
    return copy.deepcopy(ref)


def _cow_row_locked(item_id, is_trash=False):
    cur = _trash_loaded_locked() if is_trash else _read_cached_locked()
    items = cur.get("items", [])
    for i, row in enumerate(items):
        if row.get("id") == item_id:
            new_items = list(items)
            new_row = dict(row)
            new_items[i] = new_row
            new_data = dict(cur)
            new_data["items"] = new_items
            return new_data, new_row
    return None, None


def _read_cached():
    with _CACHE_LOCK:
        return _read_cached_locked()


def _backup_dir():
    return INDEX.parent / "backups"


def _list_backup_files():
    d = _backup_dir()
    if not d.is_dir():
        return []
    return sorted(d.glob("gallery-*.json.gz"), key=lambda p: p.name, reverse=True)


def _write_gz_backup(raw_bytes, tag=""):
    d = _backup_dir()
    d.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(raw_bytes).hexdigest()[:8]
    ts = time.time()
    stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(ts)) + ("-%03d" % (int(ts * 1000) % 1000))
    stem = "gallery-%s-%s" % (stamp, digest)
    if tag:
        stem += "-" + tag
    dest = d / (stem + ".json.gz")
    if dest.exists():
        return dest, False
    gz_bytes = gzip.compress(raw_bytes, compresslevel=6, mtime=0)
    tmp = d / ("_tmp_" + uuid.uuid4().hex + ".gz")
    tmp.write_bytes(gz_bytes)
    os.replace(tmp, dest)
    files = _list_backup_files()
    for old in files[MAX_BACKUPS:]:
        try:
            old.unlink()
        except OSError:
            pass
    return dest, True


def _backup_before_write(force=False, dedupe=True):
    if not INDEX.is_file():
        return False
    now = time.time()
    if not force and now - _BACKUP_TRACK["last_ts"] < BACKUP_INTERVAL_SEC:
        return False
    raw = INDEX.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()[:8]
    files = _list_backup_files()
    if dedupe and files and ("-%s" % digest) in files[0].name:
        _BACKUP_TRACK["last_ts"] = now
        return False
    _write_gz_backup(raw)
    _BACKUP_TRACK["last_ts"] = time.time()
    return True


def _write(data, force_backup=False):
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise GalleryDataError("拒绝写入格式不正确的数据到 gallery.json")
    _ensure()
    with _CACHE_LOCK:
        if _BROKEN["broken"]:
            if _index_sig() != _BROKEN["sig"]:
                _read_cached_locked()
            if _BROKEN["broken"]:
                raise GalleryDataError("gallery.json 处于损坏写保护状态，本次写入已被拒绝（保护原文件不被空数据覆盖）")
        if INDEX.is_file():
            cur_sig = _index_sig()
            if _CACHE["sig"] != cur_sig or _CACHE["data"] is None:
                try:
                    _parse_index_bytes(INDEX.read_bytes())
                except GalleryDataError as exc:
                    _mark_broken(str(exc), _index_sig())
                    raise GalleryDataError("写入前检测到 gallery.json 已损坏，已拒绝覆盖原文件：%s" % str(exc)[:80]) from exc
    payload = json.dumps(data, ensure_ascii=False, indent=1).encode("utf-8")
    temp = INDEX.with_name("gallery.tmp.%s.json" % uuid.uuid4().hex)
    try:
        _backup_before_write(force=force_backup, dedupe=not force_backup)
        with open(temp, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, INDEX)
    finally:
        try:
            if temp.exists():
                temp.unlink()
        except OSError:
            pass
    with _CACHE_LOCK:
        _CACHE["sig"] = _index_sig()
        _CACHE["data"] = data


def create_manual_backup():
    with _save_lock, _CACHE_LOCK:
        if _BROKEN["broken"]:
            raise GalleryDataError("gallery.json 当前处于损坏保护状态，无法生成有效备份，请直接恢复历史备份")
        if not INDEX.is_file():
            raise GalleryDataError("gallery.json 尚未生成，没有可备份的数据")
        raw = INDEX.read_bytes()
        _parse_index_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()[:8]
        files = _list_backup_files()
        if files and ("-%s" % digest) in files[0].name:
            return {"created": False, "message": "当前数据与最新一份备份完全相同，未重复备份"}
        dest, created = _write_gz_backup(raw, tag="manual")
        _BACKUP_TRACK["last_ts"] = time.time()
        msg = "已生成手动备份" if created else "相同内容备份已存在，未重复生成"
        return {"created": created, "name": dest.name, "size": dest.stat().st_size, "message": msg}


def backup_info():
    files = _list_backup_files()
    items = []
    total = 0
    for f in files:
        try:
            st = f.stat()
        except OSError:
            continue
        total += st.st_size
        created = ""
        m = re.match(r"^gallery-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-", f.name)
        if m:
            created = "%s-%s-%s %s:%s:%s" % m.groups()
        items.append({"name": f.name, "size": st.st_size, "created": created, "manual": "-manual" in f.name})
    broken = bool(_BROKEN["broken"])
    broken_msg = _BROKEN["msg"] or ""
    if INDEX.is_file():
        try:
            _parse_index_bytes(INDEX.read_bytes())
            broken = False
            broken_msg = ""
        except GalleryDataError as exc:
            broken = True
            broken_msg = broken_msg or str(exc)
    tbi = trash_broken_info()
    return {
        "count": len(items),
        "total_bytes": total,
        "dir": str(_backup_dir()),
        "max_backups": MAX_BACKUPS,
        "broken": broken,
        "broken_msg": broken_msg,
        "trash_broken": tbi["broken"],
        "trash_broken_msg": tbi["msg"],
        "items": items,
    }


def restore_backup(name):
    name = str(name or "")
    if not re.fullmatch(r"gallery-\d{8}-\d{6}-\d{3}-[0-9a-f]{8}(?:-[a-z-]+)?\.json\.gz", name):
        raise GalleryDataError("备份文件名不合法")
    target = (_backup_dir() / name).resolve()
    if not target.is_relative_to(_backup_dir().resolve()) or not target.is_file():
        raise GalleryDataError("找不到所选备份文件")
    with _save_lock, _CACHE_LOCK:
        try:
            raw = gzip.decompress(target.read_bytes())
        except Exception as exc:
            raise GalleryDataError("备份文件解压失败：%s" % str(exc)[:80]) from exc
        data = _parse_index_bytes(raw)
        if INDEX.is_file():
            cur_raw = INDEX.read_bytes()
            try:
                _parse_index_bytes(cur_raw)
                _write_gz_backup(cur_raw, tag="before-restore")
            except GalleryDataError:
                keep = INDEX.parent / ("gallery.corrupt-" + time.strftime("%Y%m%d-%H%M%S") + ".json")
                keep.write_bytes(cur_raw)
        temp = INDEX.with_name("gallery.tmp.%s.json" % uuid.uuid4().hex)
        try:
            with open(temp, "wb") as handle:
                handle.write(raw)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp, INDEX)
        finally:
            try:
                if temp.exists():
                    temp.unlink()
            except OSError:
                pass
        _BROKEN["broken"] = False
        _BROKEN["sig"] = None
        _BROKEN["msg"] = ""
        _CACHE["sig"] = _index_sig()
        _CACHE["data"] = data
        return {"restored": True, "items": len(data.get("items") or []), "from": name}


def _trash_sig():
    try:
        st = TRASH_FILE.stat()
        return (int(st.st_mtime_ns), int(st.st_size))
    except OSError:
        return None


def _parse_trash_bytes(raw):
    try:
        text = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else str(raw)
        data = json.loads(text)
    except Exception as exc:
        raise GalleryDataError("trash.json 解析失败（回收站索引可能损坏）：%s" % str(exc)[:100], code="trash_broken") from exc
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise GalleryDataError("trash.json 结构不正确（缺少 items 列表）", code="trash_broken")
    return data


def _mark_trash_broken(msg, sig, raw=None):
    first = not _TRASH_BROKEN["broken"] or _TRASH_BROKEN["sig"] != sig
    _TRASH_BROKEN["broken"] = True
    _TRASH_BROKEN["sig"] = sig
    _TRASH_BROKEN["msg"] = msg
    _TRASH_CACHE["sig"] = None
    _TRASH_CACHE["data"] = None
    if raw and _TRASH_BROKEN["quarantined_sig"] != sig:
        _TRASH_BROKEN["quarantined_sig"] = sig
        try:
            stamp = time.strftime("%Y%m%d-%H%M%S")
            keep = TRASH_FILE.parent / ("trash.corrupt-%s.json" % stamp)
            n = 1
            while keep.exists():
                keep = TRASH_FILE.parent / ("trash.corrupt-%s-%d.json" % (stamp, n))
                n += 1
            keep.write_bytes(raw)
            msg += "（已另存坏文件副本 %s）" % keep.name
        except OSError:
            pass
    if first:
        print("[Luori图库] " + msg + "。已启用写保护，禁止覆盖 trash.json；请修复该文件或联系备份恢复。", flush=True)
        _TRASH_BROKEN["msg"] = msg


def _trash_loaded_locked():
    _ensure()
    sig = _trash_sig()
    if _TRASH_BROKEN["broken"]:
        if sig is not None and sig != _TRASH_BROKEN["sig"]:
            try:
                raw = TRASH_FILE.read_bytes()
                data = _parse_trash_bytes(raw)
                _TRASH_BROKEN.update({"broken": False, "sig": None, "msg": ""})
                _TRASH_CACHE["sig"] = _trash_sig()
                _TRASH_CACHE["data"] = data
                return data
            except GalleryDataError as exc:
                _mark_trash_broken(str(exc), _trash_sig())
                raise
        raise GalleryDataError("trash.json 当前处于损坏写保护状态，已禁止写入覆盖；请手动修复该文件后重试", code="trash_broken")
    if sig is None:
        if not TRASH_FILE.exists():
            _TRASH_CACHE["sig"] = None
            _TRASH_CACHE["data"] = {"version": 1, "items": []}
            return _TRASH_CACHE["data"]
        raise GalleryDataError("无法读取 trash.json（文件不可访问）", code="trash_broken")
    if _TRASH_CACHE["sig"] == sig and _TRASH_CACHE["data"] is not None:
        return _TRASH_CACHE["data"]
    try:
        raw = TRASH_FILE.read_bytes()
        data = _parse_trash_bytes(raw)
    except GalleryDataError as exc:
        raw = None
        try:
            raw = TRASH_FILE.read_bytes()
        except OSError:
            pass
        _mark_trash_broken(str(exc), _trash_sig(), raw)
        raise
    except OSError as exc:
        raise GalleryDataError("读取 trash.json 失败：%s" % str(exc)[:100], code="trash_broken") from exc
    _TRASH_CACHE["sig"] = _trash_sig() or sig
    _TRASH_CACHE["data"] = data
    return data


def _read_trash():
    with _CACHE_LOCK:
        return copy.deepcopy(_trash_loaded_locked())


def trash_items_cached():
    with _CACHE_LOCK:
        return list(_trash_loaded_locked().get("items", []))


def trash_broken_info():
    with _CACHE_LOCK:
        try:
            _trash_loaded_locked()
            return {"broken": False, "msg": ""}
        except GalleryDataError as exc:
            return {"broken": True, "msg": str(exc) or _TRASH_BROKEN.get("msg") or ""}


def find_row_fast(item_id):
    item_id = str(item_id or "")
    if not item_id:
        return None, False
    with _CACHE_LOCK:
        data = _read_cached_locked()
        if _MAIN_MAP["ref"] is not data:
            _MAIN_MAP["map"] = {str(r.get("id")): r for r in data.get("items", []) if r.get("id")}
            _MAIN_MAP["ref"] = data
        row = _MAIN_MAP["map"].get(item_id)
        if row is not None:
            return row, False
        tdata = _trash_loaded_locked()
        if _TRASH_MAP["ref"] is not tdata:
            _TRASH_MAP["map"] = {str(r.get("id")): r for r in tdata.get("items", []) if r.get("id")}
            _TRASH_MAP["ref"] = tdata
        trow = _TRASH_MAP["map"].get(item_id)
        if trow is not None:
            return trow, True
        return None, False


def _write_trash(data):
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise GalleryDataError("拒绝写入格式不正确的数据到 trash.json", code="trash_broken")
    _ensure()
    with _CACHE_LOCK:
        if _TRASH_BROKEN["broken"]:
            if _trash_sig() != _TRASH_BROKEN["sig"]:
                _trash_loaded_locked()
            if _TRASH_BROKEN["broken"]:
                raise GalleryDataError("trash.json 处于损坏写保护状态，本次写入已被拒绝（保护原文件不被覆盖）", code="trash_broken")
        if TRASH_FILE.is_file():
            cur_sig = _trash_sig()
            if _TRASH_CACHE["sig"] != cur_sig or _TRASH_CACHE["data"] is None:
                try:
                    _parse_trash_bytes(TRASH_FILE.read_bytes())
                except GalleryDataError as exc:
                    raw = None
                    try:
                        raw = TRASH_FILE.read_bytes()
                    except OSError:
                        pass
                    _mark_trash_broken(str(exc), _trash_sig(), raw)
                    raise GalleryDataError("写入前检测到 trash.json 已损坏，已拒绝覆盖原文件：%s" % str(exc)[:80], code="trash_broken") from exc
    payload = json.dumps(data, ensure_ascii=False, indent=1).encode("utf-8")
    temp = TRASH_FILE.with_name("trash.tmp.%s.json" % uuid.uuid4().hex)
    try:
        with open(temp, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, TRASH_FILE)
    finally:
        try:
            if temp.exists():
                temp.unlink()
        except OSError:
            pass
    with _CACHE_LOCK:
        _TRASH_CACHE["sig"] = _trash_sig()
        _TRASH_CACHE["data"] = data
        _TRASH_BROKEN.update({"broken": False, "sig": None, "msg": ""})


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
    stored = row.get("stored")
    if stored:
        target = (UPLOADS / str(stored)).resolve()
        if target.is_relative_to(UPLOADS) and target.is_file():
            return target
    if image.get("filename"):
        got = _output_path(image.get("filename"), image.get("subfolder"), image.get("type"))
        if got:
            return got
    for ent in _row_images(row):
        st2 = ent.get("stored")
        if st2:
            t2 = (UPLOADS / str(st2)).resolve()
            if t2.is_relative_to(UPLOADS) and t2.is_file():
                return t2
        if ent.get("filename"):
            got2 = _output_path(ent.get("filename"), ent.get("subfolder"), ent.get("type"))
            if got2:
                return got2
    return None


def _row_file_names(rows):
    stored_set, thumb_set = set(), set()
    for row in rows or []:
        for ent in _row_images(row):
            if not isinstance(ent, dict):
                continue
            if ent.get("stored"):
                stored_set.add(str(ent["stored"]))
            if ent.get("thumb"):
                thumb_set.add(str(ent["thumb"]))
        if row.get("stored"):
            stored_set.add(str(row["stored"]))
        if row.get("thumb"):
            thumb_set.add(str(row["thumb"]))
    return stored_set, thumb_set


def unlink_library_files(rows, keep_rows):
    shared_stored, shared_thumbs = _row_file_names(keep_rows)
    files_to_del, thumbs_to_del = _row_file_names(rows)
    removed = 0
    freed = 0
    for name in files_to_del - shared_stored:
        target = (UPLOADS / name).resolve()
        if target.is_relative_to(UPLOADS.resolve()) and target.is_file():
            try:
                sz = target.stat().st_size
                target.unlink()
                removed += 1
                freed += sz
                side = target.parent / (target.name + ".meta.json")
                if side.is_file():
                    try:
                        freed += side.stat().st_size
                        side.unlink()
                    except OSError:
                        pass
            except OSError:
                pass
    for name in thumbs_to_del - shared_thumbs:
        target = (THUMBS / name).resolve()
        if target.is_relative_to(THUMBS.resolve()) and target.is_file():
            try:
                freed += target.stat().st_size
                target.unlink()
                removed += 1
            except OSError:
                pass
    return removed, freed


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
    imgs = _row_images(row)
    is_cover = bool(imgs and (entry is imgs[0] or (len(imgs) == 1 and entry == imgs[0])))
    stored = entry.get("stored") or (row.get("stored") if is_cover else "")
    if stored:
        target = (UPLOADS / str(stored)).resolve()
        if target.is_relative_to(UPLOADS) and target.is_file():
            return target
    fn = entry.get("filename")
    if fn:
        got = _output_path(fn, entry.get("subfolder"), entry.get("type"))
        if got:
            return got
    if is_cover:
        return _locate(row)
    return None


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


_DIR_BYTES_CACHE = {"ts": 0.0, "val": 0, "busy": False}
_DIR_BYTES_LOCK = threading.Lock()


def dir_bytes_cached(ttl=60.0):
    now = time.time()
    with _DIR_BYTES_LOCK:
        fresh = now - _DIR_BYTES_CACHE["ts"] < ttl
        if fresh or _DIR_BYTES_CACHE["busy"]:
            return _DIR_BYTES_CACHE["val"]
        _DIR_BYTES_CACHE["busy"] = True

    def _refresh():
        try:
            val = _dir_bytes(THUMBS) + _dir_bytes(UPLOADS)
            with _DIR_BYTES_LOCK:
                _DIR_BYTES_CACHE["val"] = val
                _DIR_BYTES_CACHE["ts"] = time.time()
        finally:
            with _DIR_BYTES_LOCK:
                _DIR_BYTES_CACHE["busy"] = False

    threading.Thread(target=_refresh, daemon=True, name="luori_dir_bytes").start()
    return _DIR_BYTES_CACHE["val"]


def list_payload():
    data = _read_cached()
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
        "bytes": dir_bytes_cached(),
        "use_trash": st["use_trash"],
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


def _unwrap_widget_val(v):
    hops = 0
    while isinstance(v, dict) and "__value__" in v and hops < 8:
        v = v.get("__value__")
        hops += 1
    return v


def _lora_active_of(d):
    return not _lora_slot_disabled(None, d)


def _lora_slot_disabled(graph, d):
    for fk in ("on", "active", "enabled", "apply"):
        if fk in d:
            fv = _unwrap_widget_val(d.get(fk))
            if isinstance(fv, (list, tuple)):
                fv = _resolve_value(graph, fv)
            if fv is not None and not isinstance(fv, str) and not fv:
                return True
            if isinstance(fv, str) and fv.strip().lower() in ("false", "off", "no", "0"):
                return True
    return False


def _node_has_lora_structure(ct, ins):
    if not isinstance(ins, dict):
        return False
    low = str(ct or "").lower()
    raw_loras = _unwrap_widget_val(ins.get("loras"))
    if "lora" in low or isinstance(raw_loras, (list, str)) or ins.get("stack_data") or "lora_name" in ins or "lora" in ins:
        return True
    for k in ins:
        if re.match(r"^lora(?:_name)?_\d+(?:_name)?$", str(k)):
            return True
    return False


def _node_lora_entries(graph, ins):
    out = []

    def _add(nm, sm, sc, active=True):
        if not isinstance(nm, str) or not nm.strip() or len(out) >= 64:
            return
        nm = nm.strip()
        if nm.lower() in ("none", "null"):
            return
        smn = _num_val(sm)
        scn = _num_val(sc)
        smf = 1.0 if smn is None else smn
        scf = smf if scn is None else scn
        if any(it["name"] == nm and it["model_strength"] == smf and it["clip_strength"] == scf for it in out):
            return
        out.append({"name": nm, "model_strength": smf, "clip_strength": scf, "active": bool(active), "stages": []})

    def _num_from(src, keys):
        for k in keys:
            if k in src and src.get(k) is not None:
                val = _unwrap_widget_val(src.get(k))
                v = _resolve_value(graph, val)
                if _num_val(v) is not None:
                    return v
        return None

    def _pair_from(src):
        sm = _num_from(src, ("strength_model", "strength", "model_strength", "weight", "str"))
        sc = _num_from(src, ("strength_clip", "strengthTwo", "clipStrength", "clip_strength", "clip_weight"))
        return sm, sc

    def _name_from(src):
        for nk in ("name", "lora_name", "lora", "filename"):
            if nk in src:
                val = _unwrap_widget_val(src.get(nk))
                v = _resolve_value(graph, val) if not isinstance(val, dict) else val
                if isinstance(v, str) and v.strip() and v.strip().lower() not in ("none", "null"):
                    return v
        return None

    def _from_list(items):
        for item in items:
            if isinstance(item, dict):
                item2 = _unwrap_widget_val(item)
                if not isinstance(item2, dict):
                    continue
                nm = _name_from(item2)
                sm, sc = _pair_from(item2)
                _add(nm, sm, sc, not _lora_slot_disabled(graph, item2))
            elif isinstance(item, str):
                _add(item, None, None, True)

    raw_list = _unwrap_widget_val(ins.get("loras"))
    if isinstance(raw_list, list):
        _from_list(raw_list)
        return out

    stack_str = None
    sd_val = _unwrap_widget_val(ins.get("stack_data"))
    if isinstance(sd_val, str) and sd_val.strip().startswith("["):
        stack_str = sd_val
    elif isinstance(raw_list, str) and raw_list.strip().startswith("["):
        stack_str = raw_list
    if stack_str:
        try:
            sdata = json.loads(stack_str)
        except Exception:
            sdata = None
        if isinstance(sdata, list):
            _from_list(sdata)
            return out

    slots = {}
    for k, v in ins.items():
        ks = str(k)
        m = re.match(r"^lora_(\d+)$", ks)
        suffix = None
        idx = None
        if m:
            suffix = "_" + m.group(1)
            idx = int(m.group(1))
        else:
            m2 = re.match(r"^lora_name_(\d+)$", ks) or re.match(r"^lora_(\d+)_name$", ks)
            if m2:
                suffix = "_" + m2.group(1)
                idx = int(m2.group(1))
        if idx is not None:
            if idx not in slots or isinstance(_unwrap_widget_val(v), dict):
                slots[idx] = (suffix, v)

    if slots:
        cap = None
        for ck in ("num_loras", "active_loras"):
            if ck in ins:
                cv = _num_val(_resolve_value(graph, _unwrap_widget_val(ins.get(ck))), integer=True)
                if cv is not None and cv >= 0:
                    cap = cv
                    break
        for idx in sorted(slots.keys()):
            if cap is not None and idx > cap:
                continue
            suffix, raw_v = slots[idx]
            raw = _unwrap_widget_val(raw_v)
            if isinstance(raw, dict):
                nm = _name_from(raw)
                sm, sc = _pair_from(raw)
                _add(nm, sm, sc, not _lora_slot_disabled(graph, raw))
            else:
                active = True
                for p in ("enabled", "apply", "on", "active"):
                    fk = p + suffix
                    if fk in ins:
                        fv = _resolve_value(graph, _unwrap_widget_val(ins[fk]))
                        if (fv is not None and not isinstance(fv, str) and not fv) or (isinstance(fv, str) and fv.strip().lower() in ("false", "off", "no", "0")):
                            active = False
                            break
                nm = _resolve_value(graph, raw) if isinstance(raw, (list, tuple)) else raw
                sm = _num_from(ins, ("strength_model" + suffix, "model_strength" + suffix, "strength" + suffix, "weight" + suffix))
                sc = _num_from(ins, ("strength_clip" + suffix, "clip_strength" + suffix, "clipStrength" + suffix))
                _add(nm, sm, sc, active)
        return out

    for k in ("lora_name", "lora", "loras"):
        if k in ins:
            v = _resolve_value(graph, _unwrap_widget_val(ins.get(k)))
            if isinstance(v, str) and v.strip():
                sm = _num_from(ins, ("strength_model", "strength"))
                sc = _num_from(ins, ("strength_clip", "clipStrength"))
                _add(v, sm, sc, not _lora_slot_disabled(graph, ins))
                break
    if not out:
        txt = _unwrap_widget_val(ins.get("text"))
        if isinstance(txt, str):
            for ent in _lora_from_tags(txt):
                _add(ent["name"], ent["model_strength"], ent["clip_strength"], True)
    return out


_STAGE_NAMES = ("一采", "二采", "三采", "四采", "五采", "六采", "七采", "八采", "九采", "十采")


def _stage_label(idx):
    return _STAGE_NAMES[idx] if idx < len(_STAGE_NAMES) else str(idx + 1) + "采"


def _stage_sort_key(label):
    s = str(label or "")
    for i, name in enumerate(_STAGE_NAMES):
        if s == name:
            return i
    m = re.match(r"^(\d+)采$", s)
    if m:
        return int(m.group(1)) - 1
    return 999


def _prompt_sampler_stage_order(graph, chain=None):
    sampler_ids = []
    for nid, spec in graph.items():
        if not isinstance(spec, dict):
            continue
        if chain and str(nid) not in chain:
            continue
        low = str(spec.get("class_type") or "").lower()
        if "sampler" in low and "select" not in low:
            sampler_ids.append(str(nid))
    sset = set(sampler_ids)
    sampler_ids.sort(key=lambda n: (_sampler_depth(graph, n, sset, set()), _node_key(n)))
    return [(nid, _stage_label(i)) for i, nid in enumerate(sampler_ids)]


def _lora_model_chain_bfs(graph, start_model_val):
    order = []
    seen = set()
    q = []
    if isinstance(start_model_val, (list, tuple)) and len(start_model_val) == 2:
        q.append(str(start_model_val[0]))
    while q:
        cur = q.pop(0)
        if cur in seen or cur not in graph:
            continue
        seen.add(cur)
        spec = graph.get(cur)
        cins = spec.get("inputs") if isinstance(spec, dict) else None
        if not isinstance(cins, dict):
            continue
        order.append(str(cur))
        for v in cins.values():
            if isinstance(v, (list, tuple)) and len(v) == 2:
                up = str(v[0])
                if up in graph and up not in seen:
                    q.append(up)
    return order


def _append_lora_entry(lst, ent, limit=64):
    nm = ent.get("name")
    if not nm:
        return
    for ex in lst:
        if ex["name"] == nm and ex.get("model_strength") == ent.get("model_strength") and ex.get("clip_strength") == ent.get("clip_strength"):
            ex_st = list(ex.get("stages") or [])
            for s in (ent.get("stages") or []):
                if s not in ex_st:
                    ex_st.append(s)
            ex["stages"] = sorted(ex_st, key=_stage_sort_key)
            ex["active"] = bool(ex.get("active", True)) or bool(ent.get("active"))
            return
    if len(lst) < limit:
        it = dict(ent)
        it["stages"] = sorted(set(it.get("stages") or []), key=_stage_sort_key)
        it["active"] = ent.get("active") is not False
        lst.append(it)


def _extract_all(prompt_id):
    graph, entry = _prompt_graph(prompt_id)
    if graph is None:
        return {"params": {}, "stages": []}
    out = {}
    fields = {"steps": "steps", "cfg": "cfg", "sampler_name": "sampler",
              "scheduler": "scheduler", "denoise": "denoise"}
    lora_details = []
    sampler_ids = []
    chain = _chain_nodes(graph, entry)
    all_ids = sorted(graph.keys(), key=_node_key)
    if chain:
        ordered_ids = [n for n in all_ids if str(n) in chain] + [n for n in all_ids if str(n) not in chain]
    else:
        ordered_ids = all_ids
    ordered_samplers = _prompt_sampler_stage_order(graph, chain)
    node_stages = {}
    chain_lora_order = []
    seen_cn = set()
    for s_nid, label in ordered_samplers:
        s_ins = (graph.get(s_nid) or {}).get("inputs") or {}
        for cnid in reversed(_lora_model_chain_bfs(graph, s_ins.get("model"))):
            if label not in node_stages.setdefault(cnid, []):
                node_stages[cnid].append(label)
            if cnid not in seen_cn:
                seen_cn.add(cnid)
                chain_lora_order.append(cnid)
    visit_order = [n for n in chain_lora_order if not chain or n in chain] + [str(n) for n in ordered_ids if str(n) not in seen_cn]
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
    for nid in visit_order:
        spec = graph.get(nid)
        if not isinstance(spec, dict):
            continue
        ct = str(spec.get("class_type") or "")
        ins = spec.get("inputs")
        if not isinstance(ins, dict) or not _node_has_lora_structure(ct, ins):
            continue
        st = sorted(node_stages.get(nid, []), key=_stage_sort_key)
        for ent in _node_lora_entries(graph, ins):
            ent["stages"] = list(st)
            _append_lora_entry(lora_details, ent, 64)
    has_struct_loras = any(
        isinstance(spec, dict) and isinstance(spec.get("inputs"), dict)
        and (isinstance(_unwrap_widget_val(spec["inputs"].get("loras")), list) or (isinstance(_unwrap_widget_val(spec["inputs"].get("stack_data")), str) and _unwrap_widget_val(spec["inputs"].get("stack_data")).strip().startswith("[")))
        for spec in graph.values()
    )
    if not lora_details and not has_struct_loras:
        for nid in ordered_ids:
            spec = graph.get(nid)
            ins = spec.get("inputs") if isinstance(spec, dict) else None
            txt = _unwrap_widget_val(ins.get("text")) if isinstance(ins, dict) else None
            if not isinstance(txt, str):
                continue
            for ent in _lora_from_tags(txt):
                ent["active"] = True
                ent["stages"] = []
                _append_lora_entry(lora_details, ent, 64)
    if lora_details:
        out["loras"] = ", ".join(x["name"] for x in lora_details)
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
        val = _coerce_json(info.get(key))
        if isinstance(val, dict):
            side[key] = _json_safe(val)
    if side:
        (target.parent / (target.name + ".meta.json")).write_text(
            json.dumps(side, ensure_ascii=False, allow_nan=False), encoding="utf-8"
        )


def _single_image_entry(row_id, image, copy_original, start_idx=0, store_mode=None):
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
    mode = str(store_mode or ("lossless" if copy_original else "webp"))
    try:
        if mode == "link":
            entry["stored"] = ""
        elif mode == "lossless":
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


def _build_image_entries(row_id, pid, allow_preview=False, copy_original=True, skip_keys=None, start_idx=0, ext=None, store_mode=None):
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
        st_entry = _single_image_entry(row_id, item, copy_original, cur_idx, store_mode=store_mode)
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
                    store_mode=st.get("store_mode"),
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
                store_mode=st.get("store_mode"),
            )
        if image is _MISSING and pid and not auto_images:
            image = _first_image(pid)
        if not imgs and isinstance(image, dict) and image.get("filename"):
            single = _single_image_entry(row_id, image, st["copy_original"], store_mode=st.get("store_mode"))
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
        if get_settings()["auto_nsfw_detect"]:
            _schedule_auto_nsfw(row["id"])
        return _public(row)


_NSFW_MODEL_SUBPATH = ("nsfw_detector", "vit-base-nsfw-detector")
_NSFW_REPO = "AdamCodd/vit-base-nsfw-detector"
_NSFW_FILES = (
    ("config.json", 100),
    ("preprocessor_config.json", 50),
    ("model.safetensors", 50 * 1024 * 1024),
)
_NSFW_EXPECT_SIZE = {
    "config.json": 715,
    "preprocessor_config.json": 232,
    "model.safetensors": 344391328,
}
_NSFW_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="luori_nsfw_ai")
_NSFW_LOCK = threading.Lock()
_NSFW_STATE = {
    "downloading": False,
    "loading": False,
    "error": "",
    "source": "",
    "file": "",
    "file_done": 0,
    "file_total": 0,
    "total_done": 0,
    "total_bytes": 0,
    "percent": 0.0,
    "speed_bps": 0.0,
    "stage": "",
    "done_at": 0.0,
}
_NSFW_CACHE = {"proc": None, "model": None, "device": None, "torch": None}


def _nsfw_model_dir():
    root = getattr(folder_paths, "models_dir", "") or str(Path(folder_paths.get_output_directory()).resolve().parent / "models")
    return Path(root).joinpath(*_NSFW_MODEL_SUBPATH)


def _nsfw_files_ready(mdir=None):
    d = mdir or _nsfw_model_dir()
    for name, min_sz in _NSFW_FILES:
        fp = d / name
        try:
            if not fp.is_file() or fp.stat().st_size < min_sz:
                return False
        except OSError:
            return False
    return True


def _nsfw_present_bytes(d=None):
    d = d or _nsfw_model_dir()
    total = 0
    for name, min_sz in _NSFW_FILES:
        fp = d / name
        try:
            if fp.is_file() and fp.stat().st_size >= min_sz:
                total += min(fp.stat().st_size, _NSFW_EXPECT_SIZE.get(name, min_sz))
        except OSError:
            pass
    return total


def nsfw_model_info():
    with _NSFW_LOCK:
        st = dict(_NSFW_STATE)
    s = get_settings()
    return {
        "installed": _nsfw_files_ready(),
        "downloading": bool(st["downloading"]),
        "loading": bool(st["loading"]),
        "error": st["error"],
        "model_dir": str(_nsfw_model_dir()),
        "auto_nsfw_detect": bool(s["auto_nsfw_detect"]),
        "threshold": s["nsfw_score_threshold"],
        "loaded": _NSFW_CACHE["model"] is not None,
        "device": _NSFW_CACHE.get("device") or "",
        "use_cpu": bool(s["nsfw_use_cpu"]),
        "when_idle": bool(s["nsfw_when_idle"]),
        "source": st.get("source") or "",
        "file": st.get("file") or "",
        "file_done": int(st.get("file_done") or 0),
        "file_total": int(st.get("file_total") or 0),
        "total_done": int(st.get("total_done") or 0),
        "total_bytes": int(st.get("total_bytes") or 0),
        "percent": float(st.get("percent") or 0),
        "speed_bps": float(st.get("speed_bps") or 0),
        "stage": st.get("stage") or "",
        "done_at": float(st.get("done_at") or 0.0),
    }


def _set_nsfw_state(**kw):
    with _NSFW_LOCK:
        _NSFW_STATE.update(kw)


def _nsfw_source_label(base):
    if "hf-mirror.com" in base:
        return "hf-mirror 国内镜像"
    if "huggingface.co" in base:
        return "HuggingFace 官方"
    return base


def _download_nsfw_file(url, dest, source_label="", total_all=0, base_done=0):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 LuoriSunsetGallery"})
    part = dest.with_name(dest.name + ".part")
    min_sz = dict(_NSFW_FILES)[dest.name]
    expected_sz = _NSFW_EXPECT_SIZE.get(dest.name, min_sz)
    _set_nsfw_state(file=dest.name, file_done=0, file_total=expected_sz, source=source_label, total_done=base_done, total_bytes=total_all)
    print("[Luori图库] 开始下载文件 %s（来源：%s）" % (dest.name, source_label or url), flush=True)
    try:
        with urllib.request.urlopen(req, timeout=90) as resp, open(part, "wb") as out:
            try:
                cl = int(resp.headers.get("Content-Length") or 0)
            except Exception:
                cl = 0
            file_total = cl or expected_sz
            done = 0
            t0 = time.time()
            last_ui = -10.0
            last_log = -10.0
            while True:
                chunk = resp.read(1024 * 256)
                if not chunk:
                    break
                out.write(chunk)
                done += len(chunk)
                now = time.time() - t0
                spd = done / max(now, 0.001)
                overall = min(99.9, (base_done + done) * 100.0 / total_all) if total_all > 0 else 0.0
                if now - last_ui >= 0.25:
                    last_ui = now
                    _set_nsfw_state(
                        file_done=done,
                        file_total=file_total,
                        total_done=base_done + done,
                        total_bytes=total_all,
                        percent=round(overall, 1),
                        speed_bps=round(spd, 1),
                    )
                if now - last_log >= 1.5:
                    last_log = now
                    pct = min(100.0, done * 100.0 / max(1, file_total))
                    print("[Luori图库] NSFW 模型下载 %s：%.1f / %.1f MB（%.1f%%），速度 %.2f MB/s，总进度 %.1f%%" % (
                        dest.name, done / 1048576.0, file_total / 1048576.0, pct, spd / 1048576.0, overall,
                    ), flush=True)
        if part.stat().st_size < min_sz:
            raise RuntimeError("downloaded file too small")
        final_sz = part.stat().st_size
        os.replace(part, dest)
        elapsed = max(0.1, time.time() - t0)
        new_base = base_done + final_sz
        overall_done = min(100.0, new_base * 100.0 / total_all) if total_all > 0 else 100.0
        _set_nsfw_state(file_done=final_sz, file_total=max(file_total, final_sz), total_done=new_base, percent=round(overall_done, 1))
        print("[Luori图库] 文件 %s 下载完成（%.1f MB，耗时 %.1f 秒）" % (dest.name, final_sz / 1048576.0, elapsed), flush=True)
        return True
    except Exception as exc:
        print("[Luori图库] 文件 %s 下载失败：%s" % (dest.name, str(exc)[:120]), flush=True)
        try:
            if part.is_file():
                part.unlink()
        except OSError:
            pass
        raise


def _ensure_nsfw_files_sync():
    if _nsfw_files_ready():
        return
    d = _nsfw_model_dir()
    d.mkdir(parents=True, exist_ok=True)
    bases = []
    env_ep = str(os.environ.get("HF_ENDPOINT") or "").strip().rstrip("/")
    if env_ep:
        bases.append(env_ep)
    bases.extend(["https://hf-mirror.com", "https://huggingface.co"])
    total_all = sum(_NSFW_EXPECT_SIZE.get(n, m) for n, m in _NSFW_FILES)
    last_err = ""
    _set_nsfw_state(downloading=True, error="", total_bytes=total_all, total_done=_nsfw_present_bytes(d), stage="download")
    print("[Luori图库] 本地未检测到 NSFW 识别模型，开始自动下载（约 328MB）到 " + str(d), flush=True)
    try:
        for base in bases:
            label = _nsfw_source_label(base)
            print("[Luori图库] 尝试下载源：" + label + "（" + base + "）", flush=True)
            _set_nsfw_state(source=label)
            try:
                for name, _min_sz in _NSFW_FILES:
                    dest = d / name
                    if dest.is_file() and dest.stat().st_size >= _min_sz:
                        continue
                    url = "%s/%s/resolve/main/%s" % (base, _NSFW_REPO, name)
                    _download_nsfw_file(url, dest, label, total_all, _nsfw_present_bytes(d))
                if _nsfw_files_ready(d):
                    _set_nsfw_state(percent=100.0, total_done=total_all, stage="downloaded", done_at=time.time(), error="")
                    print("[Luori图库] NSFW 识别模型下载完成，正在加载模型…", flush=True)
                    return
                last_err = "下载完成后文件校验未通过"
            except Exception as exc:
                last_err = str(exc)[:160]
                print("[Luori图库] 当前下载源不可用：" + label + "（" + last_err + "），自动切换下一个源…", flush=True)
        _set_nsfw_state(error=last_err or "模型下载失败", stage="error")
        raise RuntimeError("NSFW 识别模型自动下载失败（" + (last_err or "网络不可达") + "）。可手动把模型文件放到 " + str(d))
    finally:
        _set_nsfw_state(downloading=False)


async def prepare_nsfw_model_async():
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(_NSFW_EXECUTOR, _ensure_nsfw_files_sync)
    return {"installed": _nsfw_files_ready()}


def _get_nsfw_model_sync():
    import torch
    want_cpu = bool(get_settings().get("nsfw_use_cpu"))
    if _NSFW_CACHE["model"] is not None:
        cur_dev = _NSFW_CACHE["device"] or "cpu"
        want_dev = "cpu" if want_cpu else ("cuda" if torch.cuda.is_available() else "cpu")
        if want_cpu and cur_dev != "cpu":
            try:
                _NSFW_CACHE["model"].to("cpu")
                _NSFW_CACHE["device"] = "cpu"
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass
        return _NSFW_CACHE["proc"], _NSFW_CACHE["model"], _NSFW_CACHE["device"], _NSFW_CACHE["torch"]
    _set_nsfw_state(loading=True, error="", stage="loading")
    try:
        from transformers import AutoImageProcessor, AutoModelForImageClassification
        d = str(_nsfw_model_dir())
        proc = AutoImageProcessor.from_pretrained(d, local_files_only=True, use_fast=False)
        model = AutoModelForImageClassification.from_pretrained(d, local_files_only=True)
        dev = "cpu" if want_cpu else ("cuda" if torch.cuda.is_available() else "cpu")
        try:
            model.to(dev)
        except Exception:
            dev = "cpu"
            model.to(dev)
        model.eval()
        _NSFW_CACHE.update({"proc": proc, "model": model, "device": dev, "torch": torch})
        return proc, model, dev, torch
    finally:
        _set_nsfw_state(loading=False, stage=("ready" if _NSFW_CACHE["model"] is not None else "idle"))


def _unload_nsfw_model_sync():
    had = _NSFW_CACHE["model"] is not None
    _NSFW_CACHE.update({"proc": None, "model": None, "device": None, "torch": None})
    if had:
        gc.collect()
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass
    _set_nsfw_state(stage="unloaded", done_at=time.time(), loading=False, downloading=False, percent=0.0, error="")
    return {"unloaded": had}


async def load_nsfw_model_async():
    loop = asyncio.get_running_loop()

    def _job():
        already = _NSFW_CACHE["model"] is not None
        _ensure_nsfw_files_sync()
        _get_nsfw_model_sync()
        _set_nsfw_state(stage="ready", loading=False, error="")
        return already

    already = await loop.run_in_executor(_NSFW_EXECUTOR, _job)
    return {"loaded": _NSFW_CACHE["model"] is not None, "already_loaded": already}


async def unload_nsfw_model_async():
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_NSFW_EXECUTOR, _unload_nsfw_model_sync)


def _comfy_queue_idle():
    try:
        q = PromptServer.instance.prompt_queue
        running = getattr(q, "currently_running", {}) or {}
        queued = getattr(q, "queue", []) or []
        return len(running) == 0 and len(queued) == 0
    except Exception:
        return True


def _detect_nsfw_sync(image_source, only_local=False):
    if only_local and not _nsfw_files_ready():
        return None
    _ensure_nsfw_files_sync()
    proc, model, dev, torch = _get_nsfw_model_sync()
    if isinstance(image_source, (str, Path)):
        im = Image.open(image_source)
    elif isinstance(image_source, (bytes, bytearray)):
        im = Image.open(io.BytesIO(image_source))
    else:
        im = image_source
    try:
        rgb = im.convert("RGB")
    finally:
        try:
            im.close()
        except Exception:
            pass
    inputs = proc(images=rgb, return_tensors="pt")
    inputs = {k: v.to(dev) for k, v in inputs.items()}
    with torch.no_grad():
        logits = model(**inputs).logits
    probs = torch.softmax(logits, dim=-1)[0].detach().cpu().tolist()
    id2label = getattr(model.config, "id2label", None) or {0: "sfw", 1: "nsfw"}
    labels = {int(k): str(v).lower() for k, v in id2label.items()}
    nsfw_idx = next((i for i, l in labels.items() if l == "nsfw"), 1 if len(probs) > 1 else 0)
    score = float(probs[nsfw_idx]) if 0 <= nsfw_idx < len(probs) else 0.0
    th = float(get_settings()["nsfw_score_threshold"])
    return {"nsfw": score >= th, "score": round(score, 4), "threshold": th}


async def detect_nsfw_async(image_source, only_local=False):
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_NSFW_EXECUTOR, _detect_nsfw_sync, image_source, only_local)


def _row_nsfw_probe_path(row):
    imgs = _row_images(row)
    for entry in imgs[:1]:
        p = _locate_image(row, entry)
        if p and Path(p).is_file():
            return Path(p)
    tname = row.get("thumb") or ""
    if tname:
        tp = THUMBS / str(tname)
        if tp.is_file():
            return tp
    stored = row.get("stored") or ""
    if stored:
        sp = UPLOADS / str(stored)
        if sp.is_file():
            return sp
    return None


def _auto_nsfw_infer_and_save(item_id, only_local=True):
    row, _ = find_row_fast(item_id)
    if not row:
        return
    probe = _row_nsfw_probe_path(row)
    if not probe:
        return
    try:
        res = _detect_nsfw_sync(str(probe), only_local=only_local)
    except Exception:
        return
    if not res:
        return
    with _save_lock:
        with _CACHE_LOCK:
            data2, r2 = _cow_row_locked(item_id, False)
        if r2 is not None:
            r2["nsfw"] = bool(res["nsfw"])
            r2["nsfw_score"] = res["score"]
            _write(data2)


def _auto_nsfw_worker(item_id, only_local=True):
    if get_settings().get("nsfw_when_idle") and not _comfy_queue_idle():
        _schedule_auto_nsfw(item_id)
        return
    return _auto_nsfw_infer_and_save(item_id, only_local)


_AUTO_NSFW_SCHED = {"queue": [], "queued": set(), "started": False, "lock": threading.Lock()}


def _auto_nsfw_scheduler_loop():
    while True:
        time.sleep(2.0)
        try:
            st = get_settings()
            to_submit = []
            with _AUTO_NSFW_SCHED["lock"]:
                q = _AUTO_NSFW_SCHED["queue"]
                if not st.get("auto_nsfw_detect"):
                    q.clear()
                    _AUTO_NSFW_SCHED["queued"].clear()
                    continue
                if st.get("nsfw_when_idle") and not _comfy_queue_idle():
                    continue
                now = time.time()
                limit = 16 if not st.get("nsfw_when_idle") else 8
                keep_q = []
                for iid, ts in q:
                    if len(to_submit) >= limit:
                        keep_q.append((iid, ts))
                        continue
                    _AUTO_NSFW_SCHED["queued"].discard(iid)
                    if not st.get("nsfw_when_idle") or now - ts <= 900:
                        to_submit.append(iid)
                q[:] = keep_q
            for iid in to_submit:
                try:
                    _NSFW_EXECUTOR.submit(_auto_nsfw_infer_and_save, iid, True)
                except Exception:
                    pass
        except Exception:
            pass


def _schedule_auto_nsfw(item_id):
    item_id = str(item_id or "")
    if not item_id:
        return
    try:
        if not get_settings().get("nsfw_when_idle"):
            _NSFW_EXECUTOR.submit(_auto_nsfw_infer_and_save, item_id, True)
            return
        with _AUTO_NSFW_SCHED["lock"]:
            if item_id in _AUTO_NSFW_SCHED["queued"] or len(_AUTO_NSFW_SCHED["queue"]) >= 500:
                return
            _AUTO_NSFW_SCHED["queue"].append((item_id, time.time()))
            _AUTO_NSFW_SCHED["queued"].add(item_id)
            if not _AUTO_NSFW_SCHED["started"]:
                _AUTO_NSFW_SCHED["started"] = True
                threading.Thread(target=_auto_nsfw_scheduler_loop, daemon=True, name="luori_nsfw_idle_sched").start()
    except Exception:
        pass


def _clean_badge(value):
    return re.sub(r"\s+", "", str(value or ""))[:16]


def _json_safe(value):
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    return value


def _coerce_json(v):
    if isinstance(v, dict):
        return v
    if isinstance(v, (bytes, bytearray)):
        v = v.decode("utf-8", "replace")
    if isinstance(v, str) and v.strip():
        try:
            obj = json.loads(v)
            return obj if isinstance(obj, dict) else None
        except Exception:
            return None
    return None


def _num_val(v, integer=False):
    if v is None or isinstance(v, bool) or str(v).strip() == "":
        return None
    try:
        f = float(str(v).strip())
    except Exception:
        return None
    if not math.isfinite(f):
        return None
    return int(round(f)) if integer else round(f, 6)


def _link_value(graph, val, depth=0):
    if depth > 6 or not (isinstance(val, (list, tuple)) and len(val) == 2):
        return val
    spec = graph.get(str(val[0]))
    ins = spec.get("inputs") if isinstance(spec, dict) else None
    if not isinstance(ins, dict):
        return val
    ct = str(spec.get("class_type") or "")
    if "Primitive" in ct or ct in ("Int", "Float", "String", "easy int", "easy float"):
        for k in ("value", "int", "float"):
            if k in ins:
                return _link_value(graph, ins.get(k), depth + 1)
    return val


def _lora_from_tags(text):
    out = []
    for m in re.finditer(r"<lora:([^:<>\n]+?)(?::([^:<>\n]+))?(?::([^:<>\n]+))?>", str(text or "")):
        nm = m.group(1).strip()
        if not nm or len(out) >= 64:
            continue
        if m.group(2) is not None and _num_val(m.group(2)) is None:
            continue
        sm = _num_val(m.group(2))
        sc = _num_val(m.group(3)) if m.group(3) is not None else sm
        if m.group(3) is not None and sc is None:
            continue
        smf = 1.0 if sm is None else sm
        scf = smf if sc is None else sc
        if any(x["name"] == nm and x["model_strength"] == smf and x["clip_strength"] == scf for x in out):
            continue
        out.append({"name": nm, "model_strength": smf, "clip_strength": scf, "active": True, "stages": []})
    return out


def _parse_comfy_graph(graph):
    res = {"prompt": "", "negative": "", "params": {}, "loras": []}
    if not isinstance(graph, dict) or not graph:
        return res
    samplers = []
    for nid, spec in graph.items():
        if not isinstance(spec, dict):
            continue
        ct = str(spec.get("class_type") or "")
        ins = spec.get("inputs") or {}
        if "KSampler" in ct or ("positive" in ins and "model" in ins and ("steps" in ins or "cfg" in ins)):
            try:
                key = (0, int(nid))
            except Exception:
                key = (1, str(nid))
            samplers.append((key, nid, ins))
    samplers.sort(key=lambda x: x[0])
    pos_seeds, neg_seeds = [], []
    for spec in graph.values():
        ins = spec.get("inputs") if isinstance(spec, dict) else None
        if not isinstance(ins, dict):
            continue
        if isinstance(ins.get("positive"), (list, tuple)):
            pos_seeds.append(ins["positive"])
        if isinstance(ins.get("negative"), (list, tuple)):
            neg_seeds.append(ins["negative"])
    if pos_seeds or neg_seeds:
        pos_ids = _upstream(graph, [str(v[0]) for v in pos_seeds if len(v) == 2])
        neg_ids = _upstream(graph, [str(v[0]) for v in neg_seeds if len(v) == 2])
        pos_list = _cond_texts(graph, pos_seeds, neg_ids - pos_ids)
        neg_list = _cond_texts(graph, neg_seeds, (pos_ids - neg_ids) | ({str(v[0]) for v in pos_seeds} - {str(v[0]) for v in neg_seeds}))
    else:
        pos_list, neg_list = [], []
    if not pos_list:
        for nid, spec in sorted(graph.items(), key=lambda kv: str(kv[0])):
            if not isinstance(spec, dict):
                continue
            ct = str(spec.get("class_type") or "")
            if "TextEncode" not in ct and "Text" not in ct:
                continue
            ins = spec.get("inputs") or {}
            s = _as_text(ins.get("text")) or _as_text(ins.get("value"))
            meta_t = str(spec.get("_meta", {}).get("title") or "").lower() if isinstance(spec.get("_meta"), dict) else ""
            if not s:
                continue
            if "neg" in meta_t or "负面" in meta_t:
                if s not in neg_list:
                    neg_list.append(s)
            elif s not in pos_list:
                pos_list.append(s)
    res["prompt"] = "\n".join(pos_list[:8]).strip()
    res["negative"] = "\n".join(neg_list[:8]).strip()

    params = {}
    model_name = ""
    seen_m = set()
    if samplers:
        ins = samplers[0][2]
        v = _link_value(graph, ins.get("seed", ins.get("noise_seed")))
        sv = _num_val(v, integer=True)
        if sv is not None:
            params["seed"] = sv
        for k_src, k_dst, is_int in (("steps", "steps", True), ("cfg", "cfg", False), ("sampler_name", "sampler", False), ("scheduler", "scheduler", False), ("denoise", "denoise", False)):
            if k_src not in ins:
                continue
            raw = _link_value(graph, ins.get(k_src))
            if k_dst in ("sampler", "scheduler"):
                sval = str(raw or "").strip()
                if sval:
                    params[k_dst] = sval
            else:
                nval = _num_val(raw, integer=is_int)
                if nval is not None:
                    params[k_dst] = nval
        cur = ins.get("model")
        seen_m = set()
        while isinstance(cur, (list, tuple)) and len(cur) == 2 and cur[0] not in seen_m:
            seen_m.add(cur[0])
            lspec = graph.get(str(cur[0])) or {}
            lins = lspec.get("inputs") or {}
            for mk in ("unet_name", "ckpt_name", "model_name"):
                mv = lins.get(mk)
                if isinstance(mv, str) and mv.strip():
                    model_name = mv.strip()
            nxt = lins.get("model")
            if nxt is None:
                break
            cur = nxt
        cur_lat = ins.get("latent_image")
        seen_l = set()
        while isinstance(cur_lat, (list, tuple)) and len(cur_lat) == 2 and cur_lat[0] not in seen_l:
            seen_l.add(cur_lat[0])
            lspec = graph.get(str(cur_lat[0])) or {}
            lins = lspec.get("inputs") or {}
            lw = _num_val(_link_value(graph, lins.get("width")), integer=True)
            lh = _num_val(_link_value(graph, lins.get("height")), integer=True)
            if lw and lh:
                params["size"] = "%dx%d" % (lw, lh)
                break
            cur_lat = lins.get("samples") or lins.get("latent") or lins.get("latent_image")
    if not model_name:
        for spec in graph.values():
            if not isinstance(spec, dict):
                continue
            lins = spec.get("inputs") or {}
            for mk in ("unet_name", "ckpt_name"):
                mv = lins.get(mk)
                if isinstance(mv, str) and mv.strip():
                    model_name = mv.strip()
                    break
            if model_name:
                break
    if model_name:
        params["model"] = model_name
    loras = []
    ordered_samplers = _prompt_sampler_stage_order(graph)
    node_stages = {}
    chain_order = []
    seen_cn = set()
    for s_nid, label in ordered_samplers:
        s_ins = (graph.get(s_nid) or {}).get("inputs") or {}
        for cnid in reversed(_lora_model_chain_bfs(graph, s_ins.get("model"))):
            if label not in node_stages.setdefault(cnid, []):
                node_stages[cnid].append(label)
            if cnid not in seen_cn:
                seen_cn.add(cnid)
                chain_order.append(cnid)
    visit_ids = chain_order + [str(n) for n in sorted(graph.keys(), key=_node_key) if str(n) not in seen_cn]
    for ns in visit_ids:
        spec = graph.get(ns)
        if not isinstance(spec, dict):
            continue
        lins = spec.get("inputs")
        ct = str(spec.get("class_type") or "")
        if not isinstance(lins, dict) or not _node_has_lora_structure(ct, lins):
            continue
        st = sorted(node_stages.get(ns, []), key=_stage_sort_key)
        for ent in _node_lora_entries(graph, lins):
            ent["stages"] = list(st)
            _append_lora_entry(loras, ent, 64)
    if not loras and res["prompt"]:
        loras = _lora_from_tags(res["prompt"])[:64]
    res["params"] = params
    res["loras"] = loras
    return res


def _ui_node_lora_entries(u):
    out = []
    if not isinstance(u, dict) or u.get("mode") in (2, 4):
        return out
    ut = str(u.get("type") or "")
    wv = _unwrap_widget_val(u.get("widgets_values"))
    if isinstance(wv, dict):
        wv = list(wv.values())
    if not isinstance(wv, list):
        return out

    def _add(nm, sm, sc, active=True):
        ent = {
            "name": nm.strip() if isinstance(nm, str) else "",
            "model_strength": 1.0 if _num_val(sm) is None else _num_val(sm),
            "clip_strength": (1.0 if _num_val(sm) is None else _num_val(sm)) if _num_val(sc) is None else _num_val(sc),
            "active": bool(active),
            "stages": [],
        }
        _append_lora_entry(out, ent, 64)

    def _from_item(x):
        if not isinstance(x, dict):
            return
        nm = next((x[k] for k in ("name", "lora_name", "lora", "filename") if isinstance(x.get(k), str) and x.get(k).strip()), None)
        sm = next((x[k] for k in ("strength_model", "strength", "model_strength", "weight", "str") if x.get(k) is not None), None)
        sc = next((x[k] for k in ("strength_clip", "strengthTwo", "clip_strength", "clipStrength", "clip_weight") if x.get(k) is not None), None)
        _add(nm, sm, sc, not _lora_slot_disabled(None, x))

    for x in wv:
        if isinstance(x, list) and x and all(isinstance(i, dict) for i in x):
            for item in x:
                _from_item(item)
        elif isinstance(x, dict) and ("lora" in x or "lora_name" in x or ("name" in x and any(k in x for k in ("strength", "model_strength", "strength_model", "str")))):
            _from_item(x)
    norm = ut.lower().replace(" ", "").replace("_", "")
    if not out and "loraloader" in norm and "loramanager" not in norm and wv and isinstance(wv[0], str):
        nums = [x for x in wv[1:] if isinstance(x, (int, float)) and not isinstance(x, bool)]
        sm = nums[0] if nums else 1.0
        sc = nums[1] if len(nums) > 1 else sm
        _add(wv[0], sm, sc, True)
    if not out:
        for x in wv:
            if isinstance(x, str) and "<lora:" in x:
                for ent in _lora_from_tags(x):
                    _append_lora_entry(out, ent, 64)
    return out


def _parse_ui_workflow(wf):
    res = {"prompt": "", "negative": "", "params": {}, "loras": []}
    nodes = wf.get("nodes") if isinstance(wf, dict) else None
    if not isinstance(nodes, list) or not nodes:
        return res
    by_id = {}
    for n in nodes:
        if isinstance(n, dict) and n.get("id") is not None:
            by_id[str(n["id"])] = n
    link_map = {}
    for lk in wf.get("links") or []:
        if isinstance(lk, (list, tuple)) and len(lk) >= 5:
            link_map[lk[0]] = (str(lk[1]), lk[2], str(lk[3]), lk[4])
        elif isinstance(lk, dict) and lk.get("id") is not None:
            link_map[lk["id"]] = (str(lk.get("origin_id")), lk.get("origin_slot"), str(lk.get("target_id")), lk.get("target_slot"))

    def upstream_nodes(start_nid):
        found = []
        seen = set()
        q = [str(start_nid)]
        while q:
            cur = q.pop(0)
            if cur in seen:
                continue
            seen.add(cur)
            n = by_id.get(cur)
            if not n:
                continue
            found.append(n)
            for inp in n.get("inputs") or []:
                if isinstance(inp, dict) and inp.get("link") in link_map:
                    src = link_map[inp["link"]][0]
                    if src not in seen:
                        q.append(src)
        return found

    pos_txt, neg_txt = [], []
    params = {}
    model_name = ""
    loras = []
    samplers = [n for n in nodes if isinstance(n, dict) and n.get("mode") not in (2, 4) and "sampler" in str(n.get("type") or "").lower() and "select" not in str(n.get("type") or "").lower()]
    def _up_ids_of(n):
        out_s = set()
        q = []
        for inp in n.get("inputs") or []:
            if isinstance(inp, dict) and inp.get("link") in link_map:
                q.append(link_map[inp["link"]][0])
        while q:
            cur = q.pop(0)
            if cur in out_s or cur not in by_id:
                continue
            out_s.add(cur)
            for inp2 in by_id[cur].get("inputs") or []:
                if isinstance(inp2, dict) and inp2.get("link") in link_map:
                    up = link_map[inp2["link"]][0]
                    if up not in out_s:
                        q.append(up)
        return out_s

    samplers.sort(key=lambda n: (len([o for o in samplers if o is not n and str(o.get("id")) in _up_ids_of(n)]), _node_key(n.get("id"))))
    if samplers:
        s = samplers[0]
        for inp in s.get("inputs") or []:
            if not isinstance(inp, dict) or inp.get("link") not in link_map:
                continue
            nm = str(inp.get("name") or "")
            ups = upstream_nodes(link_map[inp["link"]][0])
            if nm == "positive":
                pos_txt = [str((u.get("widgets_values") or [""])[0]) for u in ups if "TextEncode" in str(u.get("type") or "") and (u.get("widgets_values") or [""])[0]]
            elif nm == "negative":
                neg_txt = [str((u.get("widgets_values") or [""])[0]) for u in ups if "TextEncode" in str(u.get("type") or "") and (u.get("widgets_values") or [""])[0]]
            elif nm == "model":
                for u in ups:
                    ut = str(u.get("type") or "")
                    wv = u.get("widgets_values") or []
                    if isinstance(wv, dict):
                        wv = list(wv.values())
                    if ("CheckpointLoader" in ut or "UNETLoader" in ut or "ModelLoader" in ut) and wv:
                        for x in wv:
                            if isinstance(x, str) and x.strip():
                                model_name = x.strip()
                                break
        wv = s.get("widgets_values") or []
        idx = 0
        seed_v = wv[idx] if len(wv) > idx else None
        if isinstance(seed_v, (int, float)) and not isinstance(seed_v, bool):
            params["seed"] = int(seed_v)
            idx += 1
            if len(wv) > idx and isinstance(wv[idx], str) and wv[idx] in ("fixed", "increment", "decrement", "randomize"):
                idx += 1
        keys_seq = [("steps", True), ("cfg", False), ("sampler", False), ("scheduler", False), ("denoise", False)]
        for k, is_int in keys_seq:
            if len(wv) <= idx:
                break
            val = wv[idx]
            idx += 1
            if k in ("sampler", "scheduler"):
                if isinstance(val, str) and val.strip():
                    params[k] = val.strip()
            else:
                nv = _num_val(val, integer=is_int)
                if nv is not None:
                    params[k] = nv
    if not pos_txt:
        for n in nodes:
            if not isinstance(n, dict) or "TextEncode" not in str(n.get("type") or ""):
                continue
            wv = n.get("widgets_values") or []
            txt = str(wv[0]).strip() if wv and isinstance(wv[0], str) else ""
            if not txt:
                continue
            props = n.get("properties") or {}
            title = (str(n.get("title") or "") + " " + str(props.get("Node name for S&R") or "")).lower()
            if "negative" in title or "负面" in title or (props and "neg" in title):
                if txt not in neg_txt:
                    neg_txt.append(txt)
            elif txt not in pos_txt:
                pos_txt.append(txt)
    if not model_name:
        for n in nodes:
            if not isinstance(n, dict):
                continue
            ut = str(n.get("type") or "")
            if "CheckpointLoader" in ut or "UNETLoader" in ut:
                for x in (n.get("widgets_values") or []):
                    if isinstance(x, str) and x.strip():
                        model_name = x.strip()
                        break
            if model_name:
                break
    ui_stages_map = {}
    ui_chain_order = []
    seen_u = set()
    for idx, sn in enumerate(samplers):
        label = _stage_label(idx)
        m_up = []
        for inp in sn.get("inputs") or []:
            if isinstance(inp, dict) and inp.get("link") in link_map and str(inp.get("name") or "") == "model":
                m_up = [str(u["id"]) for u in upstream_nodes(link_map[inp["link"]][0])]
                break
        for uid_s in reversed(m_up):
            if label not in ui_stages_map.setdefault(uid_s, []):
                ui_stages_map[uid_s].append(label)
            if uid_s not in seen_u:
                seen_u.add(uid_s)
                ui_chain_order.append(uid_s)
    ui_all_order = ui_chain_order + [str(n.get("id")) for n in sorted(nodes, key=lambda x: _node_key(x.get("id"))) if isinstance(n, dict) and str(n.get("id")) not in seen_u]
    for uid_s in ui_all_order:
        n = by_id.get(uid_s)
        if not isinstance(n, dict):
            continue
        st = sorted(ui_stages_map.get(uid_s, []), key=_stage_sort_key)
        for ent in _ui_node_lora_entries(n):
            ent["stages"] = list(st)
            _append_lora_entry(loras, ent, 64)
    for n in nodes:
        if isinstance(n, dict) and "Empty" in str(n.get("type") or "") and "Latent" in str(n.get("type") or ""):
            wv = n.get("widgets_values") or []
            if len(wv) >= 2 and _num_val(wv[0], True) and _num_val(wv[1], True):
                params["size"] = "%dx%d" % (_num_val(wv[0], True), _num_val(wv[1], True))
                break
    if model_name:
        params["model"] = model_name
    res["prompt"] = "\n".join(pos_txt[:8]).strip()
    res["negative"] = "\n".join(neg_txt[:8]).strip()
    res["params"] = params
    res["loras"] = loras[:64]
    return res


def _split_param_pairs(s):
    parts, buf, depth, in_q = [], [], 0, False
    for ch in str(s or ""):
        if ch == '"':
            in_q = not in_q
        if not in_q:
            if ch in "([{":
                depth += 1
            elif ch in ")]}":
                depth = max(0, depth - 1)
            elif ch == "," and depth == 0:
                parts.append("".join(buf).strip())
                buf = []
                continue
        buf.append(ch)
    if buf:
        parts.append("".join(buf).strip())
    return parts


def _parse_a1111(text):
    res = {"prompt": "", "negative": "", "params": {}, "loras": []}
    txt = str(text or "").strip()
    if not txt:
        return res
    lines = txt.splitlines()
    step_idx = None
    for i, ln in enumerate(lines):
        if ln.startswith("Steps:"):
            step_idx = i
    if step_idx is None and not re.search(r"\bSteps\s*:", txt):
        return res
    body = "\n".join(lines[:step_idx]) if step_idx is not None else txt
    tail = lines[step_idx] if step_idx is not None else ""
    m_neg = re.search(r"(?:^|\n)\s*Negative prompt:\s*", body)
    if m_neg:
        pos_part = body[:m_neg.start()].strip()
        neg_part = body[m_neg.end():].strip()
    else:
        pos_part = body.strip()
        neg_part = ""
    params = {}
    kv = {}
    for part in _split_param_pairs(tail):
        if ":" in part:
            k, v = part.split(":", 1)
            kv[k.strip().lower()] = v.strip()
    if "steps" in kv and _num_val(kv["steps"], True) is not None:
        params["steps"] = _num_val(kv["steps"], True)
    if "cfg scale" in kv and _num_val(kv["cfg scale"]) is not None:
        params["cfg"] = _num_val(kv["cfg scale"])
    if "sampler" in kv and kv["sampler"]:
        params["sampler"] = kv["sampler"]
    for sk in ("schedule type", "scheduler"):
        if sk in kv and kv[sk]:
            params["scheduler"] = kv[sk]
    if "seed" in kv and _num_val(kv["seed"], True) is not None:
        params["seed"] = _num_val(kv["seed"], True)
    if "size" in kv:
        ms = re.match(r"\s*(\d+)\s*x\s*(\d+)", kv["size"])
        if ms:
            params["size"] = "%sx%s" % (ms.group(1), ms.group(2))
    if "model" in kv and kv["model"]:
        params["model"] = kv["model"].strip()
    if "denoising strength" in kv and _num_val(kv["denoising strength"]) is not None:
        params["denoise"] = _num_val(kv["denoising strength"])
    res["prompt"] = pos_part
    res["negative"] = neg_part
    res["params"] = params
    loras = _lora_from_tags(pos_part)
    if not loras and "lora" in kv:
        loras = _lora_from_tags(kv["lora"])
        if not loras:
            for item in kv["lora"].split(","):
                part = item.strip()
                if not part:
                    continue
                nm = part
                wt = 1.0
                if ":" in part:
                    a, b = part.rsplit(":", 1)
                    nv = _num_val(b)
                    if nv is not None:
                        nm, wt = a.strip(), nv
                if nm:
                    loras.append({"name": nm, "model_strength": wt, "clip_strength": wt, "active": True, "stages": []})
    res["loras"] = loras[:64]
    return res


def _merge_meta(dst, src):
    for k in ("prompt", "negative"):
        if not dst.get(k) and src.get(k):
            dst[k] = src[k]
    for k, v in (src.get("params") or {}).items():
        if v is not None and str(v) != "" and not dst["params"].get(k):
            dst["params"][k] = v
    if not dst["loras"] and src.get("loras"):
        dst["loras"] = list(src["loras"])


def _extract_info_from_bytes_or_path(source):
    info = {}
    exif_texts = []
    with Image.open(source) as im:
        for k, v in (im.info or {}).items():
            if isinstance(v, (bytes, bytearray)):
                try:
                    info[str(k)] = v.decode("utf-8")
                except Exception:
                    continue
            else:
                info[str(k)] = v
        try:
            ex = im.getexif()
            for tag, val in ex.items():
                if tag in (270, 37510):
                    if isinstance(val, bytes):
                        for enc in ("utf-8", "utf-16le", "gbk"):
                            try:
                                s = val.decode(enc).replace("\x00", "").strip()
                                if s:
                                    exif_texts.append(s)
                                    break
                            except Exception:
                                continue
                    elif val:
                        exif_texts.append(str(val).strip())
        except Exception:
            pass
    if isinstance(source, (str, Path)):
        side = Path(str(source) + ".meta.json")
        if side.is_file():
            try:
                s = json.loads(side.read_text(encoding="utf-8"))
                if isinstance(s, dict):
                    for k, v in s.items():
                        info.setdefault(str(k), v)
            except Exception:
                pass
    return info, exif_texts


def parse_image_metadata(source):
    out = {"has_meta": False, "source_type": "unknown", "prompt": "", "negative": "", "params": {}, "loras": [], "has_workflow": False}
    wf = None
    api_prompt = None
    try:
        info, exif_texts = _extract_info_from_bytes_or_path(source)
    except Exception:
        return out
    lower_map = {str(k).lower(): v for k, v in info.items()}
    wf = _coerce_json(lower_map.get("workflow"))
    api_prompt = _coerce_json(lower_map.get("prompt"))
    acc = {"prompt": "", "negative": "", "params": {}, "loras": []}
    found_api = False
    api_locked = False
    if api_prompt and any(isinstance(v, dict) and "class_type" in v for v in api_prompt.values()):
        r1 = _parse_comfy_graph(api_prompt)
        acc["prompt"] = r1["prompt"]
        acc["negative"] = r1["negative"]
        _merge_meta(acc, r1)
        found_api = True
        api_locked = True
    param_text = lower_map.get("parameters")
    if isinstance(param_text, str) and param_text.strip():
        r2 = _parse_a1111(param_text)
        if r2["prompt"] or r2["params"]:
            _merge_meta(acc, r2)
            if not api_locked:
                acc["prompt"] = acc["prompt"] or r2["prompt"]
                acc["negative"] = acc["negative"] or r2["negative"]
                found_api = True
            if not api_locked and not out["prompt"]:
                out["source_type"] = "a1111"
    for t in exif_texts:
        if "Steps:" in t and not api_locked:
            r3 = _parse_a1111(t)
            _merge_meta(acc, r3)
            found_api = True
    if wf and isinstance(wf.get("nodes"), list):
        r4 = _parse_ui_workflow(wf)
        if api_locked:
            for k, v in (r4.get("params") or {}).items():
                if v is not None and str(v) != "" and not acc["params"].get(k):
                    acc["params"][k] = v
            if not acc["loras"] and r4.get("loras"):
                acc["loras"] = list(r4["loras"])
        else:
            _merge_meta(acc, r4)
        out["has_workflow"] = True
    out["prompt"] = acc["prompt"]
    out["negative"] = acc["negative"]
    out["params"] = _json_safe(acc["params"])
    out["loras"] = _json_safe(acc["loras"])
    if out["prompt"] or out["negative"] or out["params"] or out["loras"] or out["has_workflow"]:
        out["has_meta"] = True
    if out["source_type"] == "unknown":
        if api_prompt is not None:
            out["source_type"] = "comfy"
        elif wf is not None:
            out["source_type"] = "comfy"
        elif found_api:
            out["source_type"] = "a1111"
    out["_workflow"] = _json_safe(wf) if isinstance(wf, dict) else None
    out["_api_prompt"] = _json_safe(api_prompt) if isinstance(api_prompt, dict) else None
    return out


def _model_from_info(info):
    raw = _coerce_json((info or {}).get("prompt"))
    if isinstance(raw, dict):
        for spec in raw.values():
            if not isinstance(spec, dict):
                continue
            ins = spec.get("inputs") or {}
            for key in ("unet_name", "ckpt_name", "model_name"):
                val = ins.get(key)
                if isinstance(val, str) and val.strip():
                    return val.strip()
    return ""


def _clean_lora_list(loras):
    if not isinstance(loras, list):
        return []
    clean = []
    for it in (loras or [])[:64]:
        if not isinstance(it, dict):
            continue
        nm = str(it.get("name") or "").strip()[:300]
        if not nm:
            continue
        sm = _num_val(it.get("model_strength"))
        sc = _num_val(it.get("clip_strength"))
        act_raw = it.get("active", True)
        act = act_raw if isinstance(act_raw, bool) else str(act_raw).strip().lower() not in ("false", "0", "off", "no", "关", "")
        raw_st = it.get("stages") if isinstance(it.get("stages"), list) else ([it.get("stage")] if it.get("stage") else [])
        st = []
        for s in raw_st:
            sv = str(s or "").strip()[:8]
            if sv and sv not in st:
                st.append(sv)
        st.sort(key=_stage_sort_key)
        clean.append({"name": nm, "model_strength": 1.0 if sm is None else sm, "clip_strength": (1.0 if sm is None else sm) if sc is None else sc, "active": bool(act), "stages": st})
    return clean


def _apply_params_to_row(row, params):
    p = dict(row.get("params") or {})
    for k in ("model", "size"):
        v = str(params.get(k) or "").strip()
        if v:
            p[k] = v
    for k in ("seed", "steps", "cfg", "sampler", "scheduler", "denoise"):
        if k not in params or params.get(k) is None or str(params.get(k)).strip() == "":
            continue
        raw = params.get(k)
        if k == "seed":
            nv = _num_val(raw, integer=True)
            if nv is not None:
                p[k] = nv
                row["seed"] = str(nv)
        elif k == "steps":
            nv = _num_val(raw, integer=True)
            if nv is not None:
                p[k] = nv
        elif k in ("cfg", "denoise"):
            nv = _num_val(raw)
            if nv is not None:
                p[k] = nv
        else:
            sv = str(raw).strip()[:120]
            if sv:
                p[k] = sv
    row["params"] = p


def add_upload(data_bytes, prompt, filename="", source="手动", badge="", negative="", extra_params=None, loras=None, nsfw=None):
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
            "prompt": str(prompt or "").strip(),
            "negative": str(negative or "").strip(),
            "seed": "",
            "source": str(source or "手动"),
            "rarity": "",
            "created": _now(),
            "star": False,
            "staged": False,
            "nsfw": bool(nsfw) if nsfw is not None else False,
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
            meta = parse_image_metadata(target)
            if not row["prompt"] and meta["prompt"]:
                row["prompt"] = meta["prompt"]
            if not row["negative"] and meta["negative"]:
                row["negative"] = meta["negative"]
            _apply_params_to_row(row, meta["params"])
            if isinstance(extra_params, dict):
                _apply_params_to_row(row, extra_params)
            clean_loras = _clean_lora_list(loras) if loras is not None else _clean_lora_list(meta["loras"])
            if clean_loras or loras is not None:
                row["params"]["lora_details"] = clean_loras
                row["params"]["loras"] = ", ".join(x["name"] for x in clean_loras)
            if meta.get("_workflow") or meta.get("_api_prompt"):
                side = {"workflow": meta.get("_workflow"), "prompt": meta.get("_api_prompt")}
                (target.parent / (target.name + ".meta.json")).write_text(
                    json.dumps({k: v for k, v in side.items() if v is not None}, ensure_ascii=False, allow_nan=False), encoding="utf-8"
                )
            if not row["badge"] and not meta["params"].get("model"):
                row["badge"] = _clean_badge(get_settings().get("manual_default_badge") or "")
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
        if nsfw is None and get_settings()["auto_nsfw_detect"]:
            _schedule_auto_nsfw(row["id"])
        return _public(row)


def toggle_star(item_id, star):
    item_id = str(item_id or "")
    with _save_lock:
        with _CACHE_LOCK:
            data, row = _cow_row_locked(item_id, False)
        if row is not None:
            row["star"] = bool(star)
            _write(data)
            return _public(row)
        with _CACHE_LOCK:
            tdata, trow = _cow_row_locked(item_id, True)
        if trow is not None:
            trow["star"] = bool(star)
            _write_trash(tdata)
            return _public(trow)
    raise KeyError(item_id)


def remove_items(item_ids, mode="keep", respect_trash_setting=True):
    ids = []
    seen = set()
    for x in item_ids or []:
        s = str(x or "")
        if s and s not in seen:
            seen.add(s)
            ids.append(s)
    purge = mode == "purge"
    with _save_lock:
        st = get_settings()
        use_trash = bool(st["use_trash"]) if (respect_trash_setting and not purge) else False
        data = _read()
        tdata = _read_trash()
        titems_old = list(tdata.get("items", []))
        want = set(ids)
        moving = [r for r in data.get("items", []) if r.get("id") in want]
        keep = [r for r in data.get("items", []) if r.get("id") not in want]
        titems_new = list(titems_old)
        if purge:
            main_ids = {r.get("id") for r in moving}
            moving += [r for r in titems_old if r.get("id") in want and r.get("id") not in main_ids]
            titems_new = [r for r in titems_old if r.get("id") not in want]
            tdata["items"] = titems_new
        if not moving:
            raise KeyError(ids[0] if ids else "")
        moved_ids = [r.get("id") for r in moving]
        data["items"] = keep
        if not purge and use_trash:
            now_ts = time.time()
            for row in moving:
                row["trashed_ts"] = now_ts
            tdata["items"] = moving[::-1] + titems_old
            _write_trash(tdata)
            try:
                _write(data)
            except Exception:
                tdata["items"] = titems_old
                try:
                    _write_trash(tdata)
                except Exception:
                    pass
                raise
            return {"removed": moved_ids[0] if len(moved_ids) == 1 else len(moved_ids), "ids": moved_ids,
                    "count": len(moved_ids), "purged": False, "trashed": True, "moved": len(moved_ids)}
        t_changed = bool(purge and len(titems_new) != len(titems_old))
        if t_changed:
            _write_trash(tdata)
        try:
            _write(data)
        except Exception:
            if t_changed:
                tdata["items"] = titems_old
                try:
                    _write_trash(tdata)
                except Exception:
                    pass
            raise
        all_other = keep + titems_new
        unlink_library_files(moving, all_other)
        out_deleted = 0
        if purge:
            keep_out = set()
            out_root = Path(folder_paths.get_output_directory()).resolve()
            for r in all_other:
                for ent in _row_images(r):
                    if str(ent.get("type") or "output").lower() == "output" and ent.get("filename"):
                        p = _output_path(ent.get("filename"), ent.get("subfolder"), "output")
                        if p:
                            keep_out.add(p.resolve())
            targets = set()
            for r in moving:
                for ent in _row_images(r):
                    if str(ent.get("type") or "output").lower() == "output" and ent.get("filename"):
                        p = _output_path(ent.get("filename"), ent.get("subfolder"), "output")
                        if p:
                            targets.add(p.resolve())
            for r in moving:
                loc = _locate(r)
                if loc:
                    targets.add(loc.resolve())
            for p in targets:
                try:
                    if p.is_relative_to(out_root) and p not in keep_out and p.is_file():
                        p.unlink()
                        out_deleted += 1
                except OSError:
                    pass
        return {"removed": moved_ids[0] if len(moved_ids) == 1 else len(moved_ids), "ids": moved_ids,
                "count": len(moved_ids), "purged": bool(purge and out_deleted), "trashed": False,
                "purged_count": len(moving), "library_deleted": True, "output_deleted": out_deleted}


def remove_item(item_id, purge=False):
    return remove_items([item_id], mode="purge" if purge else "keep", respect_trash_setting=not purge)


def export_text(only_star=False):
    data = _read_cached()
    lines = []
    for row in data.get("items", []):
        if only_star and not row.get("star"):
            continue
        lines.append(str(row.get("prompt", "")).replace("\n", " ").strip())
    return "\n".join(line for line in lines if line)


routes = PromptServer.instance.routes


def _data_err_resp(exc):
    return web.json_response({"error": str(exc)[:240], "code": getattr(exc, "code", "index_broken")}, status=409)


@routes.get("/luori/k2/gallery")
async def gallery_list(request):
    try:
        return web.json_response(list_payload(), headers={"Cache-Control": "no-store"})
    except GalleryDataError as exc:
        return _data_err_resp(exc)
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
        row = await asyncio.to_thread(
            add_item,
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
        return web.json_response({"item": row, "total": len(_read_cached().get("items", []))}, status=201)
    except OverflowError:
        return web.json_response({"error": "full", "limit": get_settings()["limit"]}, status=409)
    except GalleryDataError as exc:
        return _data_err_resp(exc)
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
        negative = ""
        nsfw_flag = None
        extra_params = None
        loras = None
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
            elif part.name == "negative":
                negative = (await part.read()).decode("utf-8", "replace")
            elif part.name == "badge":
                badge = (await part.read()).decode("utf-8", "replace")
            elif part.name == "nsfw":
                raw_nsfw = (await part.read()).decode("utf-8", "replace").strip().lower()
                nsfw_flag = raw_nsfw in ("1", "true", "on", "yes")
            elif part.name == "params_json":
                raw_p = (await part.read()).decode("utf-8", "replace")
                obj = _coerce_json(raw_p)
                if obj is not None:
                    extra_params = obj
            elif part.name == "loras_json":
                raw_l = (await part.read()).decode("utf-8", "replace")
                try:
                    arr = json.loads(raw_l)
                    if isinstance(arr, list):
                        loras = arr
                except Exception:
                    pass
        if payload is None:
            return web.json_response({"error": "image_required"}, status=400)
        row = await asyncio.to_thread(add_upload, payload, text, name, badge=badge, negative=negative, extra_params=extra_params, loras=loras, nsfw=nsfw_flag)
        return web.json_response({"item": row, "total": len(_read_cached().get("items", []))}, status=201)
    except OverflowError as exc:
        if str(exc) == "full":
            return web.json_response({"error": "full", "limit": get_settings()["limit"]}, status=409)
        return web.json_response({"error": "too_large"}, status=413)
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except GalleryDataError as exc:
        return _data_err_resp(exc)
    except Exception as exc:
        return web.json_response({"error": str(exc)[:120]}, status=500)


@routes.post("/luori/k2/gallery/star")
async def gallery_star(request):
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad_request"}, status=400)
    try:
        row = await asyncio.to_thread(toggle_star, str(body.get("id", "")), bool(body.get("star")))
        return web.json_response({"item": row})
    except KeyError:
        return web.json_response({"error": "not_found"}, status=404)
    except GalleryDataError as exc:
        return _data_err_resp(exc)


@routes.delete("/luori/k2/gallery/{item_id}")
async def gallery_delete(request):
    item_id = request.match_info.get("item_id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", item_id or ""):
        return web.json_response({"error": "bad_id"}, status=400)
    purge = request.query.get("mode", "keep") == "purge"
    try:
        return web.json_response(await asyncio.to_thread(remove_item, item_id, purge))
    except KeyError:
        return web.json_response({"error": "not_found"}, status=404)
    except GalleryDataError as exc:
        return _data_err_resp(exc)


@routes.post("/luori/k2/gallery/delete_batch")
async def gallery_delete_batch(request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        return web.json_response({"error": "bad_request"}, status=400)
    ids = [str(x) for x in (body.get("ids") or []) if re.fullmatch(r"[A-Za-z0-9_-]{1,80}", str(x or ""))]
    if not ids:
        return web.json_response({"removed": 0, "count": 0, "trashed": False, "purged": False})
    try:
        return web.json_response(await asyncio.to_thread(remove_items, ids, mode=str(body.get("mode") or "keep")))
    except KeyError:
        return web.json_response({"removed": 0, "count": 0, "trashed": False, "purged": False})
    except GalleryDataError as exc:
        return _data_err_resp(exc)


@routes.get("/luori/k2/gallery/thumb/{item_id}")
async def gallery_thumb(request):
    item_id = request.match_info.get("item_id", "")
    try:
        row, _ = find_row_fast(item_id)
    except GalleryDataError as exc:
        return _data_err_resp(exc)
    if row is not None:
        tname = row.get("thumb") or ""
        if not tname:
            imgs = _row_images(row)
            tname = (imgs[0].get("thumb") if imgs else "") or ""
        if tname:
            target = (THUMBS / str(tname)).resolve()
            if target.is_relative_to(THUMBS.resolve()) and target.is_file():
                return web.FileResponse(target, headers={"Cache-Control": "private, max-age=86400"})
    raise web.HTTPNotFound()


@routes.get("/luori/k2/gallery/image/{item_id}")
async def gallery_image(request):
    item_id = request.match_info.get("item_id", "")
    try:
        row, _ = find_row_fast(item_id)
    except GalleryDataError as exc:
        return _data_err_resp(exc)
    if row is not None:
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
