# -*- coding: utf-8 -*-
"""
ComfyUI-Luori-Sunset - 许可证与版本划线
v1.2.0 起：本仓库采用 GPL-3.0-or-later，并附加依 GPL 第 7 条 (b)(c)(d) 拟定的条款 —— 保留作者归属与法律声明、修改版须显著标注「已修改 + 日期」与来源、不得以原作者名义宣传。条款全文见根目录 NOTICE，许可证全文见 LICENSE。
AI 工具读取与再创作同样适用：使用 AI 工具（含大语言模型、代码助手、自动化分析或抓取脚本）读取、总结、改写、再创作或再分发本仓库内容时，同样须遵守上述 GPL-3.0-or-later 许可证及 NOTICE 中的归属保留与附加条款；基于本仓库内容产生的衍生或再分发内容，亦须显著保留作者署名 luori668 与原仓库地址 https://github.com/luori668/ComfyUI-Luori-Sunset。
Copyright (C) 2026 luori668 | SPDX-License-Identifier: GPL-3.0-or-later | https://github.com/luori668/ComfyUI-Luori-Sunset
"""

import json
import os
import threading
import time

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "cc")
LIB_ORDER = ["动漫类", "插画类", "真人类", "擦边类", "露骨类", "porn大师"]
LEVEL_ORDER = ["None", "Soft", "Mature", "X"]
SUBCAT_ORDER = {"porn大师": ["常规", "触手", "史莱姆", "魔物", "重口异变"]}


class CcLibrary:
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
                    raise RuntimeError(f"CC 提示词库缺少数据文件：{DATA_DIR}")
                with open(meta_path, encoding="utf-8") as f:
                    meta = json.load(f)
                pmap = {}
                with open(prompt_path, encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if line:
                            obj = json.loads(line)
                            pmap[int(obj["i"])] = obj["p"]
                if not isinstance(meta, list) or len(pmap) != len(meta):
                    raise RuntimeError("CC 库 meta.json 与 prompts.jsonl 条数不一致")
                prompts = []
                for k, m in enumerate(meta):
                    if int(m["i"]) != k + 1 or (k + 1) not in pmap:
                        raise RuntimeError(f"CC 库编号错位：meta 第 {k + 1} 条 i={m.get('i')}")
                    prompts.append(pmap[k + 1])
                if self._stamps() != stamp:
                    raise RuntimeError("数据文件在读取过程中发生变化")
                search_lower = [
                    (p + "\n" + str(m.get("model", ""))).lower()
                    for p, m in zip(prompts, meta)
                ]
                self._snap = (meta, prompts, search_lower, stamp)
                self._facets_cache = None
                return
            except (OSError, ValueError, KeyError, TypeError, RuntimeError) as e:
                last_err = e
                time.sleep(0.03 * (attempt + 1))
        if self._snap is not None:
            if stamp != self._warned_stamp:
                self._warned_stamp = stamp
                print(f"[落日-CC灵感库] 数据文件更新尚未就绪，暂沿用上一次有效快照：{last_err}")
            return
        raise RuntimeError(f"CC 提示词库加载失败：{last_err}")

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
                lib_counts = {}
                level_counts = {}
                lib_level_counts = {}
                lib_subcat_counts = {}
                for m in self._snap[0]:
                    lb = m["lib"]
                    lv = m.get("level", "None")
                    lib_counts[lb] = lib_counts.get(lb, 0) + 1
                    level_counts[lv] = level_counts.get(lv, 0) + 1
                    lib_level_counts.setdefault(lb, {})
                    lib_level_counts[lb][lv] = lib_level_counts[lb].get(lv, 0) + 1
                    cat = m.get("cat")
                    if cat:
                        cmap = lib_subcat_counts.setdefault(lb, {}).setdefault(cat, {})
                        cmap[lv] = cmap.get(lv, 0) + 1
                        cmap["全部"] = cmap.get("全部", 0) + 1
                for _cm in lib_subcat_counts.values():
                    for _m2 in _cm.values():
                        for _lv0 in LEVEL_ORDER:
                            _m2.setdefault(_lv0, 0)
                lib_subcats = {}
                for lb, cmap in lib_subcat_counts.items():
                    pref = SUBCAT_ORDER.get(lb, [])
                    ordered = [s for s in pref if s in cmap] + sorted(s for s in cmap if s not in pref)
                    if ordered:
                        lib_subcats[lb] = ordered
                libs = [x for x in LIB_ORDER if lib_counts.get(x)] + sorted(k for k in lib_counts if k not in LIB_ORDER)
                levels = [x for x in LEVEL_ORDER if level_counts.get(x)]
                self._facets_cache = {
                    "libs": libs,
                    "levels": levels,
                    "lib_counts": lib_counts,
                    "level_counts": level_counts,
                    "lib_level_counts": lib_level_counts,
                    "lib_subcats": lib_subcats,
                    "lib_subcat_counts": lib_subcat_counts,
                    "total": len(self._snap[0]),
                }
            c = self._facets_cache
            return {
                "libs": list(c["libs"]),
                "levels": list(c["levels"]),
                "lib_counts": dict(c["lib_counts"]),
                "level_counts": dict(c["level_counts"]),
                "lib_level_counts": {k: dict(v) for k, v in c["lib_level_counts"].items()},
                "lib_subcats": {k: list(v) for k, v in c["lib_subcats"].items()},
                "lib_subcat_counts": {k: {s: dict(lvmap) for s, lvmap in v.items()} for k, v in c["lib_subcat_counts"].items()},
                "total": c["total"],
            }

    def query(self, lib="全部", level="全部", q="", snap=None, subcat="全部"):
        meta, _, search_lower = (snap or self._get())[:3]
        q = (q or "").strip().lower()
        eff_subcat = subcat if lib == "porn大师" else "全部"
        out = []
        for k, m in enumerate(meta):
            if lib and lib != "全部" and m["lib"] != lib:
                continue
            if level and level != "全部" and m.get("level", "None") != level:
                continue
            if eff_subcat and eff_subcat != "全部" and m.get("cat", "") != eff_subcat:
                continue
            if q and q not in search_lower[k]:
                continue
            out.append(k)
        return out

    def meta(self, k, snap=None):
        return (snap or self._get())[0][k]

    def prompt(self, k, snap=None):
        return (snap or self._get())[1][k]

    def thumb_path(self, k):
        m = self._get()[0][k]
        return os.path.join(DATA_DIR, "thumbs", f"{m['i']:05d}.webp")


LIB = CcLibrary()
