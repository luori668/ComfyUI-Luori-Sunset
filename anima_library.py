# -*- coding: utf-8 -*-
import json
import os
import threading
import time

from .yao_library import sanitize

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "anima")
LIB_ORDER = ["乾·竖图719", "坤·横图200", "震·海报525", "巽·横图251", "坎·横图455", "离·横图1000", "艮·横图1000", "兑·横图1000"]
LIB_ALIASES = {
    "竖图719": "乾·竖图719",
    "横图200": "坤·横图200",
    "海报525": "震·海报525",
    "横图251": "巽·横图251",
    "横图455": "坎·横图455",
    "横图甲": "离·横图1000",
    "横图乙": "艮·横图1000",
    "横图丙": "兑·横图1000",
    "横图1000-1": "离·横图1000",
    "横图1000-2": "艮·横图1000",
    "横图1000-3": "兑·横图1000",
}


def resolve_lib(lib):
    return LIB_ALIASES.get(lib, lib)


class AnimaLibrary:
    def __init__(self):
        self._lock = threading.Lock()
        self._snap = None
        self._facets_cache = None
        self._warned_stamp = None

    def _stamps(self):
        try:
            mp = os.path.join(DATA_DIR, "meta.json")
            pp = os.path.join(DATA_DIR, "prompts.jsonl")
            return (
                os.path.getmtime(mp), os.path.getsize(mp),
                os.path.getmtime(pp), os.path.getsize(pp),
            )
        except OSError:
            return None

    def _load_locked(self, force=False):
        stamp = self._stamps()
        if not force and self._snap is not None and stamp is not None and stamp == self._snap[3]:
            return
        meta_path = os.path.join(DATA_DIR, "meta.json")
        prompt_path = os.path.join(DATA_DIR, "prompts.jsonl")
        last_err = None
        for attempt in range(6):
            stamp = self._stamps()
            try:
                if not os.path.isfile(meta_path) or not os.path.isfile(prompt_path):
                    raise RuntimeError(f"ANIMA 提示词库缺少数据文件：{DATA_DIR}")
                with open(meta_path, encoding="utf-8") as f:
                    meta = json.load(f)
                prompts = []
                with open(prompt_path, encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if line:
                            obj = json.loads(line)
                            prompts.append(obj["p"])
                if not isinstance(meta, list) or len(prompts) != len(meta):
                    raise RuntimeError("ANIMA 库 meta.json 与 prompts.jsonl 条数不一致")
                if self._stamps() != stamp:
                    raise RuntimeError("数据文件在读取过程中发生变化")
                lower = [p.lower() for p in prompts]
                self._snap = (meta, prompts, lower, stamp)
                self._facets_cache = None
                return
            except (OSError, ValueError, KeyError, TypeError, RuntimeError) as e:
                last_err = e
                time.sleep(0.03 * (attempt + 1))
        if self._snap is not None:
            if stamp != self._warned_stamp:
                self._warned_stamp = stamp
                print(f"[落日-ANIMA灵感库] 数据文件更新尚未就绪，暂沿用上一次有效快照：{last_err}")
            return
        raise RuntimeError(f"ANIMA 提示词库加载失败：{last_err}")

    def _get(self):
        with self._lock:
            self._load_locked()
            return self._snap

    def snapshot(self):
        return self._get()

    def reload(self):
        with self._lock:
            self._load_locked(force=True)
            return len(self._snap[0])

    @property
    def total(self):
        return len(self._get()[0])

    def facets(self):
        self._get()
        with self._lock:
            if self._facets_cache is None:
                libs = []
                tags = []
                tag_counts = {}
                lib_counts = {}
                lib_tag_counts = {}
                for m in self._snap[0]:
                    lb = m["lib"]
                    if lb not in libs:
                        libs.append(lb)
                    lib_counts[lb] = lib_counts.get(lb, 0) + 1
                    lc = lib_tag_counts.setdefault(lb, {})
                    for t in m.get("tags", []):
                        if t not in tags:
                            tags.append(t)
                        tag_counts[t] = tag_counts.get(t, 0) + 1
                        lc[t] = lc.get(t, 0) + 1
                libs.sort(key=lambda x: LIB_ORDER.index(x) if x in LIB_ORDER else 99)
                tags.sort(key=lambda t: (-tag_counts.get(t, 0), t))
                self._facets_cache = {
                    "libs": libs,
                    "tags": tags,
                    "lib_counts": lib_counts,
                    "tag_counts": tag_counts,
                    "lib_tag_counts": lib_tag_counts,
                    "total": len(self._snap[0]),
                }
            c = self._facets_cache
            return {
                "libs": list(c["libs"]),
                "tags": list(c["tags"]),
                "lib_counts": dict(c["lib_counts"]),
                "tag_counts": dict(c["tag_counts"]),
                "lib_tag_counts": {k: dict(v) for k, v in c["lib_tag_counts"].items()},
                "total": c["total"],
            }

    def query(self, lib="全部", tag="全部", q="", snap=None):
        lib = resolve_lib(lib)
        meta, _, lower = (snap or self._get())[:3]
        q = (q or "").strip().lower()
        out = []
        for k, m in enumerate(meta):
            if lib and lib != "全部" and m["lib"] != lib:
                continue
            if tag and tag != "全部" and tag not in m.get("tags", ()):
                continue
            if q and q not in lower[k]:
                continue
            out.append(k)
        return out

    def meta(self, k, snap=None):
        meta = (snap or self._get())[0]
        return meta[k]

    def prompt(self, k, clean=False, snap=None):
        prompts = (snap or self._get())[1]
        p = prompts[k]
        if not clean:
            return p
        c = sanitize(p)
        return c if c.strip() else p

    def thumb_path(self, k):
        meta = self._get()[0]
        return os.path.join(DATA_DIR, "thumbs", f"{meta[k]['i']:05d}.webp")


LIB = AnimaLibrary()
