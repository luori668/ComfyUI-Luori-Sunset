# -*- coding: utf-8 -*-
import json
import os
import re
import threading

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "yao")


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


def sanitize(prompt: str) -> str:
    prompt = prompt.strip()
    ends_clean = bool(prompt) and prompt[-1] in TERM
    out = []
    for sent in SENT_SPLIT.split(prompt):
        s = sent.strip()
        if not s:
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
    if ends_clean and text and text[-1] not in TERM:
        text += "."
    return text.strip()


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
        self._meta = None
        self._prompts = None
        self._stamp = None

    def _stamps(self):
        try:
            return (os.path.getmtime(os.path.join(DATA_DIR, "meta.json")),
                    os.path.getmtime(os.path.join(DATA_DIR, "prompts.jsonl")))
        except OSError:
            return None

    def _load(self):
        stamp = self._stamps()
        if self._meta is not None and stamp is not None and stamp == self._stamp:
            return
        with self._lock:
            if self._meta is not None and stamp is not None and stamp == self._stamp:
                return
            meta_path = os.path.join(DATA_DIR, "meta.json")
            prompt_path = os.path.join(DATA_DIR, "prompts.jsonl")
            if not os.path.exists(meta_path):
                raise RuntimeError(f"提示词库缺少数据：{meta_path}")
            with open(meta_path, encoding="utf-8") as f:
                meta = json.load(f)
            prompts = []
            with open(prompt_path, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line:
                        prompts.append(json.loads(line)["p"])
            if len(prompts) != len(meta):
                raise RuntimeError("meta.json 与 prompts.jsonl 条数不一致，请重跑 build_data.py")
            self._meta, self._prompts = meta, prompts
            self._stamp = self._stamps()

    def reload(self):
        with self._lock:
            self._meta = None
            self._prompts = None
            self._stamp = None
        self._load()
        return len(self._meta or [])

    @property
    def total(self):
        self._load()
        return len(self._meta)

    def facets(self):
        self._load()
        libs, scenes, tags = [], [], []
        tag_scene = {}
        scene_counts = {}
        tag_counts = {}
        for m in self._meta:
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
        scene_order = ["室内", "室外", "棚拍", "未分类"]
        scenes.sort(key=lambda x: scene_order.index(x) if x in scene_order else 99)
        tags.sort(key=lambda t: (-tag_counts.get(t, 0), t))
        return {
            "libs": libs, "scenes": scenes, "tags": tags,
            "tag_scene": tag_scene,
            "scene_counts": scene_counts, "tag_counts": tag_counts,
            "total": len(self._meta),
        }

    def query(self, lib="全部", scene="全部", tag="全部", q=""):
        self._load()
        q = (q or "").strip().lower()
        out = []
        for k, m in enumerate(self._meta):
            if lib != "全部" and m["lib"] != lib:
                continue
            if scene != "全部" and m["scene"] != scene:
                continue
            if tag != "全部" and m["tag"] != tag:
                continue
            if q:
                raw = self._prompts[k]
                shown = sanitize(raw) if SURFACE.search(raw) else raw
                if q not in shown.lower():
                    continue
            out.append(k)
        return out

    def meta(self, k):
        self._load()
        return self._meta[k]

    def prompt(self, k, clean=True):
        self._load()
        p = self._prompts[k]
        return sanitize(p) if clean else p

    def thumb_path(self, k):
        return os.path.join(DATA_DIR, "thumbs", f"{self._meta[k]['i']:05d}.webp")


LIB = PromptLibrary()


def _pad(i: int) -> str:
    return f"{i:05d}"
