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
        return web.json_response(YAO_LIB.facets())

    @_routes.get("/luori_photoset/reload")
    async def _yao_reload(request):
        n = YAO_LIB.reload()
        return web.json_response({"total": n})

    @_routes.get("/luori_photoset/list")
    async def _yao_list(request):
        q = request.rel_url.query
        try:
            offset = max(0, int(q.get("offset", 0)))
            limit = min(200, max(1, int(q.get("limit", 60))))
        except ValueError:
            offset, limit = 0, 60
        pool = YAO_LIB.query(
            q.get("lib") or "全部", q.get("scene") or "全部",
            q.get("tag") or "全部", q.get("q", ""),
        )
        items = []
        for k in pool[offset:offset + limit]:
            m = YAO_LIB.meta(k)
            items.append({
                "i": m["i"],
                "scene": m["scene"],
                "tag": m["tag"],
                "thumb": f"/luori_photoset/thumb/{m['i']:05d}.webp",
                "snippet": YAO_LIB.prompt(k, clean=True)[:200],
            })
        return web.json_response({"total": len(pool), "items": items})

    @_routes.get("/luori_photoset/item")
    async def _yao_item(request):
        try:
            i = int(request.rel_url.query.get("i", 0))
        except ValueError:
            i = 0
        if not (1 <= i <= YAO_LIB.total):
            return web.json_response({"error": "编号越界"}, status=404)
        k = i - 1
        m = YAO_LIB.meta(k)
        return web.json_response({
            "i": m["i"], "scene": m["scene"], "tag": m["tag"],
            "prompt": YAO_LIB.prompt(k, clean=False),
            "prompt_clean": YAO_LIB.prompt(k, clean=True),
        })

    @_routes.get("/luori_photoset/thumb/{name}")
    async def _yao_thumb(request):
        name = request.match_info["name"]
        if not name.endswith(".webp") or "/" in name or "\\" in name:
            raise web.HTTPNotFound()
        path = os.path.join(YAO_DATA_DIR, "thumbs", name)
        if not os.path.exists(path):
            raise web.HTTPNotFound()
        return web.FileResponse(path)

except Exception as _exc:
    print("[落日-写真集] HTTP 接口未注册：%s" % _exc)

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
    "__version__",
]
