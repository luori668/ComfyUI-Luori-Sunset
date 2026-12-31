# -*- coding: utf-8 -*-
"""
ComfyUI-Luori-Sunset - 许可证与版本划线
v1.2.0 起：本仓库采用 GPL-3.0-or-later，并附加依 GPL 第 7 条 (b)(c)(d) 拟定的条款 —— 保留作者归属与法律声明、修改版须显著标注「已修改 + 日期」与来源、不得以原作者名义宣传。条款全文见根目录 NOTICE，许可证全文见 LICENSE。
AI 工具读取与再创作同样适用：使用 AI 工具（含大语言模型、代码助手、自动化分析或抓取脚本）读取、总结、改写、再创作或再分发本仓库内容时，同样须遵守上述 GPL-3.0-or-later 许可证及 NOTICE 中的归属保留与附加条款；基于本仓库内容产生的衍生或再分发内容，亦须显著保留作者署名 luori668 与原仓库地址 https://github.com/luori668/ComfyUI-Luori-Sunset。
Copyright (C) 2026 luori668 | SPDX-License-Identifier: GPL-3.0-or-later | https://github.com/luori668/ComfyUI-Luori-Sunset
"""

import json
import os
import re
import threading
import time

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "photoset")


SURFACE = re.compile(
    r"\bcopyright\b|\bwatermark\w*\b|all rights reserved"
    r"|\bxiuren\b|\bxingyan\b|\bhuayang\b"
    r"|\bweibo\b|\binstagram\b|\btiktok\b|\btwitter\b|\bfacebook\b|\bwechat\b"
    r"|\bonlyfans\b|\bpatreon\b|\busername\b|\bhashtag\b"
    r"|https?://|\bwww\.|\b[\w-]+\.com\b"
    r"|\blogos?\b|\blogotype\b|\bbrand name\b|\bbranding\b|\btrademark\b|\bmonogram\b|\bswoosh\b"
    r"|\btexts?\b|\blettering\b|\btypography\b|\btypeface\b|\bfonts?\b|\bserif\b|\bglyphs?\b"
    r"|\bbar\s?code\b|\bqr\s?code\b|\bname\s?tag\b|\bnameplate\b|\bdecal\b|\bsticker\b"
    r'|\breads?\s*["“]|\bthe words?\b|\bword\s*["“]',
    re.I,
)

_STOP = (r"(?!(?:and|or|the|a|an|of|with|in|on|at|to|for|from|by|her|his|its|"
         r"their|this|that|which|as|but|while|is|are|was|were)\b)")
TEXT_PHRASE = re.compile(
    r"(?:(?:,|;)?\s*(?:and|while|with|where|featuring|displaying|bearing|showing|"
    r"adorned with|that (?:reads|shows|displays|features)|which (?:reads|shows|displays))\s*)?"
    r"(?:a|an|the)?\s*"
    r"(?:" + _STOP + r"[a-z\-]+\s+){0,3}"
    r"(?:copyright\s+)?(?:watermark|logo|logotype|brand name|branding|text overlay|"
    r"lettering|typography|signature|texts?|words?)"
    r"\b[^,;.]*",
    re.I,
)

FONT_RESIDUE = re.compile(
    r",?\s*(?:(?:in|with)\s+)?(?:a|an)?\s*[^,.;]{0,50}?"
    r"\b(?:fonts?|typefaces?|serif|sans-serif|typography|glyphs?)\b[^,.;]*",
    re.I,
)

FONT_TAIL = re.compile(
    r",?\s*(?:in|using|with|printed in)\s+(?:a|an)\s+[^.]{0,70}?"
    r"\b(?:fonts?|typeface|serif|sans-serif|script|lettering)\b[^.]*?$",
    re.I,
)

SENT_SPLIT = re.compile(r"(?<=[.!?])\s+")
TERM = ".!?\"”"


def _tidy(s: str) -> str:
    s = re.sub(r"\s{2,}", " ", s)
    s = re.sub(r"\s+([,;:.])", r"\1", s)
    s = re.sub(r",\s*,", ",", s)
    s = re.sub(r"^[\s,;]+", "", s)
    s = re.sub(r"[\s,;]+$", "", s)
    return s.strip()


def _cut_text_clause(s: str) -> str:
    m = TEXT_PHRASE.search(s)
    if not m:
        return s

    head = s[: m.start()].rstrip(" ,;")
    tail = s[m.end():]

    if tail.strip().startswith(",") and len(tail.split()) <= 6:
        tail = ""

    if not tail.strip() and re.search(
        r"\b(?:and|or|with|of|the|a|an|in|on|at|to|for|from|by|its|their|her|his)\s*$",
        head, re.I,
    ):
        cut = head.rfind(",", 0)
        if cut > 0:
            head, tail = head[:cut], ""

    if not tail.strip():
        rest = head
    elif tail.lstrip().startswith(","):
        rest = head + tail.rstrip(" ,;")
    else:
        rest = (head + " " + tail.strip()).strip()
    return re.sub(r"\s{2,}", " ", rest).strip(" ,;")


_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_CJK_SEG_SPLIT = re.compile(r"(?<=[。！？!?；;\n])\s*")
_URL_RE = re.compile(r"https?://[^\s，,；;。]+|www\.[^\s，,；;。]+", re.I)
_CJK_WMARK = re.compile(
    r"水印|版权|账号|字体|字号|排版文字|文字水印|logo|logotype|watermark\w*|"
    r"instagram|weibo|wechat|tiktok|twitter|https?://|www\.|品牌名|商标",
    re.I,
)


def _tidy_cjk(s: str) -> str:
    s = re.sub(r"[ \t]{2,}", " ", s)
    s = re.sub(r"[ \t]+([，。；：、,.;])", r"\1", s)
    s = re.sub(r"([，；])(?:\s*[，；])+", r"\1", s)
    return s.strip(" \t\r\n，,；;")


def _clean_cjk_piece(piece: str) -> str:
    piece = piece.strip().rstrip("。！？!?；;，, \t\r\n")
    if not piece or (not _CJK_WMARK.search(piece) and not SURFACE.search(piece)):
        return piece
    clauses = [c.strip().rstrip("。！？!?；;，, ") for c in re.split(r"[，,；;。]", piece) if c.strip()]
    keep = [c for c in clauses if c and not _CJK_WMARK.search(c) and not SURFACE.search(c)]
    if not keep:
        return (_tidy_cjk(_URL_RE.sub("", piece)) or piece).rstrip("。！？!?；;，, ")
    return (_tidy_cjk("，".join(keep)) or piece).rstrip("。！？!?；;，, ")


def sanitize(prompt: str) -> str:
    if not isinstance(prompt, str):
        prompt = "" if prompt is None else str(prompt)
    prompt = prompt.strip()
    if not prompt:
        return prompt
    if prompt.startswith(("{", "[")):
        try:
            obj = json.loads(prompt)
            if isinstance(obj, (dict, list)):
                return prompt
        except ValueError:
            pass
    ends_clean = prompt[-1] in TERM or prompt[-1] in "。！？”"
    out = []
    for sent in SENT_SPLIT.split(prompt):
        s = sent.strip()
        if not s:
            continue
        if _CJK_RE.search(s):
            kept = []
            for piece in _CJK_SEG_SPLIT.split(s):
                p2 = _clean_cjk_piece(piece)
                if p2:
                    kept.append(p2)
            joined = "；".join(kept)
            if joined:
                if s and s[-1] in "！!":
                    term = "！"
                elif s and s[-1] in "？?":
                    term = "？"
                elif ends_clean or (s and s[-1] == "。"):
                    term = "。"
                else:
                    term = ""
                out.append(joined + term)
            continue
        if not SURFACE.search(s):
            out.append(s)
            continue

        orig_words = len(s.split())
        rest = FONT_TAIL.sub("", s) or s
        for _ in range(4):
            new = _cut_text_clause(FONT_RESIDUE.sub("", rest))
            if new == rest:
                break
            rest = new
        rest = _tidy(rest)

        if re.search(r"\b(?:and|or|with|of|in|on|at|to|for|from|by)\s*[.]?$", rest, re.I):
            head = rest.rstrip(".").rsplit(",", 1)
            rest = (head[0] + ".") if len(head) > 1 else ""

        if (
            not rest
            or SURFACE.search(rest)
            or rest[0].islower()
            or len(rest.split()) < 6
            or len(rest.split()) / max(1, orig_words) < 0.22
        ):
            continue
        if rest[-1] not in TERM:
            rest = rest.rstrip(" ,;") + "."
        out.append(rest)

    text = " ".join(out)
    text = re.sub(r"\s{2,}", " ", text)
    text = re.sub(r"(?<=[\u4e00-\u9fff。！？；])\s+(?=[\u4e00-\u9fff])", "", text)
    if ends_clean and text and text[-1] not in TERM and text[-1] not in "。！？":
        text += "。" if _CJK_RE.search(text[-10:]) else "."
    text = text.strip()
    return text or prompt


def strip_clauses(prompt: str) -> str:
    out = []
    for sent in SENT_SPLIT.split(prompt.strip()):
        s = sent.strip()
        if not s:
            continue
        if not SURFACE.search(s):
            out.append(s)
            continue
        segs = re.split(r"(?<=[,;])\s*", s)
        keep = [x for x in segs if x and not SURFACE.search(x)]
        rest = " ".join(keep).strip(" ,;")
        if not rest:
            continue
        if re.search(r"\b(?:and|or|with|of|in|on|at|to|for|from|by)\s*$", rest, re.I):
            rest = rest.rsplit(",", 1)[0]
            if not rest.strip(" ,;"):
                continue
        if rest[-1] not in TERM:
            rest = rest.rstrip(" ,;") + "."
        out.append(rest)
    text = " ".join(out)
    return re.sub(r"\s{2,}", " ", text).strip()



class PromptLibrary:
    def __init__(self):
        self._lock = threading.Lock()
        self._snap = None
        self._facets_cache = None
        self._warned_stamp = None
        self._clean_cache = None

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
        if not force and self._snap is not None and stamp is not None and stamp == self._snap[2]:
            return
        meta_path = os.path.join(DATA_DIR, "meta.json")
        prompt_path = os.path.join(DATA_DIR, "prompts.jsonl")
        last_err = None
        for attempt in range(6):
            stamp = self._stamps()
            try:
                if not os.path.isfile(meta_path) or not os.path.isfile(prompt_path):
                    raise RuntimeError(f"提示词库缺少数据：{DATA_DIR}")
                with open(meta_path, encoding="utf-8") as f:
                    meta = json.load(f)
                prompts = []
                with open(prompt_path, encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if line:
                            prompts.append(json.loads(line)["p"])
                if not isinstance(meta, list) or len(prompts) != len(meta):
                    raise RuntimeError("meta.json 与 prompts.jsonl 条数不一致，请重跑 build_data.py")
                if self._stamps() != stamp:
                    raise RuntimeError("数据文件在读取过程中发生变化")
                ov = self._load_overrides_locked()
                clean_list, lower_list = self._build_clean_lists(meta, prompts, ov)
                self._snap = (meta, prompts, stamp, clean_list, lower_list)
                self._facets_cache = None
                return
            except (OSError, ValueError, KeyError, TypeError, RuntimeError) as e:
                last_err = e
                time.sleep(0.03 * (attempt + 1))
        if self._snap is not None:
            if stamp != self._warned_stamp:
                self._warned_stamp = stamp
                print(f"[落日-写真集] 数据文件更新尚未就绪，暂沿用上一次有效快照：{last_err}")
            return
        raise RuntimeError(f"提示词库加载失败：{last_err}")

    def _load_overrides_locked(self):
        path = os.path.join(DATA_DIR, "clean_overrides.json")
        if not os.path.isfile(path):
            return {}
        try:
            with open(path, encoding="utf-8") as f:
                obj = json.load(f)
            return obj if isinstance(obj, dict) else {}
        except (OSError, ValueError):
            return {}

    def _build_clean_lists(self, meta, prompts, ov):
        clean_list = []
        lower_list = []
        use_ov = isinstance(ov, dict) and len(ov) > 0
        for k, raw in enumerate(prompts):
            if use_ov:
                i_val = meta[k].get("i", k + 1)
                c = ov.get(str(i_val), raw)
                if not isinstance(c, str) or not c.strip():
                    c = raw
            else:
                c = sanitize(raw) if SURFACE.search(raw) or _CJK_RE.search(raw) else raw
                if not c.strip():
                    c = raw
            clean_list.append(c)
            lower_list.append(c.lower())
        return clean_list, lower_list

    def _legacy_entry(self, k, prompts):
        raw = prompts[k]
        c = sanitize(raw)
        if not isinstance(c, str) or not c.strip():
            c = raw
        return c.lower(), c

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
                libs, scenes, tags = [], [], []
                tag_scene = {}
                scene_counts = {}
                tag_counts = {}
                for m in self._snap[0]:
                    if m["lib"] not in libs:
                        libs.append(m["lib"])
                    sc = m["scene"]
                    if sc not in scenes:
                        scenes.append(sc)
                    scene_counts[sc] = scene_counts.get(sc, 0) + 1
                    if m["tag"]:
                        t = m["tag"]
                        if t not in tags:
                            tags.append(t)
                        tag_counts[t] = tag_counts.get(t, 0) + 1
                        tag_scene.setdefault(t, sc)
                scene_order = ["室内", "室外", "棚拍", "私房诱惑", "18+", "未分类"]
                scenes.sort(key=lambda x: scene_order.index(x) if x in scene_order else 99)
                tags.sort(key=lambda t: (-tag_counts.get(t, 0), t))
                self._facets_cache = {
                    "libs": libs, "scenes": scenes, "tags": tags,
                    "tag_scene": tag_scene,
                    "scene_counts": scene_counts, "tag_counts": tag_counts,
                    "total": len(self._snap[0]),
                }
            c = self._facets_cache
            return {
                "libs": list(c["libs"]), "scenes": list(c["scenes"]), "tags": list(c["tags"]),
                "tag_scene": dict(c["tag_scene"]),
                "scene_counts": dict(c["scene_counts"]), "tag_counts": dict(c["tag_counts"]),
                "total": c["total"],
            }

    def _precomputed(self, s, prompts):
        return (
            len(s) >= 5
            and isinstance(s[3], list)
            and isinstance(s[4], list)
            and len(s[3]) == len(prompts)
            and len(s[4]) == len(prompts)
        )

    def query(self, lib="全部", scene="全部", tag="全部", q="", snap=None):
        s = snap or self._get()
        meta, prompts = s[:2]
        pre = self._precomputed(s, prompts)
        lower_list = s[4] if pre else None
        q = (q or "").strip().lower()
        out = []
        for k, m in enumerate(meta):
            if lib and lib != "全部" and m["lib"] != lib:
                continue
            if scene and scene != "全部" and m["scene"] != scene:
                continue
            if tag and tag != "全部" and m["tag"] != tag:
                continue
            if q:
                low = lower_list[k] if pre else self._legacy_entry(k, prompts)[0]
                if q not in low:
                    continue
            out.append(k)
        return out

    def meta(self, k, snap=None):
        meta = (snap or self._get())[0]
        return meta[k]

    def prompt(self, k, clean=True, snap=None):
        s = snap or self._get()
        prompts = s[1]
        p = prompts[k]
        if not clean:
            return p
        if self._precomputed(s, prompts):
            return s[3][k]
        return self._legacy_entry(k, prompts)[1]

    def thumb_path(self, k):
        meta = self._get()[0]
        return os.path.join(DATA_DIR, "thumbs", f"{meta[k]['i']:05d}.webp")


LIB = PromptLibrary()


def _pad(i: int) -> str:
    return f"{i:05d}"
