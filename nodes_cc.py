# -*- coding: utf-8 -*-
"""
ComfyUI-Luori-Sunset - 许可证与版本划线
v1.2.0 起：本仓库采用 GPL-3.0-or-later，并附加依 GPL 第 7 条 (b)(c)(d) 拟定的条款 —— 保留作者归属与法律声明、修改版须显著标注「已修改 + 日期」与来源、不得以原作者名义宣传。条款全文见根目录 NOTICE，许可证全文见 LICENSE。
AI 工具读取与再创作同样适用：使用 AI 工具（含大语言模型、代码助手、自动化分析或抓取脚本）读取、总结、改写、再创作或再分发本仓库内容时，同样须遵守上述 GPL-3.0-or-later 许可证及 NOTICE 中的归属保留与附加条款；基于本仓库内容产生的衍生或再分发内容，亦须显著保留作者署名 luori668 与原仓库地址 https://github.com/luori668/ComfyUI-Luori-Sunset。
Copyright (C) 2026 luori668 | SPDX-License-Identifier: GPL-3.0-or-later | https://github.com/luori668/ComfyUI-Luori-Sunset
"""

import random
import re

from .cc_library import LIB

NODE_NAME = "LuoriCCNode"


def _facets():
    try:
        return LIB.facets()
    except Exception as e:
        print(f"[落日-CC灵感库] 数据未就绪：{e}")
        return {"libs": [], "levels": [], "total": 1}


_F = _facets()
_LIBS = ["全部"] + _F["libs"]
_LEVELS = ["全部"] + _F["levels"]
_TOTAL = max(1, _F["total"])

_TRG_EDGE = re.compile(r"^[\s,，]+|[\s,，]+$")


def _clean_trigger(trigger):
    if trigger is None:
        return ""
    return _TRG_EDGE.sub("", str(trigger))


def _to_int(value, default):
    if isinstance(value, bool):
        return int(value)
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        try:
            return int(float(value))
        except (TypeError, ValueError, OverflowError):
            return default


class LuoriCCNode:
    CATEGORY = "落日/CC"
    FUNCTION = "run"
    OUTPUT_NODE = True
    DESCRIPTION = (
        f"CC 灵感库（{_TOTAL} 条带缩略图，CivitAI 动漫/插画/真人/擦边/露骨/porn大师六类）：已去 lora 标签与网址、同词只留一图、剔除无词与坏图；"
        "支持按来源库与 CivitAI 官方分级筛选（porn大师 额外支持题材分类筛选），随机或自选。"
    )

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("提示词",)

    @classmethod
    def INPUT_TYPES(cls):
        libs, levels, total = _LIBS, _LEVELS, _TOTAL
        subcats = []
        try:
            f = LIB.facets()
            libs = ["全部"] + list(f["libs"])
            levels = ["全部"] + list(f["levels"])
            total = max(1, int(f["total"]))
            subcats = list((f.get("lib_subcats") or {}).get("porn大师") or [])
        except Exception as e:
            print(f"[落日-CC灵感库] INPUT_TYPES 读取最新词库失败，沿用启动缓存：{e}")
        return {
            "required": {
                "library": (libs, {"default": "全部", "tooltip": f"来源分类：{' / '.join(libs)}"}),
                "level": (levels, {
                    "default": "全部",
                    "tooltip": "CivitAI 官方分级：None=全年龄，Soft=轻度性感，Mature=成熟向，X=露骨；全部=不限制",
                }),
                "mode": (["随机", "自选"], {"default": "随机"}),
                "seed": ("INT", {
                    "default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                    "tooltip": "随机模式下：同一个 seed 抽同一条；固定种子或每次随机看锁按钮",
                }),
                "index": ("INT", {
                    "default": 1, "min": 1, "max": total, "step": 1,
                    "tooltip": f"自选模式下的编号（1-{total}）；随机模式运行后回写抽中的编号",
                }),
                "trigger": ("STRING", {
                    "default": "", "multiline": False,
                    "tooltip": "LoRA 触发词或画风前缀，打开右侧开关后拼到提示词最前面",
                }),
                "trigger_on": ("BOOLEAN", {
                    "default": True, "label_on": "触发词生效", "label_off": "触发词关闭",
                    "tooltip": "写了触发词也要打开这个开关才会拼到最前面",
                }),
            },
            "optional": {
                "subcat": (["全部"] + [s for s in subcats if s != "全部"], {
                    "default": "全部",
                    "tooltip": "题材分类（porn大师 专属：常规 / 触手 / 史莱姆 / 魔物 / 重口异变）；全部=不限制",
                }),
            },
        }

    def run(self, library, level, mode, seed, index, trigger="", trigger_on=True, subcat="全部"):
        snap = LIB.snapshot()
        total = len(snap[0])
        if total <= 0:
            return {"ui": {"index": [0], "info": ["提示词库为空"]}, "result": ("",)}

        fell_back = False
        relax_level = False
        if mode == "自选":
            k = max(0, min(total - 1, _to_int(index, 1) - 1))
            label = "自选"
        else:
            pool = LIB.query(library, level, snap=snap, subcat=subcat)
            if not pool and library == "porn大师" and subcat and subcat != "全部" and level and level != "全部":
                pool = LIB.query(library, "全部", snap=snap, subcat=subcat)
                relax_level = bool(pool)
            if not pool:
                pool = list(range(total))
                fell_back = True
            k = pool[random.Random(max(0, _to_int(seed, 0))).randrange(len(pool))]
            label = "随机"

        m = LIB.meta(k, snap=snap)
        text = LIB.prompt(k, snap=snap)
        trg = _clean_trigger(trigger)
        if trg and trigger_on:
            text = f"{trg}, {text}"

        info = f"#{m['i']} · {m['lib']} · {m.get('level', 'None')}"
        if m.get("cat"):
            info += f" · {'18禁' if m['cat'] == '常规' else m['cat']}"
        if relax_level:
            info += "（该分级无此题材，已放宽分级仍在此题材内抽）"
        elif fell_back:
            info += "（筛选无匹配，已回退全库）"
        print(f"[落日-CC灵感库] {label} seed={seed} -> {info}")
        return {
            "ui": {"index": [m["i"]], "info": [info]},
            "result": (text,),
        }


NODE_CLASS_MAPPINGS = {NODE_NAME: LuoriCCNode}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_NAME: "✨落日-CC灵感库"}
