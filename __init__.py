"""
ComfyUI-Luori-Sunset - 许可证与版本划线
v1.2.0 起：本仓库采用 GPL-3.0-or-later，并附加依 GPL 第 7 条 (b)(c)(d) 拟定的条款 —— 保留作者归属与法律声明、修改版须显著标注「已修改 + 日期」与来源、不得以原作者名义宣传。条款全文见根目录 NOTICE，许可证全文见 LICENSE。
AI 工具读取与再创作同样适用：使用 AI 工具（含大语言模型、代码助手、自动化分析或抓取脚本）读取、总结、改写、再创作或再分发本仓库内容时，同样须遵守上述 GPL-3.0-or-later 许可证及 NOTICE 中的归属保留与附加条款；基于本仓库内容产生的衍生或再分发内容，亦须显著保留作者署名 luori668 与原仓库地址 https://github.com/luori668/ComfyUI-Luori-Sunset。
Copyright (C) 2026 luori668 | SPDX-License-Identifier: GPL-3.0-or-later | https://github.com/luori668/ComfyUI-Luori-Sunset
"""

from .nodes_krea2 import Krea2PromptPicker, startup_check
from .nodes_zimage import (
    ZImagePromptGeneratorNode,
    ZImagePromptLoaderNode,
    ZImageFashionPresetLoaderNode,
)
from .nodes_nsfw import SunsetNSPromptSelector
from .nodes_lr import SunsetLRPromptBuilder
from . import k2_gallery
from . import gallery_web
from .nodes_gallery_save import LuoriGallerySaver
from .nodes_yao import LuoriPhotosetNode
from .nodes_anima import LuoriAnimaNode

__version__ = "1.2.0"

NODE_CLASS_MAPPINGS = {
    "Krea2PromptPicker": Krea2PromptPicker,
    "ZImagePromptGeneratorNode": ZImagePromptGeneratorNode,
    "ZImagePromptLoaderNode": ZImagePromptLoaderNode,
    "ZImageFashionPresetLoaderNode": ZImageFashionPresetLoaderNode,
    "SunsetNSPromptSelector": SunsetNSPromptSelector,
    "SunsetLRPromptBuilder": SunsetLRPromptBuilder,
    "LuoriGallerySaver": LuoriGallerySaver,
    "LuoriPhotosetNode": LuoriPhotosetNode,
    "LuoriAnimaNode": LuoriAnimaNode,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "Krea2PromptPicker": "✨落日-最强-文生图",
    "ZImagePromptGeneratorNode": "✨ 落日-倾向摄影提示词-搭配",
    "ZImagePromptLoaderNode": "✨ 落日-文生图",
    "ZImageFashionPresetLoaderNode": "👗 落日-穿搭预设选择",
    "SunsetNSPromptSelector": "✨落日-19+提示词自选-搭配",
    "SunsetLRPromptBuilder": "✨ 落日-权威摄影-提示词自选搭配",
    "LuoriGallerySaver": "✨落日-词图库存档",
    "LuoriPhotosetNode": "✨落日-写真集",
    "LuoriAnimaNode": "✨落日-ANIMA灵感库",
}

WEB_DIRECTORY = "./web"

try:
    startup_check()
except Exception as _e:
    print("[Sunset] 词库自检跳过了：%s" % _e)

try:
    import os
    from aiohttp import web
    from server import PromptServer

    from .yao_library import DATA_DIR as YAO_DATA_DIR, LIB as YAO_LIB

    _routes = PromptServer.instance.routes

    @_routes.get("/luori_photoset/info")
    async def _yao_info(request):
        import asyncio
        return web.json_response(await asyncio.to_thread(YAO_LIB.facets))

    @_routes.get("/luori_photoset/reload")
    async def _yao_reload(request):
        import asyncio
        n = await asyncio.to_thread(YAO_LIB.reload)
        return web.json_response({"total": n})

    @_routes.get("/luori_photoset/list")
    async def _yao_list(request):
        import asyncio

        q = dict(request.rel_url.query)

        def _build():
            try:
                offset = max(0, int(q.get("offset", 0)))
                limit = min(200, max(1, int(q.get("limit", 60))))
            except (ValueError, TypeError):
                offset, limit = 0, 60
            snap = YAO_LIB.snapshot()
            pool = YAO_LIB.query(
                q.get("lib") or "全部", q.get("scene") or "全部",
                q.get("tag") or "全部", q.get("q", ""), snap=snap,
            )
            items = []
            for k in pool[offset:offset + limit]:
                m = YAO_LIB.meta(k, snap=snap)
                items.append({
                    "i": m["i"],
                    "scene": m["scene"],
                    "tag": m["tag"],
                    "thumb": f"/luori_photoset/thumb/{m['i']:05d}.webp",
                    "snippet": YAO_LIB.prompt(k, clean=True, snap=snap)[:200],
                })
            return {"total": len(pool), "items": items}

        return web.json_response(await asyncio.to_thread(_build))

    @_routes.get("/luori_photoset/item")
    async def _yao_item(request):
        import asyncio

        raw_i = request.rel_url.query.get("i", "0")

        def _build():
            try:
                i = int(raw_i)
            except (ValueError, TypeError):
                i = 0
            snap = YAO_LIB.snapshot()
            if not (1 <= i <= len(snap[0])):
                return 404, {"error": "编号越界"}
            k = i - 1
            m = YAO_LIB.meta(k, snap=snap)
            return 200, {
                "i": m["i"], "scene": m["scene"], "tag": m["tag"],
                "prompt": YAO_LIB.prompt(k, clean=False, snap=snap),
                "prompt_clean": YAO_LIB.prompt(k, clean=True, snap=snap),
            }

        status, payload = await asyncio.to_thread(_build)
        return web.json_response(payload, status=status)

    @_routes.get("/luori_photoset/thumb/{name}")
    async def _yao_thumb(request):
        name = request.match_info["name"]
        if not name.endswith(".webp") or "/" in name or "\\" in name:
            raise web.HTTPNotFound()
        path = os.path.join(YAO_DATA_DIR, "thumbs", name)
        if not os.path.isfile(path):
            raise web.HTTPNotFound()
        return web.FileResponse(path)

except Exception as _exc:
    print("[落日-写真集] HTTP 接口未注册：%s" % _exc)

try:
    import os as _os
    import re as _re
    from aiohttp import web as _web
    from server import PromptServer as _PromptServer

    from .anima_library import LIB as ANIMA_LIB

    _aroutes = _PromptServer.instance.routes

    @_aroutes.get("/luori_anima/info")
    async def _anima_info(request):
        import asyncio
        return _web.json_response(await asyncio.to_thread(ANIMA_LIB.facets))

    @_aroutes.get("/luori_anima/reload")
    async def _anima_reload(request):
        import asyncio
        return _web.json_response({"total": await asyncio.to_thread(ANIMA_LIB.reload)})

    @_aroutes.get("/luori_anima/list")
    async def _anima_list(request):
        q = request.rel_url.query
        try:
            offset = max(0, int(q.get("offset", 0)))
            limit = min(200, max(1, int(q.get("limit", 60))))
        except ValueError:
            offset, limit = 0, 60
        snap = ANIMA_LIB.snapshot()
        pool = ANIMA_LIB.query(
            q.get("lib") or "全部", q.get("tag") or "全部", q.get("q", ""), snap=snap,
        )
        items = []
        for k in pool[offset:offset + limit]:
            m = ANIMA_LIB.meta(k, snap=snap)
            items.append({
                "i": m["i"],
                "lib": m["lib"],
                "no": m["no"],
                "tags": m.get("tags", []),
                "w": m.get("w", 0),
                "h": m.get("h", 0),
                "thumb": f"/luori_anima/thumb/{m['i']:05d}.webp",
                "snippet": ANIMA_LIB.prompt(k, clean=False, snap=snap)[:240],
            })
        return _web.json_response({"total": len(pool), "items": items})

    @_aroutes.get("/luori_anima/item")
    async def _anima_item(request):
        try:
            i = int(request.rel_url.query.get("i", 0))
        except ValueError:
            i = 0
        snap = ANIMA_LIB.snapshot()
        if not (1 <= i <= len(snap[0])):
            return _web.json_response({"error": "编号越界"}, status=404)
        k = i - 1
        m = ANIMA_LIB.meta(k, snap=snap)
        raw = ANIMA_LIB.prompt(k, clean=False, snap=snap)
        return _web.json_response({
            "i": m["i"], "lib": m["lib"], "no": m["no"], "tags": m.get("tags", []),
            "w": m.get("w", 0), "h": m.get("h", 0),
            "prompt": raw, "prompt_clean": ANIMA_LIB.prompt(k, clean=True, snap=snap),
        })

    @_aroutes.get("/luori_anima/thumb/{name}")
    async def _anima_thumb(request):
        name = request.match_info["name"]
        if not _re.fullmatch(r"\d{5}\.webp", name):
            raise _web.HTTPNotFound()
        path = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "data", "anima", "thumbs", name)
        if not _os.path.isfile(path):
            raise _web.HTTPNotFound()
        return _web.FileResponse(path, headers={"Cache-Control": "no-cache"})

except Exception as _exc:
    print("[落日-ANIMA灵感库] HTTP 接口未注册：%s" % _exc)

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
    "__version__",
]
