"""
阿尔贝纳（Albena，奥德联邦・七议席阶梯山城）专属文艺复兴阶梯城市像素资产构建器。
呼应官方画卷 (src/assets/backgrounds/albena.webp) 与世界书设定：
- 暖蜜色石灰岩拱墙 + 孔雀石铜绿瓦 / 地中海赤陶红瓦 / 宝蓝鎏金瓦三大主色调；
- 首创 2D 顶视角「立体阶梯山城」核心组件：
  1. 拱券石砌挡土墙 (terrace_wall_0/1)：顶部暖石护栏 + 暗影拱龛 + 垂坠紫藤绿蔓 + 底部深落影；
  2. 观景灯柱石墩 (terrace_pillar)；
  3. 纵向上坡宽石阶 (stairs_ns_l/r) 与横向盘山石阶 (stairs_ew_t/b)：7级明暗交错立体石阶+石扶手；
  4. 河畔双车道暖金石拱桥 (bridge_ns_l/r, bridge_ew_t/b)。
- 打造 30 栋阿尔贝纳专属建筑（含风誓塔、黄金骰子赌场、河畔画室、联邦酿酒交易所、全部13栋功能设施、
  以及13款孔雀铜绿/赤陶/宝蓝/暖金四色系山城联排阶梯民居、酒坊屋与贵族大宅），
  外加地中海意大利柏树、山腰葡萄藤架、自由集市双色遮阳篷摊位等山城景物。
"""
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
BRAIN = Path(r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d")
MED = ROOT / "public" / "sprites" / "modular" / "medieval"
ELF = ROOT / "public" / "sprites" / "modular" / "elf"
OUT = ROOT / "public" / "sprites" / "albena"
PREVIEW = ROOT / "scripts" / "_preview"
ALBENA_SHEET = BRAIN / "albena_buildings_spritesheet_1796389490846.jpg"


def extract_navy_bg_piece(im: Image.Image, tol: float = 42.0) -> Image.Image:
    """从纯平深藏青背景 (#1e2230) 仅从四边发起外部 BFS 泛洪无损去背，绝不伤及宝蓝穹顶或暗影门洞。"""
    rgba = im.convert("RGBA")
    arr = np.array(rgba, dtype=np.int16)
    h, w, _ = arr.shape
    border = np.concatenate([arr[0, :, :3], arr[h - 1, :, :3], arr[:, 0, :3], arr[:, w - 1, :3]], axis=0)
    bg = np.median(border, axis=0)
    diff = arr[:, :, :3] - bg[None, None, :]
    dist = np.sqrt(np.sum(diff * diff, axis=2))
    is_bg = (dist <= tol) & (arr[:, :, 2] >= arr[:, :, 0] - 4)
    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg[0, x]: vis[0, x] = True; q.append((x, 0))
        if is_bg[h - 1, x]: vis[h - 1, x] = True; q.append((x, h - 1))
    for y in range(h):
        if is_bg[y, 0] and not vis[y, 0]: vis[y, 0] = True; q.append((0, y))
        if is_bg[y, w - 1] and not vis[y, w - 1]: vis[y, w - 1] = True; q.append((w - 1, y))
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx] and is_bg[ny, nx]:
                vis[ny, nx] = True
                q.append((nx, ny))
    out = arr.copy()
    out[vis, 3] = 0
    # 清理外轮廓 1px 蓝灰抗锯齿杂边
    soft = (dist <= tol + 24.0) & (arr[:, :, 2] > arr[:, :, 0] + 6) & (~vis)
    pad = np.pad(vis, 1, mode="constant", constant_values=True)
    adj = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    out[soft & adj, 3] = 0
    return trim_alpha(Image.fromarray(out.astype(np.uint8), "RGBA"), pad=2)


def extract_albena_landmarks_to_modular() -> dict[str, Image.Image]:
    """从新生成的 2x2 阿尔贝纳专属地标图集抠出 4 栋建筑并同步归档进 modular/medieval/ + manifest.json。"""
    sheet = Image.open(ALBENA_SHEET).convert("RGBA")
    sw, sh = sheet.size
    mx, my = sw // 2, sh // 2
    quads = {
        "windoath_tower": (0, 0, mx, my),
        "golden_dice": (mx, 0, sw, my),
        "winery_exchange": (0, my, mx, sh),
        "riverside_atelier": (mx, my, sw, sh),
    }
    extracted = {}
    ref_dir = MED / "reference_buildings"
    mf_path = ROOT / "public" / "sprites" / "modular" / "manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    existing = {(it["style"], it["category"], it["name"]) for it in mf["items"]}

    for name, box in quads.items():
        piece = extract_navy_bg_piece(sheet.crop(box))
        # 缩放到统一像素基准宽度（约 360~420px）
        target_w = 340 if name == "windoath_tower" else 380
        if piece.width > target_w:
            piece = resize_px(piece, target_w, int(round(piece.height * target_w / piece.width)))
        extracted[name] = piece
        piece.save(ref_dir / f"{name}.webp", "WEBP", quality=92)
        if ("medieval", "reference_buildings", name) not in existing:
            mf["items"].append({
                "style": "medieval",
                "category": "reference_buildings",
                "name": name,
                "path": f"sprites/modular/medieval/reference_buildings/{name}.webp",
            })
            existing.add(("medieval", "reference_buildings", name))
    mf["total"] = len(mf["items"])
    mf_path.write_text(json.dumps(mf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return extracted


def load_med(cat: str, name: str) -> Image.Image:
    return Image.open(MED / cat / f"{name}.webp").convert("RGBA")


def load_elf(cat: str, name: str) -> Image.Image:
    return Image.open(ELF / cat / f"{name}.webp").convert("RGBA")


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


# ---------- 阿尔贝纳文艺复兴山城精准调色引擎 ----------
def tint_albena_roof(im: Image.Image, mode: str) -> Image.Image:
    """
    将中世纪屋瓦散件无损调色为阿尔贝纳封面同款四大地中海山城瓦色：
    - patina: 孔雀石铜绿金边瓦（封面最吸睛的蓝绿铜锈瓦！）
    - terracotta: 地中海暖阳赤陶红瓦
    - cobalt: 深宝蓝鎏金瓦（赌场、魔导、联邦贵宅）
    - amber: 暖金蜂蜜琥珀瓦
    """
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    if mode == "terracotta":
        # 经典红瓦加暖阳橘陶光泽
        mask = (a > 10) & (r > b + 14) & (r > 65)
        nr = np.clip(r * 1.12 + 16, 0, 255)
        ng = np.clip(g * 1.06 + 10, 0, 255)
        nb = np.clip(b * 0.86, 0, 255)
    elif mode == "patina":
        # 从蓝瓦(roof_base_07..13)调成明丽孔雀石铜绿（偏青翠带暖金高光）
        mask = (a > 10) & (b > r + 4) & (b > 58)
        nr = np.clip(r * 0.62 + 12, 0, 255)
        ng = np.clip(b * 0.96 + 24, 0, 255)
        nb = np.clip(b * 0.88 + 10, 0, 255)
    elif mode == "cobalt":
        # 深邃地中海皇家宝蓝
        mask = (a > 10) & (b > r + 4) & (b > 58)
        nr = np.clip(r * 0.65, 0, 255)
        ng = np.clip(g * 0.88 + 6, 0, 255)
        nb = np.clip(b * 1.24 + 24, 0, 255)
    elif mode == "amber":
        mask = (a > 10) & (r > b + 14) & (r > 65)
        nr = np.clip(r * 1.18 + 20, 0, 255)
        ng = np.clip(g * 1.54 + 34, 0, 255)
        nb = np.clip(b * 0.78 + 4, 0, 255)
    else:
        return im.copy()
    arr[:, :, 0] = np.where(mask, nr, r)
    arr[:, :, 1] = np.where(mask, ng, g)
    arr[:, :, 2] = np.where(mask, nb, b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def warm_honey_stone(im: Image.Image) -> Image.Image:
    """将白/灰石墙调暖为阿尔贝纳阳光蜂蜜石灰岩色调。"""
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    is_stone = (a > 10) & (sat < 48) & (r > 60)
    arr[:, :, 0] = np.where(is_stone, np.clip(r * 1.12 + 14, 0, 255), r)
    arr[:, :, 1] = np.where(is_stone, np.clip(g * 1.04 + 6, 0, 255), g)
    arr[:, :, 2] = np.where(is_stone, np.clip(b * 0.84 - 4, 0, 255), b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def make_dice_sign() -> Image.Image:
    """精绘「黄金骰子赌场」门顶双骰子鎏金木牌（清晰像素描边）。"""
    im = Image.new("RGBA", (54, 34), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 鎏金红底牌匾
    d.rounded_rectangle([2, 2, 51, 31], radius=5, fill=(138, 28, 32, 255), outline=(44, 24, 14, 255), width=2)
    d.rounded_rectangle([4, 4, 49, 29], radius=4, outline=(242, 204, 86, 255), width=2)
    # 左金骰子 (5点)
    d.rounded_rectangle([9, 8, 24, 23], radius=3, fill=(252, 224, 118, 255), outline=(74, 44, 16, 255), width=2)
    for px, py in ((13, 12), (20, 12), (16, 15), (13, 19), (20, 19)):
        d.rectangle([px, py, px + 1, py + 1], fill=(128, 24, 22, 255))
    # 右金骰子 (6点)
    d.rounded_rectangle([29, 9, 44, 24], radius=3, fill=(252, 224, 118, 255), outline=(74, 44, 16, 255), width=2)
    for px, py in ((33, 12), (40, 12), (33, 16), (40, 16), (33, 20), (40, 20)):
        d.rectangle([px, py, px + 1, py + 1], fill=(32, 28, 42, 255))
    return im


def make_painter_easel() -> Image.Image:
    """精绘「河畔画室」门前木画架与彩色油画布。"""
    im = Image.new("RGBA", (42, 52), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 三脚画架木腿
    d.line([(21, 6), (8, 48)], fill=(96, 62, 34, 255), width=4)
    d.line([(21, 6), (34, 48)], fill=(96, 62, 34, 255), width=4)
    d.line([(21, 8), (21, 46)], fill=(76, 48, 26, 255), width=3)
    # 画框
    d.rectangle([7, 12, 35, 34], fill=(238, 226, 202, 255), outline=(66, 42, 22, 255), width=2)
    # 画中地中海山城日落风景（蓝天、金阳、翠丘、红顶）
    d.rectangle([9, 14, 33, 22], fill=(104, 168, 224, 255))
    d.ellipse([24, 15, 30, 21], fill=(252, 212, 92, 255))
    d.polygon([(9, 32), (16, 21), (25, 24), (33, 20), (33, 32)], fill=(76, 134, 78, 255))
    d.rectangle([14, 24, 20, 28], fill=(196, 86, 56, 255))
    # 托架横木
    d.rectangle([5, 33, 37, 36], fill=(116, 76, 40, 255), outline=(52, 32, 16, 255), width=1)
    return im


def make_cypress_tree(variant: int = 0) -> Image.Image:
    """精绘阿尔贝纳标志性地中海修长意大利柏树（带深棕像素描边与多层翠绿针叶光影）。"""
    W, H = 56, 108
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx = W // 2
    # 柔和树影
    d.ellipse([cx - 14, H - 14, cx + 14, H - 3], fill=(28, 22, 16, 95))
    # 树干
    d.rectangle([cx - 4, H - 22, cx + 4, H - 7], fill=(102, 68, 42, 255), outline=(44, 28, 16, 255), width=2)
    # 柏树修长尖锥轮廓（从下到上层叠叶簇）
    dark = (32, 68, 46, 255) if variant == 0 else (38, 76, 48, 255)
    mid = (52, 104, 62, 255) if variant == 0 else (62, 114, 66, 255)
    hi = (88, 146, 82, 255) if variant == 0 else (106, 158, 86, 255)
    outline = (24, 40, 28, 255)

    layers = [
        (H - 18, 17, 20),
        (H - 34, 16, 20),
        (H - 50, 14, 20),
        (H - 66, 11, 18),
        (H - 80, 8, 16),
        (H - 92, 5, 14),
    ]
    for ly, rx, ry in layers:
        d.ellipse([cx - rx - 2, ly - ry - 2, cx + rx + 2, ly + 4], fill=outline)
    for ly, rx, ry in layers:
        d.ellipse([cx - rx, ly - ry, cx + rx, ly + 2], fill=dark)
        d.ellipse([cx - rx + 2, ly - ry + 1, cx + rx - 4, ly - 1], fill=mid)
        d.ellipse([cx - rx + 3, ly - ry + 2, cx - 1, ly - ry // 2], fill=hi)
    # 顶端纤细树梢
    d.polygon([(cx, 6), (cx - 5, 22), (cx + 5, 22)], fill=mid, outline=outline)
    return trim_alpha(im, pad=2)


def make_grape_trellis() -> Image.Image:
    """精绘阿尔贝纳山腰葡萄藤架（呼应 brewing 酿酒名城！）。"""
    W, H = 72, 64
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([6, H - 14, W - 6, H - 3], fill=(32, 24, 16, 80))
    # 木立柱与顶横梁
    for px in (12, W - 18):
        d.rectangle([px, 16, px + 6, H - 8], fill=(116, 78, 44, 255), outline=(48, 30, 16, 255), width=2)
    d.rectangle([6, 12, W - 6, 20], fill=(134, 92, 52, 255), outline=(48, 30, 16, 255), width=2)
    # 繁茂葡萄叶冠
    for bx, by, r in ((16, 14, 11), (28, 11, 13), (42, 11, 13), (56, 14, 11), (24, 19, 9), (48, 19, 9)):
        d.ellipse([bx - r, by - r, bx + r, by + r], fill=(42, 92, 46, 255), outline=(24, 46, 26, 255), width=2)
        d.ellipse([bx - r + 3, by - r + 2, bx + r - 4, by + r - 4], fill=(78, 138, 66, 255))
    # 垂坠紫红葡萄串！
    for gx, gy in ((22, 25), (36, 24), (50, 26)):
        for dy, cnt in ((0, 3), (4, 2), (8, 1)):
            sx = gx - (cnt - 1) * 2
            for k in range(cnt):
                d.ellipse([sx + k * 4 - 2, gy + dy - 2, sx + k * 4 + 3, gy + dy + 3], fill=(112, 42, 134, 255), outline=(46, 16, 58, 255))
                d.point((sx + k * 4, gy + dy - 1), fill=(214, 146, 236, 255))
    return trim_alpha(im, pad=2)


def make_market_tent(stripe_color: tuple[int, int, int]) -> Image.Image:
    """精绘「自由集市」双色条纹帆布遮阳篷摊位（带货柜、酒坛与灯笼）。"""
    W, H = 92, 84
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([8, H - 14, W - 8, H - 3], radius=6, fill=(32, 24, 16, 90))
    # 摊位底柜与货物（复用模块化摊台 + 彩色货框）
    stall_base = resize_px(load_med("signs_props", "prop_base_07"), 78, 52)
    im.alpha_composite(stall_base, (7, 26))
    # 重绘顶部宽大文艺复兴双色条纹斜顶帆布篷！
    cream = (248, 238, 212, 255)
    stripe = (*stripe_color, 255)
    outline = (48, 30, 18, 255)
    # 帆布主体梯形
    d.polygon([(12, 10), (W - 12, 10), (W - 4, 38), (4, 38)], fill=cream, outline=outline)
    n_stripes = 7
    for i in range(n_stripes):
        x_t0 = 12 + (W - 24) * i / n_stripes
        x_t1 = 12 + (W - 24) * (i + 1) / n_stripes
        x_b0 = 4 + (W - 8) * i / n_stripes
        x_b1 = 4 + (W - 8) * (i + 1) / n_stripes
        col = stripe if i % 2 == 0 else cream
        d.polygon([(x_t0, 11), (x_t1, 11), (x_b1, 37), (x_b0, 37)], fill=col)
        # 底部波浪垂穗
        mx = int((x_b0 + x_b1) / 2)
        d.chord([int(x_b0), 33, int(x_b1), 43], 0, 180, fill=col, outline=outline)
    d.line([(12, 10), (W - 12, 10), (W - 4, 38), (4, 38), (12, 10)], fill=outline, width=2)
    # 顶部小铜尖饰
    d.ellipse([W // 2 - 4, 4, W // 2 + 4, 12], fill=(238, 196, 78, 255), outline=outline)
    return trim_alpha(im, pad=2)


# ---------- 核心：立体阶梯山城地砖、拱券挡土墙与 7 级石阶 ----------
def build_albena_tiles(tile_dir: Path):
    tile_dir.mkdir(parents=True, exist_ok=True)
    T = 64

    def save_t(im: Image.Image, name: str):
        im.resize((T, T), Image.Resampling.LANCZOS).save(tile_dir / f"{name}.webp", "WEBP", quality=92)

    def shift_tint(im: Image.Image, dr: int, dg: int, db: int) -> Image.Image:
        arr = np.array(im.convert("RGBA"), dtype=np.int16)
        arr[:, :, 0] = np.clip(arr[:, :, 0] + dr, 0, 255)
        arr[:, :, 1] = np.clip(arr[:, :, 1] + dg, 0, 255)
        arr[:, :, 2] = np.clip(arr[:, :, 2] + db, 0, 255)
        return Image.fromarray(arr.astype(np.uint8), "RGBA")

    # 1. 暖蜜色石灰岩铺装主街（比白石更有阳光托斯卡纳暖金味！）
    st_base = warm_honey_stone(load_med("floors", "floor_base_06"))
    save_t(st_base, "stone_0")
    save_t(shift_tint(st_base, 6, 3, -3), "stone_1")
    save_t(shift_tint(st_base, -4, -3, -2), "stone_2")

    # 2. 自由集市 / 风誓塔广场暖金大理石砖
    pl0 = warm_honey_stone(load_med("floors", "floor_base_05"))
    pl1 = warm_honey_stone(load_elf("floors", "floor_05"))
    pl2 = warm_honey_stone(load_med("floors", "floor_ext_05"))
    save_t(pl0, "plaza_0")
    save_t(pl1, "plaza_1")
    save_t(pl2, "plaza_2")

    # 3. 山城斜坡卵石小巷
    al0 = warm_honey_stone(load_med("roads", "road_base_01"))
    al1 = warm_honey_stone(load_med("roads", "road_base_02"))
    al2 = warm_honey_stone(load_med("roads", "road_ext_02"))
    save_t(al0, "alley_0")
    save_t(al1, "alley_1")
    save_t(al2, "alley_2")

    # 4. 温暖地中海橄榄绿草坡
    g0 = shift_tint(load_med("roads", "road_base_05"), 8, 2, -10)
    g1 = shift_tint(load_med("roads", "road_base_06"), 10, 4, -8)
    g2 = shift_tint(load_elf("roads", "road_04"), 8, 0, -10)
    save_t(g0, "grass_0")
    save_t(g1, "grass_1")
    save_t(g2, "grass_2")

    # 5. 山谷碧蓝河水
    w0 = load_med("roads", "water_river")
    arr = np.array(w0, dtype=np.float32)
    arr[:, :, 0] = np.clip(arr[:, :, 0] * 0.85, 0, 255)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * 1.08 + 10, 0, 255)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 1.15 + 16, 0, 255)
    w_al0 = Image.fromarray(arr.astype(np.uint8), "RGBA")
    w_al1 = Image.fromarray(np.roll(arr.astype(np.uint8), 14, axis=1), "RGBA")
    save_t(w_al0, "water_0")
    save_t(w_al1, "water_1")

    # 6. 七议席宝蓝鎏金仪礼长毯 (carpet_0)
    rug = Image.new("RGBA", (T, T), (34, 62, 128, 255))
    rd = ImageDraw.Draw(rug)
    # 两侧宽金边 + 菱形星纹
    rd.rectangle([0, 0, 5, T - 1], fill=(216, 174, 72, 255))
    rd.rectangle([T - 6, 0, T - 1, T - 1], fill=(216, 174, 72, 255))
    rd.rectangle([6, 0, 7, T - 1], fill=(26, 44, 96, 255))
    rd.rectangle([T - 8, 0, T - 7, T - 1], fill=(26, 44, 96, 255))
    for cy in (16, 48):
        rd.polygon([(32, cy - 10), (44, cy), (32, cy + 10), (20, cy)], outline=(232, 194, 96, 255), fill=(46, 80, 152, 255))
        rd.ellipse([29, cy - 3, 35, cy + 3], fill=(246, 214, 114, 255))
    save_t(rug, "carpet_0")

    # 7. ★ 核心视觉灵魂：文艺复兴阶梯拱券挡土墙 (terrace_wall_0 / terrace_wall_1) ★
    def make_terrace_wall(has_vines: bool) -> Image.Image:
        im = Image.new("RGBA", (T, T), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        # 底层基底：下层石街露边 + 深邃挡墙底部投影（营造强烈高低差！）
        im.alpha_composite(st_base.resize((T, T), Image.Resampling.LANCZOS))
        d.rectangle([0, 48, T - 1, 61], fill=(32, 22, 14, 130))
        d.rectangle([0, 56, T - 1, 63], fill=(32, 22, 14, 60))

        # 暖蜂蜜石灰岩厚实挡土墙主体 (y=8..52)
        d.rectangle([0, 8, T - 1, 52], fill=(182, 154, 118, 255))
        # 水平切割石缝
        for sy in (18, 29, 40, 51):
            d.line([(0, sy), (T - 1, sy)], fill=(116, 92, 66, 255), width=2)
            d.line([(0, sy + 1), (T - 1, sy + 1)], fill=(214, 188, 150, 160), width=1)
        # 中央深邃半圆石拱券凹龛（文艺复兴高架阶梯标志性细节！）
        d.pieslice([12, 20, 52, 56], 180, 360, fill=(96, 76, 54, 255), outline=(64, 48, 34, 255))
        d.rectangle([12, 38, 52, 52], fill=(96, 76, 54, 255))
        d.arc([10, 18, 54, 54], 180, 360, fill=(228, 204, 166, 255), width=3)
        d.line([(12, 38), (12, 52)], fill=(64, 48, 34, 255), width=2)
        d.line([(52, 38), (52, 52)], fill=(64, 48, 34, 255), width=2)
        # 墙脚厚石基座线
        d.rectangle([0, 48, T - 1, 53], fill=(138, 114, 86, 255))
        d.line([(0, 53), (T - 1, 53)], fill=(54, 38, 24, 255), width=2)

        # 顶部亮白暖金大理石观景护栏 (y=0..12) —— 视觉上承接上层台地！
        d.rectangle([0, 0, T - 1, 5], fill=(244, 228, 196, 255))
        d.line([(0, 0), (T - 1, 0)], fill=(255, 246, 224, 255), width=1)
        d.line([(0, 5), (T - 1, 5)], fill=(122, 98, 70, 255), width=2)
        d.rectangle([0, 6, T - 1, 13], fill=(154, 128, 96, 255))
        # 栏杆竖柱小石柱
        for bx in (6, 18, 30, 42, 54):
            d.rectangle([bx, 5, bx + 5, 13], fill=(230, 210, 174, 255), outline=(102, 80, 56, 255))
        d.line([(0, 13), (T - 1, 13)], fill=(76, 58, 40, 255), width=2)

        # 垂坠的翠绿常春藤与点点紫藤花（阿尔贝纳封面右侧经典景致！）
        if has_vines:
            for vx, vh in ((8, 22), (16, 16), (48, 24), (56, 18)):
                for vy in range(9, 9 + vh, 4):
                    d.ellipse([vx - 4, vy, vx + 4, vy + 6], fill=(56, 118, 58, 255), outline=(30, 58, 32, 255))
                    d.point((vx - 1, vy + 2), fill=(118, 176, 94, 255))
            # 紫藤花点缀
            for fx, fy in ((10, 20), (14, 16), (50, 24), (54, 18)):
                d.ellipse([fx - 3, fy - 2, fx + 3, fy + 4], fill=(162, 108, 214, 255))
                d.point((fx, fy), fill=(224, 190, 252, 255))
        return im

    save_t(make_terrace_wall(True), "terrace_wall_0")
    save_t(make_terrace_wall(False), "terrace_wall_1")

    # 8. ★ 挡墙观景石柱墩 (terrace_pillar) ★
    pil = make_terrace_wall(False)
    pd = ImageDraw.Draw(pil)
    pd.rectangle([12, 2, 52, 52], fill=(208, 182, 144, 255), outline=(66, 48, 32, 255), width=2)
    pd.rectangle([16, 6, 48, 48], fill=(228, 206, 170, 255), outline=(142, 118, 86, 255), width=2)
    # 顶面暖石方台 + 暖金青铜火盆/小灯
    pd.rectangle([10, 0, 54, 10], fill=(248, 234, 204, 255), outline=(88, 66, 44, 255), width=2)
    pd.ellipse([24, 14, 40, 30], fill=(252, 212, 102, 255), outline=(112, 74, 30, 255), width=2)
    pd.ellipse([28, 18, 36, 26], fill=(255, 246, 196, 255))
    save_t(pil, "terrace_pillar")

    # 9. ★ 核心灵魂：纵向上坡 7 级宽石阶 (stairs_ns_l / stairs_ns_r / stairs_ns) ★
    def make_stairs_ns(side: str) -> Image.Image:
        im = Image.new("RGBA", (T, T), (218, 194, 158, 255))
        d = ImageDraw.Draw(im)
        # 7 级清晰明暗交替的立体上坡石阶（上方更亮、每级带深暖棕竖阶立面！）
        step_h = 9
        for i in range(7):
            y0 = i * step_h
            # 越靠上（海拔越高）越明亮微暖，强化坡度感！
            lift = (6 - i) * 3
            tread = (min(255, 226 + lift), min(255, 204 + lift), min(255, 168 + lift), 255)
            edge_hi = (min(255, 248 + lift), min(255, 232 + lift), min(255, 202 + lift), 255)
            riser = (128, 102, 74, 255)
            shadow = (84, 64, 44, 255)
            d.rectangle([0, y0, T - 1, y0 + 5], fill=tread)
            d.line([(0, y0), (T - 1, y0)], fill=edge_hi, width=1)
            d.rectangle([0, y0 + 6, T - 1, y0 + 7], fill=riser)
            d.line([(0, y0 + 8), (T - 1, y0 + 8)], fill=shadow, width=1)
            # 石阶砖缝（错落排列）
            seam = 20 if i % 2 == 0 else 42
            d.line([(seam, y0), (seam, y0 + 7)], fill=(154, 128, 96, 180), width=1)

        # 两侧暖金大理石低扶手护栏
        def draw_rail(x0: int):
            d.rectangle([x0, 0, x0 + 9, T - 1], fill=(236, 218, 184, 255), outline=(74, 56, 38, 255), width=2)
            d.rectangle([x0 + 2, 0, x0 + 6, T - 1], fill=(250, 238, 212, 255))
            # 扶手下端的铜灯柱头
            d.rectangle([x0 - 1, T - 12, x0 + 10, T - 2], fill=(214, 186, 144, 255), outline=(64, 46, 30, 255), width=1)
            d.ellipse([x0 + 2, T - 10, x0 + 7, T - 5], fill=(252, 214, 96, 255))

        if side in ("l", "single"):
            draw_rail(0)
        if side in ("r", "single"):
            draw_rail(T - 10)
        return im

    save_t(make_stairs_ns("l"), "stairs_ns_l")
    save_t(make_stairs_ns("r"), "stairs_ns_r")
    save_t(make_stairs_ns("single"), "stairs_ns")

    # 10. 横向盘山石阶 (stairs_ew_t / stairs_ew_b)
    def make_stairs_ew(side: str) -> Image.Image:
        im = Image.new("RGBA", (T, T), (218, 194, 158, 255))
        d = ImageDraw.Draw(im)
        step_w = 9
        for i in range(7):
            x0 = i * step_w
            tread = (232, 210, 174, 255)
            riser = (128, 102, 74, 255)
            d.rectangle([x0, 0, x0 + 5, T - 1], fill=tread)
            d.rectangle([x0 + 6, 0, x0 + 8, T - 1], fill=riser)
        if side == "t":
            d.rectangle([0, 0, T - 1, 9], fill=(236, 218, 184, 255), outline=(74, 56, 38, 255), width=2)
        else:
            d.rectangle([0, T - 10, T - 1, T - 1], fill=(236, 218, 184, 255), outline=(74, 56, 38, 255), width=2)
        return im

    save_t(make_stairs_ew("t"), "stairs_ew_t")
    save_t(make_stairs_ew("b"), "stairs_ew_b")

    # 11. 河畔区双车道暖金石拱桥 (bridge_ns_l/r, bridge_ew_t/b)
    br_base = warm_honey_stone(load_med("roads", "bridge_ns")).resize((T, T), Image.Resampling.LANCZOS)
    br_mid = warm_honey_stone(load_med("floors", "floor_base_06")).resize((T, T), Image.Resampling.LANCZOS)
    # 左右无缝双车道：左半取左护栏+右无缝衔接石板；右半镜像
    br_l = br_mid.copy()
    br_l.paste(br_base.crop((0, 0, 16, T)), (0, 0))
    br_r = br_mid.copy()
    br_r.paste(br_base.crop((T - 16, 0, T, T)), (T - 16, 0))
    save_t(br_l, "bridge_ns_l")
    save_t(br_r, "bridge_ns_r")
    save_t(br_l.rotate(-90), "bridge_ew_t")
    save_t(br_r.rotate(-90), "bridge_ew_b")


# ---------- 阿尔贝纳模块化文艺复兴建筑拼装引擎 ----------
def assemble_albena_building(
    cols: int,
    roof_mode: str,
    wall_style: str,
    door_name: str,
    win_name: str,
    *,
    stories: int = 1,
    center_gable: bool = True,
    balcony_gold: bool = False,
    banner_left: Image.Image | None = None,
    banner_right: Image.Image | None = None,
    center_sign: Image.Image | None = None,
    upper_accent: Image.Image | None = None,
    left_prop: Image.Image | None = None,
    right_prop: Image.Image | None = None,
    awning_color: tuple[int, int, int] | None = None,
    flower_boxes: bool = True,
    cypress_flank: bool = False,
    spire_top: bool = False,
) -> tuple[Image.Image, dict]:
    """
    阿尔贝纳文艺复兴阶梯山城建筑拼装引擎：
    暖蜂蜜石灰岩拱墙 + 孔雀铜绿/赤陶/宝蓝/暖金瓦顶，支持单层、双层与三层风誓塔！
    """
    T = 64
    pad_x = 46 if cypress_flank else 36
    pad_top = 110 if spire_top else (54 if stories >= 2 else 42)
    pad_bot = 22
    floor_h = int(T * 1.04)
    total_wall_h = floor_h * stories
    roof_h = int(T * (1.35 if stories >= 2 else 1.28))

    W = cols * T + pad_x * 2
    H = pad_top + roof_h + total_wall_h + pad_bot
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    # 选择底瓦再精准调色
    if roof_mode in ("patina", "cobalt"):
        r_left = tint_albena_roof(resize_px(load_med("roofs", "roof_base_07"), T, T), roof_mode)
        r_mid = tint_albena_roof(resize_px(load_med("roofs", "roof_base_08"), T, T), roof_mode)
        r_right = tint_albena_roof(resize_px(load_med("roofs", "roof_base_09"), T, T), roof_mode)
        r_gable = tint_albena_roof(load_med("roofs", "roof_base_13"), roof_mode)
    else:
        r_left = tint_albena_roof(resize_px(load_med("roofs", "roof_base_00"), T, T), roof_mode)
        r_mid = tint_albena_roof(resize_px(load_med("roofs", "roof_base_01"), T, T), roof_mode)
        r_right = tint_albena_roof(resize_px(load_med("roofs", "roof_base_02"), T, T), roof_mode)
        r_gable = tint_albena_roof(load_med("roofs", "roof_base_06"), roof_mode)

    def wall_set(style: str):
        if style == "honey_stone":
            return (
                warm_honey_stone(resize_px(load_med("walls", "wall_base_04"), T, floor_h)),
                warm_honey_stone(resize_px(load_med("walls", "wall_base_05"), T, floor_h)),
                warm_honey_stone(resize_px(load_med("walls", "wall_base_06"), T, floor_h)),
            )
        if style == "elf_arch":
            return (
                warm_honey_stone(resize_px(load_elf("walls", "wall_04"), T, floor_h)),
                warm_honey_stone(resize_px(load_elf("walls", "wall_05"), T, floor_h)),
                warm_honey_stone(resize_px(load_elf("walls", "wall_06"), T, floor_h)),
            )
        # warm_timber: 暖石底+半木上层
        return (
            warm_honey_stone(resize_px(load_med("walls", "wall_base_00"), T, floor_h)),
            warm_honey_stone(resize_px(load_med("walls", "wall_base_01"), T, floor_h)),
            warm_honey_stone(resize_px(load_med("walls", "wall_base_04"), T, floor_h)),
        )

    wall_y_top = pad_top + roof_h - 12
    base_y = wall_y_top + total_wall_h

    # 柔和山城接地阴影
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [pad_x - 10, base_y - 10, pad_x + cols * T + 10, base_y + 12],
        radius=10,
        fill=(32, 22, 14, 98),
    )
    canvas.alpha_composite(shadow)

    # 逐层拼外墙
    for st in range(stories):
        fy = wall_y_top + st * floor_h
        st_style = "honey_stone" if (stories >= 2 and st == stories - 1) else wall_style
        wp, wa, wc = wall_set(st_style)
        for c in range(cols):
            wx = pad_x + c * T
            tile = wa if (c == 0 or c == cols - 1) else (wc if c % 2 == 1 else wp)
            canvas.alpha_composite(tile, (wx, fy))

    # 多层建筑鎏金石雕腰线
    d = ImageDraw.Draw(canvas)
    for st in range(1, stories):
        by = wall_y_top + st * floor_h - 5
        d.rectangle([pad_x - 3, by, pad_x + cols * T + 3, by + 7], fill=(154, 122, 78, 255), outline=(66, 48, 30, 255))
        d.line([(pad_x - 2, by + 1), (pad_x + cols * T + 2, by + 1)], fill=(246, 224, 168, 255), width=2)

    # 屋顶两排叠瓦
    r_over = 8
    roof_w = cols * T + r_over * 2
    tile_w = int(round(roof_w / cols))
    for row in range(2):
        ry = pad_top + row * int(T * 0.56)
        for c in range(cols):
            rx = pad_x - r_over + c * tile_w
            src = r_left if c == 0 else (r_right if c == cols - 1 else r_mid)
            canvas.alpha_composite(resize_px(src, tile_w + 2, T), (rx, ry))

    door_cx = pad_x + (cols * T) // 2

    # 屋顶中央山花
    if center_gable:
        gw = int(T * (2.15 if cols >= 5 else (1.80 if cols >= 3 else 1.48)))
        gh = int(gw * r_gable.height / r_gable.width)
        gab = resize_px(r_gable, gw, gh)
        canvas.alpha_composite(gab, (door_cx - gw // 2, pad_top - 10))

    # 风誓塔专属：高耸入云的白金七议席钟楼尖塔！
    if spire_top:
        tw = 72
        tx0 = door_cx - tw // 2
        # 塔身段
        d.rectangle([tx0, 38, tx0 + tw, pad_top + 18], fill=(234, 216, 184, 255), outline=(66, 48, 32, 255), width=2)
        # 塔身三连拱窗
        for wx in (door_cx - 22, door_cx - 6, door_cx + 10):
            d.rounded_rectangle([wx, 54, wx + 12, 82], radius=5, fill=(76, 124, 168, 255), outline=(64, 46, 30, 255), width=2)
            d.rectangle([wx + 2, 58, wx + 10, 78], fill=(252, 222, 132, 255))
        # 孔雀铜绿尖顶 + 鎏金誓约星尖！
        d.polygon([(door_cx, 4), (tx0 - 6, 42), (tx0 + tw + 6, 42)], fill=(48, 132, 124, 255), outline=(36, 42, 38, 255))
        d.polygon([(door_cx, 8), (tx0 + 8, 40), (door_cx, 40)], fill=(84, 174, 162, 255))
        # 金色尖顶与风标
        d.line([(door_cx, 0), (door_cx, 12)], fill=(246, 206, 86, 255), width=3)
        d.ellipse([door_cx - 5, 6, door_cx + 5, 16], fill=(255, 228, 114, 255), outline=(96, 62, 22, 255))

    # 窗户
    win_src = load_med("windows", win_name) if win_name.startswith("win_base") or win_name.startswith("win_ext") else load_elf("windows", win_name)
    win_im = resize_px(win_src, 34, 44)
    ground_y = wall_y_top + (stories - 1) * floor_h

    for st in range(stories):
        fy = wall_y_top + st * floor_h
        for c in range(cols):
            cx = pad_x + c * T + T // 2
            if st == stories - 1 and abs(cx - door_cx) < int(T * 0.60):
                continue
            if st == 0 and upper_accent is not None and abs(cx - door_cx) < int(T * 0.55):
                continue
            canvas.alpha_composite(win_im, (cx - 17, fy + 10))

    if upper_accent is not None:
        aw = int(T * 0.85)
        ah = int(aw * upper_accent.height / upper_accent.width)
        canvas.alpha_composite(resize_px(upper_accent, aw, ah), (door_cx - aw // 2, wall_y_top + max(2, (floor_h - ah) // 2)))

    # 一层大门
    door_src = load_med("doors", door_name) if door_name.startswith("door_base") or door_name.startswith("door_ext") else load_elf("doors", door_name)
    dw = 48 if cols >= 3 else 44
    dh = min(int(dw * door_src.height / door_src.width), floor_h - 2)
    canvas.alpha_composite(resize_px(door_src, dw, dh), (door_cx - dw // 2, base_y - dh + 2))

    # 商铺彩色遮阳篷（左侧窗上，浓浓自由联邦商街风！）
    if awning_color is not None and cols >= 3:
        ax0, ay0, ax1, ay1 = pad_x + 4, ground_y + 2, pad_x + T + 4, ground_y + 22
        for k in range(5):
            sx0 = ax0 + (ax1 - ax0) * k / 5
            sx1 = ax0 + (ax1 - ax0) * (k + 1) / 5
            col = (*awning_color, 255) if k % 2 == 0 else (248, 238, 214, 255)
            d.rectangle([sx0, ay0, sx1, ay1], fill=col)
        d.rectangle([ax0, ay0, ax1, ay1], outline=(54, 34, 18, 255), width=2)

    # 两侧挂旗（蓝金/红金联邦旗）
    if banner_left is not None and cols >= 3:
        bh = 44
        bw = max(18, int(bh * banner_left.width / banner_left.height))
        bi = resize_px(banner_left, bw, bh)
        off = int(T * 0.64)
        canvas.alpha_composite(bi, (door_cx - off - bw // 2, ground_y + 8))
        br = resize_px(banner_right or banner_left, bw, bh)
        canvas.alpha_composite(br, (door_cx + off - bw // 2, ground_y + 8))

    # 门顶招牌
    if center_sign is not None:
        sh = 32
        sw = max(24, int(sh * center_sign.width / center_sign.height))
        sy = ground_y - 22 if stories == 1 else (ground_y - 16)
        canvas.alpha_composite(resize_px(center_sign, sw, sh), (door_cx - sw // 2, sy))

    # 门前花箱与暖灯
    if flower_boxes:
        fb = resize_px(load_med("nature", "nat_base_00"), 34, 22)
        canvas.alpha_composite(fb, (pad_x + 8, base_y - 20))
        canvas.alpha_composite(fb, (pad_x + cols * T - 42, base_y - 20))

    if balcony_gold:
        lamp = resize_px(load_med("signs_props", "prop_base_12"), 24, 38)
        canvas.alpha_composite(lamp, (door_cx - int(T * 0.56) - 12, base_y - 38))
        canvas.alpha_composite(lamp, (door_cx + int(T * 0.56) - 12, base_y - 38))

    # 两侧修长意大利柏树护卫（风誓塔/豪宅专属）
    if cypress_flank:
        cyp = resize_px(make_cypress_tree(0), 34, 68)
        canvas.alpha_composite(cyp, (pad_x - 28, base_y - 64))
        canvas.alpha_composite(cyp, (pad_x + cols * T - 6, base_y - 64))

    # 左右门前道具（酒桶/画架/货箱等）
    if left_prop is not None:
        ph = min(46, left_prop.height)
        pw = int(ph * left_prop.width / left_prop.height)
        canvas.alpha_composite(resize_px(left_prop, pw, ph), (pad_x - pw // 2 + 6, base_y - ph + 4))
    if right_prop is not None:
        ph = min(46, right_prop.height)
        pw = int(ph * right_prop.width / right_prop.height)
        canvas.alpha_composite(resize_px(right_prop, pw, ph), (pad_x + cols * T - pw // 2 - 6, base_y - ph + 4))

    bbox = canvas.getbbox()
    x0, y0, x1, y1 = bbox
    cx0, cy0, cx1, cy1 = max(0, x0 - 2), max(0, y0 - 2), min(W, x1 + 2), min(H, y1 + 2)
    trimmed = canvas.crop((cx0, cy0, cx1, cy1))
    tw, th = trimmed.size
    anchor = {
        "doorAnchorX": round((door_cx - cx0) / tw, 4),
        "doorAnchorY": round((base_y - cy0) / th, 4),
        "width": tw,
        "height": th,
    }
    return trimmed, anchor


def build_albena_props(prop_dir: Path):
    prop_dir.mkdir(parents=True, exist_ok=True)

    def save_p(im: Image.Image, name: str):
        trim_alpha(im, pad=2).save(prop_dir / f"{name}.webp", "WEBP", quality=92)

    save_p(make_cypress_tree(0), "cypress_0")
    save_p(make_cypress_tree(1), "cypress_1")
    save_p(make_grape_trellis(), "vine_trellis")
    save_p(load_med("nature", "nat_base_07"), "tree_olive")
    save_p(make_market_tent((192, 74, 48)), "stall_tent_0")   # 赤陶红白自由集市篷
    save_p(make_market_tent((46, 98, 168)), "stall_tent_1")   # 联邦宝蓝白条纹篷
    save_p(warm_honey_stone(load_med("special", "fountain_stone")), "fountain_albena")
    save_p(warm_honey_stone(load_med("special", "city_gate")), "city_gate_albena")
    save_p(load_elf("furniture", "furn_12"), "barrel_wine")
    save_p(load_med("nature", "nat_ext_13"), "crate_trade")
    save_p(load_med("nature", "nat_ext_15"), "cart_wine")
    save_p(load_med("nature", "nat_base_00"), "flowerbox_0")
    save_p(load_med("nature", "nat_base_01"), "flowerbox_1")
    save_p(load_med("nature", "nat_base_03"), "bush_flower")
    save_p(load_elf("nature", "nat_05"), "bush_wisteria")
    save_p(load_med("special", "spec_ext_06"), "notice_board")
    save_p(load_med("nature", "nat_ext_09"), "fence_stone")


def main():
    bldg_dir = OUT / "buildings"
    bldg_dir.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)

    anchors: dict[str, dict] = {}
    built: list[tuple[str, Image.Image, dict]] = []

    def reg(key: str, im: Image.Image, anc: dict):
        im.save(bldg_dir / f"{key}.webp", "WEBP", quality=92)
        anchors[key] = anc
        built.append((key, im, anc))

    ban_blue = load_med("signs_props", "banner_ext_01")
    ban_red = load_med("signs_props", "prop_base_08")
    ban_gold = load_med("signs_props", "banner_ext_02")
    sign_mug = load_med("signs_props", "prop_base_00")
    sign_anvil = load_med("signs_props", "prop_base_01")
    sign_bag = load_med("signs_props", "prop_base_03")
    sign_potion = load_med("signs_props", "prop_base_02")
    barrels = load_elf("furniture", "furn_12")
    crates = load_med("nature", "nat_ext_13")
    stained = load_elf("special", "spec_03")
    dice_sign = make_dice_sign()
    easel = make_painter_easel()
    vine = make_grape_trellis()

    # ========== 1. 阿尔贝纳 4 大 AI 精绘超级地标建筑（同步入库 modular/medieval/！） ==========
    landmarks_im = extract_albena_landmarks_to_modular()
    # 1.1 風誓塔 (正南拱门居中底缘)
    im = landmarks_im["windoath_tower"]
    reg("bldg_windoath_tower", im, {"doorAnchorX": 0.50, "doorAnchorY": 0.96, "width": im.width, "height": im.height})
    # 1.2 黃金骰子賭場 (宝蓝金顶 + 双骰子金匾 + 白石台阶正中)
    im = landmarks_im["golden_dice"]
    reg("bldg_golden_dice", im, {"doorAnchorX": 0.50, "doorAnchorY": 0.95, "width": im.width, "height": im.height})
    # 1.3 河畔的畫室 (赤陶瓦 + 四画架 + 拱门正中)
    im = landmarks_im["riverside_atelier"]
    reg("bldg_atelier", im, {"doorAnchorX": 0.50, "doorAnchorY": 0.93, "width": im.width, "height": im.height})
    # 1.4 白鸛幣聯邦釀酒交易所 (孔雀铜绿顶 + 葡萄藤 + 酒桶 + 拱门偏中)
    im = landmarks_im["winery_exchange"]
    reg("bldg_winery_exchange", im, {"doorAnchorX": 0.49, "doorAnchorY": 0.95, "width": im.width, "height": im.height})

    # ========== 2. 全部 13 栋功能设施（统一阿尔贝纳文艺复兴暖石+铜绿/赤陶/宝蓝顶！） ==========
    # Gate 6 设施
    im, anc = assemble_albena_building(
        5, "cobalt", "honey_stone", "door_base_02", "win_base_01",
        stories=2, balcony_gold=True, banner_left=ban_blue, banner_right=ban_blue,
        left_prop=crates, right_prop=load_med("special", "spec_ext_06"),
    )
    reg("bldg_al_guild", im, anc)

    im, anc = assemble_albena_building(
        4, "terracotta", "warm_timber", "door_base_01", "win_base_01",
        stories=2, balcony_gold=True, awning_color=(192, 74, 48),
        left_prop=barrels, right_prop=crates,
    )
    reg("bldg_al_inn", im, anc)

    im, anc = assemble_albena_building(
        4, "patina", "warm_timber", "door_base_02", "win_base_01",
        stories=1, balcony_gold=True, center_sign=sign_mug, awning_color=(46, 128, 114),
        left_prop=barrels, right_prop=vine,
    )
    reg("bldg_al_tavern", im, anc)

    im, anc = assemble_albena_building(
        3, "terracotta", "honey_stone", "door_base_00", "win_base_00",
        stories=1, balcony_gold=False, center_sign=sign_anvil,
        left_prop=crates, right_prop=barrels,
    )
    reg("bldg_al_smithy", im, anc)

    im, anc = assemble_albena_building(
        3, "patina", "honey_stone", "door_base_03", "win_base_02",
        stories=1, awning_color=(168, 72, 138), flower_boxes=True,
        banner_left=ban_red, banner_right=ban_red,
    )
    reg("bldg_al_tailor", im, anc)

    im, anc = assemble_albena_building(
        3, "amber", "honey_stone", "door_base_01", "win_base_03",
        stories=1, balcony_gold=True, left_prop=crates,
    )
    reg("bldg_al_carver", im, anc)

    # Market 6 设施
    im, anc = assemble_albena_building(
        4, "amber", "honey_stone", "door_base_02", "win_base_02",
        stories=2, center_sign=sign_bag, awning_color=(46, 98, 168),
        left_prop=crates, right_prop=barrels,
    )
    reg("bldg_al_shop", im, anc)

    im, anc = assemble_albena_building(
        4, "cobalt", "elf_arch", "door_base_03", "win_base_01",
        stories=2, balcony_gold=True, banner_left=ban_red, banner_right=ban_red,
        flower_boxes=True,
    )
    reg("bldg_al_brothel", im, anc)

    im, anc = assemble_albena_building(
        3, "cobalt", "honey_stone", "door_00", "win_03",
        stories=2, balcony_gold=True, center_sign=sign_potion, upper_accent=stained,
    )
    reg("bldg_al_magic", im, anc)

    im, anc = assemble_albena_building(
        3, "patina", "elf_arch", "door_00", "win_03",
        stories=2, balcony_gold=True, awning_color=(46, 98, 168),
    )
    reg("bldg_al_jeweler", im, anc)

    im, anc = assemble_albena_building(
        3, "terracotta", "warm_timber", "door_base_03", "win_base_00",
        stories=1, balcony_gold=True, banner_left=ban_red, banner_right=ban_red,
    )
    reg("bldg_al_tattoo", im, anc)

    im, anc = assemble_albena_building(
        3, "cobalt", "honey_stone", "door_base_00", "win_base_03",
        stories=1, left_prop=barrels, flower_boxes=False,
    )
    reg("bldg_al_informant", im, anc)

    # River 1 设施：和風神殿（5格双层白金孔雀铜绿大殿！）
    im, anc = assemble_albena_building(
        5, "patina", "elf_arch", "door_00", "win_03",
        stories=2, balcony_gold=True, cypress_flank=True,
        upper_accent=stained, banner_left=ban_gold, banner_right=ban_gold,
    )
    reg("bldg_al_temple", im, anc)

    # ========== 3. 13 款阿尔贝纳阶梯山城连片商宅、酒坊屋、观景豪宅与待售屋 ==========
    house_specs = [
        # 2格紧凑山城联排（单层 & 双层，形成封面级密集阶梯天际线！）
        ("bldg_al_row_patina_1", 2, "patina", "honey_stone", "door_base_01", "win_base_02", 1, False, None),
        ("bldg_al_row_terra_1", 2, "terracotta", "warm_timber", "door_base_00", "win_base_01", 1, False, None),
        ("bldg_al_row_cobalt_1", 2, "cobalt", "honey_stone", "door_base_01", "win_base_03", 1, False, None),
        ("bldg_al_row_amber_1", 2, "amber", "warm_timber", "door_base_00", "win_base_02", 1, False, None),
        ("bldg_al_row_patina_2", 2, "patina", "honey_stone", "door_base_01", "win_base_01", 2, True, None),
        ("bldg_al_row_terra_2", 2, "terracotta", "honey_stone", "door_base_02", "win_base_02", 2, False, None),
        # 3格山腰酒坊屋 & 石阶商居（带遮阳篷/酒桶！）
        ("bldg_al_house_patina", 3, "patina", "honey_stone", "door_base_01", "win_base_02", 1, False, (46, 128, 114)),
        ("bldg_al_house_terra", 3, "terracotta", "warm_timber", "door_base_02", "win_base_01", 1, False, (192, 74, 48)),
        ("bldg_al_house_winery", 3, "amber", "honey_stone", "door_base_01", "win_base_01", 2, True, None),
        ("bldg_al_house_cobalt", 3, "cobalt", "elf_arch", "door_base_01", "win_base_03", 2, True, (46, 98, 168)),
        # 4格双层文艺复兴联邦庄园与待售精装宅
        ("bldg_al_villa_patina", 4, "patina", "elf_arch", "door_00", "win_base_02", 2, True, None),
        ("bldg_al_villa_terra", 4, "terracotta", "honey_stone", "door_base_02", "win_base_01", 2, True, None),
        ("bldg_al_lot_house", 3, "patina", "elf_arch", "door_base_02", "win_base_02", 2, True, (192, 74, 48)),
    ]
    for key, cols, rmode, wstyle, dname, wname, st, gold, awn in house_specs:
        im, anc = assemble_albena_building(
            cols, rmode, wstyle, dname, wname,
            stories=st, balcony_gold=gold, awning_color=awn,
            cypress_flank=(cols == 4),
            left_prop=(barrels if key == "bldg_al_house_winery" else None),
            right_prop=(vine if key == "bldg_al_house_winery" else None),
        )
        reg(key, im, anc)

    (OUT / "anchors.json").write_text(json.dumps(anchors, indent=2, ensure_ascii=False), encoding="utf-8")
    build_albena_tiles(OUT / "tiles")
    build_albena_props(OUT / "props")

    # ========== 4. 渲染完整审计大图 scripts/_preview/albena_kit_audit.png ==========
    cols_n = 5
    cell_w, cell_h = 310, 220
    rows_n = (len(built) + cols_n - 1) // cols_n
    audit = Image.new("RGBA", (cols_n * cell_w + 40, rows_n * cell_h + 250), (242, 234, 218, 255))
    draw = ImageDraw.Draw(audit)
    for idx, (key, im, anc) in enumerate(built):
        r, c = divmod(idx, cols_n)
        cx, cy = 20 + c * cell_w, 20 + r * cell_h
        draw.rectangle([cx + 4, cy + 4, cx + cell_w - 6, cy + cell_h - 6], fill=(228, 218, 198, 255), outline=(156, 134, 102, 255))
        sc = min((cell_w - 24) / im.width, (cell_h - 36) / im.height, 1.0)
        nw, nh = max(1, int(im.width * sc)), max(1, int(im.height * sc))
        disp = resize_px(im, nw, nh)
        px = cx + (cell_w - nw) // 2
        py = cy + cell_h - 12 - nh
        audit.alpha_composite(disp, (px, py))
        ax = px + int(nw * anc["doorAnchorX"])
        ay = py + int(nh * anc["doorAnchorY"])
        draw.line([(ax - 7, ay), (ax + 7, ay)], fill=(230, 36, 36, 255), width=2)
        draw.line([(ax, ay - 7), (ax, ay + 7)], fill=(230, 36, 36, 255), width=2)
        draw.text((cx + 10, cy + 8), f"{key} ({im.width}x{im.height})", fill=(54, 38, 22, 255))

    py0 = rows_n * cell_h + 26
    draw.text((24, py0 - 18), "Albena Terraced Wall, 7-Step Stairs, Bridges & Props:", fill=(54, 38, 22, 255))
    tx = 24
    for tn in ("terrace_wall_0", "terrace_wall_1", "terrace_pillar", "stairs_ns_l", "stairs_ns_r", "stairs_ew_t", "stairs_ew_b", "bridge_ns_l", "bridge_ns_r", "stone_0", "plaza_1", "carpet_0", "water_0"):
        tim = Image.open(OUT / "tiles" / f"{tn}.webp").convert("RGBA")
        audit.alpha_composite(tim, (tx, py0 + 6))
        draw.text((tx, py0 + 74), tn[:11], fill=(54, 38, 22, 255))
        tx += 76

    px = 24
    for pn in ("cypress_0", "cypress_1", "vine_trellis", "stall_tent_0", "stall_tent_1", "fountain_albena", "city_gate_albena", "cart_wine"):
        pim = Image.open(OUT / "props" / f"{pn}.webp").convert("RGBA")
        sc = min(96 / pim.width, 108 / pim.height, 1.0)
        dp = resize_px(pim, max(1, int(pim.width * sc)), max(1, int(pim.height * sc)))
        audit.alpha_composite(dp, (px, py0 + 210 - dp.height))
        draw.text((px, py0 + 214), pn[:13], fill=(54, 38, 22, 255))
        px += max(dp.width, 82) + 14

    out_audit = PREVIEW / "albena_kit_audit.png"
    audit.save(out_audit)
    print(f"Built {len(built)} Albena buildings + terraced walls + stairs + props -> {out_audit}")


if __name__ == "__main__":
    main()
