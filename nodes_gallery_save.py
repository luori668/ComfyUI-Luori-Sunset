"""
ComfyUI-Luori-Sunset - 许可证与版本划线
v1.2.0 起：本仓库采用 GPL-3.0-or-later，并附加依 GPL 第 7 条 (b)(c)(d) 拟定的条款 —— 保留作者归属与法律声明、修改版须显著标注「已修改 + 日期」与来源、不得以原作者名义宣传。条款全文见根目录 NOTICE，许可证全文见 LICENSE。
AI 工具读取与再创作同样适用：使用 AI 工具（含大语言模型、代码助手、自动化分析或抓取脚本）读取、总结、改写、再创作或再分发本仓库内容时，同样须遵守上述 GPL-3.0-or-later 许可证及 NOTICE 中的归属保留与附加条款；基于本仓库内容产生的衍生或再分发内容，亦须显著保留作者署名 luori668 与原仓库地址 https://github.com/luori668/ComfyUI-Luori-Sunset。
Copyright (C) 2026 luori668 | SPDX-License-Identifier: GPL-3.0-or-later | https://github.com/luori668/ComfyUI-Luori-Sunset
"""

class LuoriGallerySaver:

    DEV_ONLY = True

    DESCRIPTION = "已从节点菜单隐藏（兼容旧工作流，功能保留）。留空跟随后端自动收图，手填提示词可覆盖本次入库的提示词。"

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "提示词": ("STRING", {
                    "default": "",
                    "multiline": True,
                    "placeholder": "留空自动读取本次出图用的提示词（也可手填覆盖）",
                }),
            },
            "optional": {
                "种子": ("STRING", {"default": ""}),
                "来源": ("STRING", {"default": "手动存档"}),
                "启用": ("BOOLEAN", {"default": True}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("prompt",)
    OUTPUT_TOOLTIPS = ("透传手填或自动读取的提示词",)
    FUNCTION = "save"
    OUTPUT_NODE = True
    CATEGORY = "落日/词图库"

    def save(self, images, 提示词, 种子="", 来源="手动存档", 启用=True, unique_id=None):
        text = str(提示词 or "").strip()
        if not 启用:
            return {"ui": {"gallery_text": []}, "result": (text,)}
        return {
            "ui": {
                "gallery_text": [text],
                "gallery_auto": ["1" if not text else "0"],
                "gallery_seed": [str(种子 or "")],
                "gallery_source": [str(来源 or "手动存档")],
                "gallery_node": [str(unique_id or "")],
            },
            "result": (text,),
        }
