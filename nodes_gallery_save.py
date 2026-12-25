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
