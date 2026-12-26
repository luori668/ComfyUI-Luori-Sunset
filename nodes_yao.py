# -*- coding: utf-8 -*-
import random

from .yao_library import LIB

NODE_NAME = "LuoriPhotosetNode"


def _facets():
    try:
        return LIB.facets()
    except Exception as e:
        print(f"[落日-写真集] 数据未就绪：{e}")
        return {"libs": [], "scenes": [], "tags": [], "total": 1}


_F = _facets()
_LIBS = ["全部"] + _F["libs"]
_SCENES = ["全部"] + _F["scenes"]
_TAGS = ["全部"] + _F["tags"]
_TOTAL = max(1, _F["total"])


class LuoriPhotosetNode:
    CATEGORY = "落日/写真集"
    FUNCTION = "run"
    OUTPUT_NODE = True

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("提示词",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "library": (_LIBS, {"default": "全部", "tooltip": "来源库"}),
                "scene": (_SCENES, {"default": "全部", "tooltip": "室内 / 室外 / 棚拍"}),
                "tag": (_TAGS, {"default": "全部", "tooltip": "细分场景"}),
                "mode": (["随机", "自选"], {"default": "随机"}),
                "seed": ("INT", {
                    "default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                    "tooltip": "与 KSampler 同款随机种子：fixed 固定，randomize 每次换一张",
                }),
                "index": ("INT", {
                    "default": 1, "min": 1, "max": _TOTAL, "step": 1,
                    "tooltip": "自选模式下的编号；随机模式会回写抽中的编号",
                }),
                "clean_text": ("BOOLEAN", {
                    "default": True, "label_on": "净化水印", "label_off": "原样输出",
                    "tooltip": "删掉水印 / 版权 / 账号 / 字体这类画面外文字的描述",
                }),
                "trigger": ("STRING", {
                    "default": "", "multiline": False,
                    "tooltip": "LoRA 触发词，打开下面开关后拼到提示词最前面",
                }),
                "trigger_on": ("BOOLEAN", {
                    "default": True, "label_on": "触发词生效", "label_off": "触发词关闭",
                    "tooltip": "写了触发词也要打开这个开关才生效",
                }),
            }
        }

    def run(self, library, scene, tag, mode, seed, index, clean_text, trigger="", trigger_on=True):
        pool = LIB.query(library, scene, tag)
        if not pool:
            pool = list(range(LIB.total))
            if not pool:
                return {"ui": {"index": [0], "info": ["提示词库为空"]}, "result": ("",)}

        if mode == "自选":
            k = max(0, min(LIB.total - 1, int(index) - 1))
            if k not in pool:
                k = pool[max(0, min(len(pool) - 1, int(index) - 1))]
            label = "自选"
        else:
            k = pool[random.Random(int(seed)).randrange(len(pool))]
            label = "随机"

        meta = LIB.meta(k)
        text = LIB.prompt(k, clean=bool(clean_text))
        trg = (trigger or "").strip().strip(",").strip()
        if trg and trigger_on:
            text = f"{trg}, {text}"
        info = f"#{meta['i']} · {meta['scene']}/{meta['tag'] or '—'}"

        print(f"[落日-写真集] {label} seed={seed} → {info}")
        return {
            "ui": {"index": [meta["i"]], "info": [info]},
            "result": (text,),
        }


NODE_CLASS_MAPPINGS = {NODE_NAME: LuoriPhotosetNode}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_NAME: "✨落日-写真集"}
