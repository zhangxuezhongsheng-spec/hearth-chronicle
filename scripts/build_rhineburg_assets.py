"""
莱茵堡（Rhineburg，莱茵帝国军事王都）专属铁血棱堡像素资产构建器。
呼应世界书设定：
- 六角星形石造军事棱堡＋莱茵河穿城＋双石拱桥；
- 冷峻青灰花岗岩＋铁黑板岩瓦＋普鲁士深蓝（帝国双头鹰军色）＋锻钢古铜饰件；
- 抠取并入库 8 件新生成的莱茵堡核心军事地标与城防重器至 public/sprites/modular/medieval/：
  1. rhine_knight_academy（骑士学院主楼）
  2. rhine_imperial_armory（帝国军械院・龙息锻炉堡）
  3. rhine_citadel_palace（帝国议会皇宫主殿）
  4. rhine_mage_academy（帝国法师学院尖塔）
  5. rhine_fortress_gate（莱茵瓮城重装城门）
  6. rhine_bastion_tower（沃邦棱堡箭塔碉楼）
  7. rhine_parade_dais（帝国检阅台与双头鹰纪念碑）
  8. rhine_barracks（帝国骑士营房长屋）
- 基于素材池重着色＋模块拼装全套 34 栋莱茵堡冷青岩商业/军事/勋贵/市民建筑、22 件军事道具与 26 块冷青岩地砖，
  导出精确门锚 public/sprites/rhineburg/anchors.json 与审核图 scripts/_preview/rhineburg_kit_audit.png。
"""
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
BRAIN = Path(r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d")
MED = ROOT / "public" / "sprites" / "modular" / "medieval"
SORIEL = ROOT / "public" / "sprites" / "soriel"
DAWN = ROOT / "public" / "sprites" / "dawnlight"
ALBENA = ROOT / "public" / "sprites" / "albena"
OUT = ROOT / "public" / "sprites" / "rhineburg"
PREVIEW = ROOT / "scripts" / "_preview"

LANDMARKS_SHEET = BRAIN / "rhineburg_imperial_buildings_spritesheet_1796436627430.jpg"
FORTRESS_SHEET = BRAIN / "rhineburg_fortress_spritesheet_1796436626709.jpg"


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def extract_navy_bg_piece(im: Image.Image, tol: float = 16.0) -> Image.Image:
    """
    从纯平深藏青背景 (实测四边波动 max <= 11.2) 仅从画布四边发起严格外部 BFS 泛洪去背。
    - 严控欧氏距离 <= tol (16) 且三通道偏差均受限，绝不穿透黑色像素描边；
    - 彻底杜绝深铁灰/深蓝灰屋顶（如帝国军械库右坡屋顶、魔法学院深蓝尖顶）被误抠穿洞。
    """
    rgba = im.convert("RGBA")
    arr = np.array(rgba, dtype=np.int16)
    h, w, _ = arr.shape
    border = np.concatenate([arr[0, :, :3], arr[h - 1, :, :3], arr[:, 0, :3], arr[:, w - 1, :3]], axis=0)
    bg = np.median(border, axis=0)
    diff = arr[:, :, :3] - bg[None, None, :]
    dist = np.sqrt(np.sum(diff * diff, axis=2))
    is_bg = (
        (dist <= tol)
        & (np.abs(diff[:, :, 0]) <= 13)
        & (np.abs(diff[:, :, 1]) <= 13)
        & (np.abs(diff[:, :, 2]) <= 15)
    )

    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg[0, x]:
            vis[0, x] = True
            q.append((x, 0))
        if is_bg[h - 1, x]:
            vis[h - 1, x] = True
            q.append((x, h - 1))
    for y in range(h):
        if is_bg[y, 0] and not vis[y, 0]:
            vis[y, 0] = True
            q.append((0, y))
        if is_bg[y, w - 1] and not vis[y, w - 1]:
            vis[y, w - 1] = True
            q.append((w - 1, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx] and is_bg[ny, nx]:
                vis[ny, nx] = True
                q.append((nx, ny))

    out = arr.copy()
    out[vis, 3] = 0

    # 仅清理紧贴背景且带有明显背景藏青偏色 (B-R >= 12) 的 1px 抗锯齿杂边，绝不伤及黑描边与深灰瓦片
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    soft = (dist <= tol + 8.0) & ((arr[:, :, 2] - arr[:, :, 0]) >= 12) & (lum >= 24) & (~vis)
    pad = np.pad(vis, 1, mode="constant", constant_values=True)
    adj = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    out[soft & adj, 3] = 0
    return trim_alpha(Image.fromarray(out.astype(np.uint8), "RGBA"), pad=2)


def extract_rhine_sheets_to_modular() -> dict[str, Image.Image]:
    """提取 2 张 2x2 莱茵堡专属军事像素图集（共 8 件），并同步归档进 modular/medieval/ + manifest.json。"""
    s1 = Image.open(LANDMARKS_SHEET).convert("RGBA")
    s2 = Image.open(FORTRESS_SHEET).convert("RGBA")
    w1, h1 = s1.size
    w2, h2 = s2.size

    specs = [
        ("rhine_knight_academy", "reference_buildings", s1, (0, 0, w1 // 2, h1 // 2), 400),
        ("rhine_imperial_armory", "reference_buildings", s1, (w1 // 2, 0, w1, h1 // 2), 410),
        ("rhine_citadel_palace", "reference_buildings", s1, (0, h1 // 2, w1 // 2, h1), 420),
        ("rhine_mage_academy", "reference_buildings", s1, (w1 // 2, h1 // 2, w1, h1), 390),
        ("rhine_fortress_gate", "special", s2, (0, 0, w2 // 2, h2 // 2), 360),
        ("rhine_bastion_tower", "special", s2, (w2 // 2, 0, w2, h2 // 2), 260),
        ("rhine_parade_dais", "special", s2, (0, h2 // 2, w2 // 2, h2), 320),
        ("rhine_barracks", "reference_buildings", s2, (w2 // 2, h2 // 2, w2, h2), 360),
    ]

    mf_path = ROOT / "public" / "sprites" / "modular" / "manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    existing = {(it["style"], it["category"], it["name"]) for it in mf["items"]}

    extracted: dict[str, Image.Image] = {}
    for name, cat, sheet, box, target_w in specs:
        piece = extract_navy_bg_piece(sheet.crop(box))
        if piece.width > target_w:
            piece = resize_px(piece, target_w, int(round(piece.height * target_w / piece.width)))
        extracted[name] = piece
        dest_dir = MED / cat
        dest_dir.mkdir(parents=True, exist_ok=True)
        piece.save(dest_dir / f"{name}.webp", "WEBP", quality=92)
        if ("medieval", cat, name) not in existing:
            mf["items"].append({
                "style": "medieval",
                "category": cat,
                "name": name,
                "path": f"sprites/modular/medieval/{cat}/{name}.webp",
                "width": piece.width,
                "height": piece.height,
            })
            existing.add(("medieval", cat, name))

    mf["total"] = len(mf["items"])
    mf_path.write_text(json.dumps(mf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return extracted


# ---------- 莱茵堡铁血冷青岩精准平滑重调色引擎（无高度硬切分界线、绝不把石墙染成纯蓝/纯红） ----------
def _rgb_to_hsv_np(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """向量化 RGB [0..1] -> HSV (H in [0,360), S in [0,1], V in [0,1])."""
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    df = mx - mn
    h = np.zeros_like(mx)
    nz = df > 1e-6
    rm = nz & (mx == r)
    gm = nz & (mx == g) & (~rm)
    bm = nz & (~rm) & (~gm)
    h[rm] = (60.0 * ((g[rm] - b[rm]) / df[rm])) % 360.0
    h[gm] = 60.0 * ((b[gm] - r[gm]) / df[gm]) + 120.0
    h[bm] = 60.0 * ((r[bm] - g[bm]) / df[bm]) + 240.0
    s = np.where(mx > 1e-6, df / np.maximum(mx, 1e-6), 0.0)
    return h, s, mx


def _hsv_to_rgb_np(h: np.ndarray, s: np.ndarray, v: np.ndarray) -> np.ndarray:
    """向量化 HSV -> RGB [0..1]."""
    c = v * s
    hp = (h % 360.0) / 60.0
    x = c * (1.0 - np.abs(hp % 2.0 - 1.0))
    m = v - c
    z = np.zeros_like(c)
    r1 = np.where(hp < 1, c, np.where(hp < 2, x, np.where(hp < 3, z, np.where(hp < 4, z, np.where(hp < 5, x, c)))))
    g1 = np.where(hp < 1, x, np.where(hp < 2, c, np.where(hp < 3, c, np.where(hp < 4, x, np.where(hp < 5, z, z)))))
    b1 = np.where(hp < 1, z, np.where(hp < 2, z, np.where(hp < 3, x, np.where(hp < 4, c, np.where(hp < 5, c, x)))))
    return np.stack([np.clip(r1 + m, 0.0, 1.0), np.clip(g1 + m, 0.0, 1.0), np.clip(b1 + m, 0.0, 1.0)], axis=-1)


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def cool_granite_building(im: Image.Image, roof_tone: str = "keep", keep_warm_windows: bool = True) -> Image.Image:
    """
    全局连续、无 Y 坐标硬切线的莱茵堡花岗岩冷色调重铸：
    1. 整栋建筑从屋顶到地基采用统一的冷峻花岗岩色温偏移（温和去暖黄、提钢青灰），
       杜绝上半截一种颜色、下半截另一种颜色的阴阳割裂；
    2. 完整保护明亮的暖橘灯火窗户与金饰高光；
    3. 仅当 roof_tone 指定为 navy / crimson / slate / steel 时，才对原本已属于高饱和彩瓦
       （纯蓝/纯紫/纯红瓦片，严格排除米黄/褐石墙与木门）做平滑色相迁移与降饱和沉稳化。
    """
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    rgb = arr[:, :, :3] / 255.0
    a = arr[:, :, 3]
    valid = a > 20

    h, s, v = _rgb_to_hsv_np(rgb)

    # 1. 平滑保护温暖灯火与火光 (橙黄高亮区)
    if keep_warm_windows:
        glow_h = _smoothstep(14.0, 26.0, h) * (1.0 - _smoothstep(52.0, 66.0, h))
        glow_w = glow_h * _smoothstep(0.36, 0.56, s) * _smoothstep(0.56, 0.76, v)
    else:
        glow_w = np.zeros_like(v)

    # 2. 全建筑统一石材/暗部冷青灰花岗岩化（低中饱和度石墙从头到脚一致降温，绝不发荧光蓝）
    #    对米白/米黄石墙 (h in 18..62, s < 0.45) 也一并温和去黄转为冷青灰花岗岩
    warm_stone_h = _smoothstep(15.0, 25.0, h) * (1.0 - _smoothstep(56.0, 72.0, h))
    is_neutral = 1.0 - _smoothstep(0.18, 0.36, s)
    is_warm_stone = warm_stone_h * (1.0 - _smoothstep(0.32, 0.52, s)) * _smoothstep(0.28, 0.48, v)
    stone_w = np.clip(np.maximum(is_neutral, is_warm_stone) * (1.0 - glow_w), 0.0, 1.0)

    # 花岗岩目标色：保持原始明度与纹理，仅去黄并微偏冷钢青 (RGB 轻度冷化)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    granite_rgb = np.stack([
        np.clip(lum * 0.88 + 0.015, 0.0, 1.0),
        np.clip(lum * 0.93 + 0.022, 0.0, 1.0),
        np.clip(lum * 1.02 + 0.036, 0.0, 1.0),
    ], axis=-1)
    # 与原色平滑融合（78% 冷花岗岩 + 22% 原微色差，保留石材丰富层次而非死灰）
    graded_rgb = rgb * (1.0 - 0.78 * stone_w[:, :, None]) + granite_rgb * (0.78 * stone_w[:, :, None])

    # 3. 精准彩瓦调色（绝不碰低饱和石墙与暖黄/棕木墙！只选原本高饱和的蓝/紫/红屋瓦）
    if roof_tone != "keep":
        h2, s2, v2 = _rgb_to_hsv_np(graded_rgb)
        # 仅选中原图中明显的蓝瓦 (188..258)、紫瓦 (258..325) 或正红瓦 (338..360 or 0..14)
        blue_mask = _smoothstep(182.0, 198.0, h) * (1.0 - _smoothstep(255.0, 272.0, h)) * _smoothstep(0.26, 0.42, s)
        purple_mask = _smoothstep(255.0, 272.0, h) * (1.0 - _smoothstep(322.0, 338.0, h)) * _smoothstep(0.24, 0.40, s)
        red_h = np.maximum(_smoothstep(332.0, 346.0, h), 1.0 - _smoothstep(10.0, 20.0, h))
        red_mask = red_h * _smoothstep(0.32, 0.48, s)
        roof_w = np.clip(np.maximum(np.maximum(blue_mask, purple_mask), red_mask) * (1.0 - glow_w), 0.0, 1.0)

        if roof_tone == "navy":
            th = np.full_like(h2, 218.0)
            ts = np.clip(s2 * 0.82, 0.22, 0.56)
            tv = np.clip(v2 * 0.86, 0.0, 0.78)
        elif roof_tone == "crimson":
            th = np.full_like(h2, 354.0)
            ts = np.clip(s2 * 0.86, 0.28, 0.62)
            tv = np.clip(v2 * 0.88, 0.0, 0.78)
        elif roof_tone == "slate":
            th = np.full_like(h2, 214.0)
            ts = np.clip(s2 * 0.26, 0.06, 0.22)
            tv = np.clip(v2 * 0.78, 0.0, 0.68)
        elif roof_tone == "steel":
            th = np.full_like(h2, 202.0)
            ts = np.clip(s2 * 0.40, 0.10, 0.30)
            tv = np.clip(v2 * 0.84, 0.0, 0.72)
        else:
            th, ts, tv = h2, s2, v2

        target_rgb = _hsv_to_rgb_np(th, ts, tv)
        graded_rgb = graded_rgb * (1.0 - roof_w[:, :, None]) + target_rgb * roof_w[:, :, None]

    # 4. 整体轻度沉稳收敛（避免非石墙的高饱和杂色跳戏）
    hf, sf, vf = _rgb_to_hsv_np(graded_rgb)
    sf_calm = sf * (1.0 - 0.14 * (1.0 - glow_w))
    final_rgb = _hsv_to_rgb_np(hf, sf_calm, vf)

    out = arr.copy()
    out[:, :, :3] = np.where(valid[:, :, None], np.clip(final_rgb * 255.0, 0, 255), arr[:, :, :3])
    return Image.fromarray(out.astype(np.uint8), "RGBA")


# ---------- 莱茵堡专属军事小道具像素精绘 ----------
def make_imperial_banner_prop(color: str = "navy") -> Image.Image:
    im = Image.new("RGBA", (44, 88), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 石底座与铁杆
    d.rounded_rectangle([14, 74, 30, 84], radius=3, fill=(96, 108, 122, 255), outline=(22, 26, 34, 255), width=2)
    d.rectangle([20, 10, 24, 76], fill=(78, 86, 98, 255), outline=(20, 22, 28, 255), width=1)
    # 矛尖金饰
    d.polygon([(22, 2), (27, 11), (17, 11)], fill=(235, 196, 86, 255), outline=(36, 26, 14, 255))
    d.rectangle([9, 14, 35, 17], fill=(120, 128, 140, 255), outline=(22, 24, 30, 255))
    # 垂挂军旗
    fill = (30, 56, 112, 255) if color == "navy" else (136, 30, 32, 255)
    hi = (48, 82, 148, 255) if color == "navy" else (172, 46, 46, 255)
    pts = [(11, 17), (33, 17), (33, 58), (22, 68), (11, 58)]
    d.polygon(pts, fill=fill, outline=(18, 20, 26, 255))
    d.rectangle([13, 19, 17, 56], fill=hi)
    # 金边与双头鹰徽
    d.line([(13, 19), (31, 19)], fill=(238, 198, 88, 255), width=2)
    d.polygon([(22, 28), (29, 36), (25, 42), (28, 48), (22, 44), (16, 48), (19, 42), (15, 36)], fill=(242, 202, 86, 255))
    return im


def make_iron_brazier_prop() -> Image.Image:
    im = Image.new("RGBA", (42, 68), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 青灰石墩
    d.rounded_rectangle([9, 46, 33, 64], radius=3, fill=(102, 114, 128, 255), outline=(24, 28, 36, 255), width=2)
    d.rectangle([12, 49, 30, 52], fill=(144, 158, 172, 255))
    # 黑铁火盆脚与碗
    d.polygon([(8, 28), (34, 28), (29, 46), (13, 46)], fill=(48, 52, 60, 255), outline=(16, 18, 22, 255))
    d.rectangle([7, 25, 35, 30], fill=(74, 80, 90, 255), outline=(16, 18, 22, 255))
    # 炽烈火焰
    d.polygon([(21, 5), (30, 22), (26, 26), (16, 26), (12, 22)], fill=(246, 120, 32, 255), outline=(112, 34, 14, 255))
    d.polygon([(21, 11), (26, 23), (16, 23)], fill=(255, 220, 96, 255))
    return im


def make_training_dummy_prop() -> Image.Image:
    im = Image.new("RGBA", (48, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 十字木桩与稻草靶身
    d.ellipse([12, 52, 36, 60], fill=(64, 52, 38, 180))
    d.rectangle([21, 16, 27, 56], fill=(116, 82, 48, 255), outline=(34, 22, 14, 255), width=2)
    d.rectangle([8, 24, 40, 30], fill=(124, 88, 52, 255), outline=(34, 22, 14, 255), width=2)
    # 绑绳稻草躯干与铁盔头
    d.rounded_rectangle([16, 21, 32, 42], radius=4, fill=(196, 164, 98, 255), outline=(58, 42, 22, 255), width=2)
    d.line([(17, 28), (31, 28)], fill=(124, 84, 42, 255), width=2)
    d.line([(17, 35), (31, 35)], fill=(124, 84, 42, 255), width=2)
    d.ellipse([17, 7, 31, 22], fill=(108, 120, 134, 255), outline=(24, 28, 36, 255), width=2)
    d.rectangle([16, 14, 32, 17], fill=(62, 70, 82, 255))
    # 挂一面演武蓝盾
    d.polygon([(31, 24), (42, 24), (42, 35), (36, 40), (31, 35)], fill=(38, 66, 120, 255), outline=(20, 22, 28, 255))
    return im


def make_archery_target_prop() -> Image.Image:
    im = Image.new("RGBA", (54, 62), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 三脚木架
    d.line([(27, 10), (10, 56)], fill=(104, 72, 42, 255), width=4)
    d.line([(27, 10), (44, 56)], fill=(104, 72, 42, 255), width=4)
    d.line([(27, 14), (27, 54)], fill=(86, 58, 34, 255), width=3)
    # 圆形稻草靶与红白蓝靶环
    d.ellipse([10, 10, 44, 44], fill=(214, 184, 118, 255), outline=(46, 32, 18, 255), width=2)
    d.ellipse([14, 14, 40, 40], fill=(240, 236, 224, 255), outline=(42, 42, 48, 255), width=1)
    d.ellipse([18, 18, 36, 36], fill=(42, 74, 136, 255))
    d.ellipse([22, 22, 32, 32], fill=(192, 44, 38, 255))
    d.ellipse([25, 25, 29, 29], fill=(246, 210, 82, 255))
    # 插在靶上的两支箭
    d.line([(29, 26), (43, 18)], fill=(62, 40, 22, 255), width=2)
    d.line([(41, 16), (45, 20)], fill=(235, 235, 240, 255), width=2)
    return im


def make_weapon_rack_prop() -> Image.Image:
    im = Image.new("RGBA", (62, 56), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 重木枪架
    d.rectangle([8, 44, 54, 50], fill=(98, 66, 38, 255), outline=(30, 20, 14, 255), width=2)
    d.rectangle([10, 18, 15, 48], fill=(112, 76, 44, 255), outline=(30, 20, 14, 255), width=2)
    d.rectangle([47, 18, 52, 48], fill=(112, 76, 44, 255), outline=(30, 20, 14, 255), width=2)
    d.rectangle([10, 26, 52, 31], fill=(122, 84, 50, 255), outline=(30, 20, 14, 255), width=2)
    # 四把钢矛与大剑
    for x in (19, 27, 35, 43):
        d.line([(x, 8), (x, 45)], fill=(128, 92, 54, 255), width=3)
        d.polygon([(x, 2), (x + 4, 12), (x - 4, 12)], fill=(182, 196, 212, 255), outline=(28, 34, 44, 255))
    # 中央挂一面蓝金圆盾
    d.ellipse([23, 28, 39, 44], fill=(34, 62, 116, 255), outline=(200, 174, 92, 255), width=2)
    d.ellipse([29, 34, 33, 38], fill=(238, 202, 88, 255))
    return im


def make_sewer_grate_prop() -> Image.Image:
    """下城区莱茵河岸旧下水道石砌铁栅拱口，呼应主线『铁十字军火库』与『老鼠洛克』。"""
    im = Image.new("RGBA", (64, 54), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([4, 6, 60, 50], radius=6, fill=(84, 94, 106, 255), outline=(20, 24, 30, 255), width=2)
    d.pieslice([12, 14, 52, 54], 180, 360, fill=(14, 18, 24, 255), outline=(36, 42, 50, 255), width=2)
    d.rectangle([12, 34, 52, 50], fill=(14, 18, 24, 255))
    # 锈铁栅栏
    for x in range(18, 50, 7):
        d.line([(x, 16), (x, 50)], fill=(72, 78, 86, 255), width=3)
    d.line([(12, 32), (52, 32)], fill=(68, 72, 78, 255), width=3)
    # 拱底浅污水反光
    d.rectangle([14, 45, 50, 50], fill=(38, 66, 80, 220))
    return im


def make_iron_fence_prop() -> Image.Image:
    im = Image.new("RGBA", (64, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 两端花岗岩石墩
    for x0 in (2, 50):
        d.rounded_rectangle([x0, 14, x0 + 12, 44], radius=2, fill=(104, 116, 130, 255), outline=(22, 26, 34, 255), width=2)
        d.rectangle([x0 - 1, 11, x0 + 13, 16], fill=(138, 150, 166, 255), outline=(22, 26, 34, 255))
    # 黑铁矛尖栅栏
    d.rectangle([14, 22, 50, 25], fill=(54, 60, 68, 255), outline=(16, 18, 22, 255))
    d.rectangle([14, 36, 50, 39], fill=(54, 60, 68, 255), outline=(16, 18, 22, 255))
    for x in range(18, 49, 6):
        d.line([(x, 15), (x, 42)], fill=(66, 72, 82, 255), width=2)
        d.polygon([(x, 10), (x + 2, 16), (x - 2, 16)], fill=(156, 170, 186, 255))
    return im


# ---------- 莱茵堡冷青灰花岗岩地形砖生成器 ----------
def make_rhine_tiles():
    tdir = OUT / "tiles"
    tdir.mkdir(parents=True, exist_ok=True)
    S = 64

    def save_tile(im: Image.Image, name: str):
        im.save(tdir / f"{name}.webp", "WEBP", quality=92)

    # 1. 冷青灰花岗岩宽大石板大道 (stone_0..2)
    for idx, seed in enumerate((11, 29, 47)):
        rng = np.random.default_rng(seed)
        im = Image.new("RGBA", (S, S), (104, 114, 128, 255))
        d = ImageDraw.Draw(im)
        for row in range(4):
            y0 = row * 16
            off = (row % 2) * 16
            for col in range(-1, 3):
                x0 = col * 32 + off
                tone = int(rng.integers(-8, 9))
                c = (114 + tone, 124 + tone, 138 + tone, 255)
                d.rectangle([x0 + 1, y0 + 1, x0 + 30, y0 + 14], fill=c)
                d.line([(x0 + 1, y0 + 1), (x0 + 30, y0 + 1)], fill=(144 + tone, 154 + tone, 168 + tone, 255))
                d.line([(x0 + 1, y0 + 15), (x0 + 31, y0 + 15)], fill=(68, 76, 88, 255))
                d.line([(x0 + 31, y0), (x0 + 31, y0 + 15)], fill=(68, 76, 88, 255))
        save_tile(im, f"stone_{idx}")

    # 2. 凯旋阅兵广场砖：冷灰石砖＋普鲁士深蓝与古铜金几何边框 (plaza_0..2)
    for idx in range(3):
        im = Image.new("RGBA", (S, S), (96, 108, 124, 255))
        d = ImageDraw.Draw(im)
        d.rectangle([1, 1, S - 2, S - 2], fill=(122, 134, 148, 255), outline=(58, 66, 80, 255), width=2)
        d.rectangle([6, 6, S - 7, S - 7], outline=(42, 66, 112, 255), width=2)
        if idx == 1:
            d.polygon([(32, 12), (52, 32), (32, 52), (12, 32)], fill=(134, 146, 162, 255), outline=(188, 158, 78, 255))
        elif idx == 2:
            d.rectangle([14, 14, S - 15, S - 15], fill=(112, 124, 140, 255), outline=(172, 144, 74, 255), width=1)
        save_tile(im, f"plaza_{idx}")

    # 3. 暗灰小巷与下城石砖 (alley_0..2)
    for idx, seed in enumerate((71, 89, 103)):
        rng = np.random.default_rng(seed)
        im = Image.new("RGBA", (S, S), (78, 86, 98, 255))
        d = ImageDraw.Draw(im)
        for y in range(0, S, 12):
            off = (y // 12 % 2) * 8
            for x in range(-8, S, 16):
                t = int(rng.integers(-9, 10))
                d.rounded_rectangle([x + off + 1, y + 1, x + off + 14, y + 10], radius=2,
                                    fill=(94 + t, 102 + t, 114 + t, 255), outline=(54, 60, 70, 255))
        save_tile(im, f"alley_{idx}")

    # 4. 演武校场夯土砂地 (parade_dirt_0..1)
    for idx, seed in enumerate((131, 151)):
        rng = np.random.default_rng(seed)
        arr = np.zeros((S, S, 4), dtype=np.uint8)
        base = np.array([154, 138, 112], dtype=np.int16)
        noise = rng.integers(-11, 12, size=(S, S, 1))
        arr[:, :, :3] = np.clip(base + noise, 0, 255)
        arr[:, :, 3] = 255
        im = Image.fromarray(arr, "RGBA")
        d = ImageDraw.Draw(im)
        for _ in range(18):
            px, py = int(rng.integers(2, S - 3)), int(rng.integers(2, S - 3))
            d.rectangle([px, py, px + 2, py + 1], fill=(118, 104, 82, 255))
        save_tile(im, f"parade_dirt_{idx}")

    # 5. 冷峻丘陵军绿草坪 (grass_0..2)
    for idx, seed in enumerate((201, 211, 223)):
        rng = np.random.default_rng(seed)
        arr = np.zeros((S, S, 4), dtype=np.uint8)
        base = np.array([76, 106, 74], dtype=np.int16)
        noise = rng.integers(-8, 9, size=(S, S, 1))
        arr[:, :, :3] = np.clip(base + noise, 0, 255)
        arr[:, :, 3] = 255
        im = Image.fromarray(arr, "RGBA")
        d = ImageDraw.Draw(im)
        for _ in range(16):
            px, py = int(rng.integers(3, S - 4)), int(rng.integers(3, S - 4))
            d.line([(px, py), (px, py - 3)], fill=(96, 130, 88, 255), width=1)
        save_tile(im, f"grass_{idx}")

    # 6. 深沉铁蓝莱茵河水 (water_0..2)
    for idx, phase in enumerate((0, 12, 24)):
        im = Image.new("RGBA", (S, S), (34, 68, 102, 255))
        d = ImageDraw.Draw(im)
        for y in range(6, S, 14):
            for x in range(-10, S, 26):
                xx = (x + phase + (y // 14) * 9) % S
                d.line([(xx, y), (xx + 12, y)], fill=(66, 114, 154, 255), width=2)
                d.line([(xx + 3, y + 3), (xx + 10, y + 3)], fill=(24, 50, 78, 255), width=1)
        save_tile(im, f"water_{idx}")

    # 7. 厚重灰岩双轨大石拱桥 (bridge_ns_l/r, bridge_ew_t/b)
    for side in ("l", "r"):
        im = Image.new("RGBA", (S, S), (118, 128, 142, 255))
        d = ImageDraw.Draw(im)
        for y in range(0, S, 16):
            d.rectangle([0, y, S - 1, y + 15], fill=(122 + (y // 16 % 2) * 6, 132 + (y // 16 % 2) * 6, 146, 255), outline=(72, 80, 94, 255))
        if side == "l":
            d.rectangle([0, 0, 11, S - 1], fill=(82, 92, 106, 255), outline=(28, 32, 42, 255), width=2)
            d.rectangle([2, 6, 9, 26], fill=(144, 156, 170, 255))
            d.rectangle([2, 38, 9, 58], fill=(144, 156, 170, 255))
        else:
            d.rectangle([S - 12, 0, S - 1, S - 1], fill=(82, 92, 106, 255), outline=(28, 32, 42, 255), width=2)
            d.rectangle([S - 10, 6, S - 3, 26], fill=(144, 156, 170, 255))
            d.rectangle([S - 10, 38, S - 3, 58], fill=(144, 156, 170, 255))
        save_tile(im, f"bridge_ns_{side}")

    for side in ("t", "b"):
        im = Image.new("RGBA", (S, S), (118, 128, 142, 255))
        d = ImageDraw.Draw(im)
        for x in range(0, S, 16):
            d.rectangle([x, 0, x + 15, S - 1], fill=(122 + (x // 16 % 2) * 6, 132 + (x // 16 % 2) * 6, 146, 255), outline=(72, 80, 94, 255))
        if side == "t":
            d.rectangle([0, 0, S - 1, 11], fill=(82, 92, 106, 255), outline=(28, 32, 42, 255), width=2)
            d.rectangle([6, 2, 26, 9], fill=(144, 156, 170, 255))
            d.rectangle([38, 2, 58, 9], fill=(144, 156, 170, 255))
        else:
            d.rectangle([0, S - 12, S - 1, S - 1], fill=(82, 92, 106, 255), outline=(28, 32, 42, 255), width=2)
            d.rectangle([6, S - 10, 26, S - 3], fill=(144, 156, 170, 255))
            d.rectangle([38, S - 10, 58, S - 3], fill=(144, 156, 170, 255))
        save_tile(im, f"bridge_ew_{side}")

    # 8. 深青灰花岗岩棱堡厚城墙与垛口 (rampart_0..1, battlement)
    for idx in range(2):
        im = Image.new("RGBA", (S, S), (72, 82, 96, 255))
        d = ImageDraw.Draw(im)
        # 顶部厚垛口
        d.rectangle([0, 0, S - 1, 18], fill=(126, 138, 154, 255), outline=(32, 38, 48, 255), width=2)
        for mx in (4, 24, 44):
            d.rectangle([mx, 2, mx + 14, 12], fill=(154, 166, 182, 255), outline=(42, 48, 60, 255))
        # 巨岩垒砌墙身
        for row in range(3):
            y0 = 19 + row * 15
            off = (row % 2) * 14
            for col in range(-1, 3):
                x0 = col * 28 + off
                shade = 88 - row * 7 + (idx * 4)
                d.rectangle([x0 + 1, y0 + 1, x0 + 26, y0 + 13], fill=(shade, shade + 10, shade + 22, 255), outline=(36, 42, 52, 255))
        if idx == 1:
            # 隔段挂一面普鲁士深蓝小战旗装饰
            d.polygon([(26, 22), (38, 22), (38, 44), (32, 50), (26, 44)], fill=(32, 58, 110, 255), outline=(20, 22, 28, 255))
            d.rectangle([30, 30, 34, 34], fill=(232, 194, 82, 255))
        save_tile(im, f"rampart_{idx}")

    bm = Image.new("RGBA", (S, S), (62, 72, 86, 255))
    bd = ImageDraw.Draw(bm)
    bd.rectangle([2, 2, S - 3, S - 3], fill=(104, 116, 132, 255), outline=(28, 34, 44, 255), width=2)
    bd.rectangle([10, 10, S - 11, S - 11], fill=(82, 92, 106, 255), outline=(146, 160, 176, 255), width=2)
    save_tile(bm, "battlement")

    # 9. 皇宫深蓝金边御道红毯 (carpet_0)
    cp = Image.new("RGBA", (S, S), (104, 114, 128, 255))
    cd = ImageDraw.Draw(cp)
    cd.rectangle([8, 0, S - 9, S - 1], fill=(32, 56, 104, 255))
    cd.rectangle([12, 0, S - 13, S - 1], fill=(138, 28, 34, 255))
    cd.line([(10, 0), (10, S - 1)], fill=(230, 190, 84, 255), width=2)
    cd.line([(S - 11, 0), (S - 11, S - 1)], fill=(230, 190, 84, 255), width=2)
    cd.polygon([(32, 16), (42, 32), (32, 48), (22, 32)], outline=(232, 194, 88, 255))
    save_tile(cp, "carpet_0")


def detect_door_anchor(im: Image.Image) -> dict:
    """扫描建筑底部 28% 区间，自动估算精准门洞水平中心与立面落地底边比例。"""
    arr = np.array(im.convert("RGBA"))
    h, w, _ = arr.shape
    alpha = arr[:, :, 3] > 30
    ys = np.where(alpha.any(axis=1))[0]
    bottom_y = int(ys[-1]) if len(ys) else h - 1
    foot_band = alpha[max(0, bottom_y - max(6, int(h * 0.08))): bottom_y + 1, :]
    xs = np.where(foot_band.any(axis=0))[0]
    foot_l = int(xs[0]) if len(xs) else 0
    foot_r = int(xs[-1]) if len(xs) else w - 1

    return {
        "doorX": round(((foot_l + foot_r) * 0.5) / w, 4),
        "doorY": round((bottom_y + 1) / h, 4),
        "footLeft": round(foot_l / w, 4),
        "footRight": round((foot_r + 1) / w, 4),
        "aspect": round(w / max(1, h), 4),
    }


def main():
    (OUT / "buildings").mkdir(parents=True, exist_ok=True)
    (OUT / "props").mkdir(parents=True, exist_ok=True)
    (OUT / "tiles").mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)

    # 1. 提取新生成的 8 件莱茵堡核心军事资产并同步入库素材池
    extracted = extract_rhine_sheets_to_modular()

    # 2. 构建全套 34 栋莱茵堡高清军事/商业/勋贵/市民建筑
    bdir = OUT / "buildings"
    buildings: dict[str, Image.Image] = {}

    # 2a. 5 栋独家核心地标与骑士营房
    buildings["bldg_rh_knight_academy"] = extracted["rhine_knight_academy"]
    buildings["bldg_rh_imperial_armory"] = extracted["rhine_imperial_armory"]
    buildings["bldg_rh_citadel_palace"] = extracted["rhine_citadel_palace"]
    buildings["bldg_rh_mage_academy"] = extracted["rhine_mage_academy"]
    buildings["bldg_rh_barracks"] = extracted["rhine_barracks"]

    # 2b. 四大军团参谋偏殿（纯石造冷花岗岩官邸：深蓝瓦霜盾/白棋翼楼 ＋ 暗绯红瓦金狮/灰狼翼楼）
    buildings["bldg_rh_palace_wing_navy"] = cool_granite_building(
        Image.open(SORIEL / "buildings" / "house_noble_villa.webp"), "navy"
    )
    buildings["bldg_rh_palace_wing_crimson"] = cool_granite_building(
        Image.open(SORIEL / "buildings" / "house_noble_villa.webp"), "crimson"
    )

    # 2c. 16 栋功能设施（全部来自素材池冷青岩铁血重铸，保持完整光影层次与建筑结构）
    fac_specs = [
        ("bldg_rh_guild", SORIEL / "buildings" / "bldg_guild.webp", "navy"),
        ("bldg_rh_smithy", SORIEL / "buildings" / "bldg_smithy.webp", "slate"),
        ("bldg_rh_carver", SORIEL / "buildings" / "bldg_carver.webp", "crimson"),
        ("bldg_rh_inn", SORIEL / "buildings" / "bldg_inn.webp", "navy"),
        ("bldg_rh_shop", SORIEL / "buildings" / "bldg_shop.webp", "keep"),
        ("bldg_rh_tavern", SORIEL / "buildings" / "bldg_tavern.webp", "crimson"),
        ("bldg_rh_jeweler", SORIEL / "buildings" / "bldg_jeweler.webp", "navy"),
        ("bldg_rh_tailor", SORIEL / "buildings" / "bldg_tailor.webp", "steel"),
        ("bldg_rh_tattoo", SORIEL / "buildings" / "bldg_tattoo.webp", "slate"),
        ("bldg_rh_magic", SORIEL / "buildings" / "bldg_magic.webp", "navy"),
        ("bldg_rh_informant", SORIEL / "buildings" / "bldg_informant.webp", "slate"),
        ("bldg_rh_temple", SORIEL / "buildings" / "bldg_grand_cathedral.webp", "navy"),
        ("bldg_rh_brothel", SORIEL / "buildings" / "bldg_brothel.webp", "crimson"),
        ("bldg_rh_stable", SORIEL / "buildings" / "bldg_stable.webp", "keep"),
        ("bldg_rh_massage", SORIEL / "buildings" / "bldg_bathhouse.webp", "crimson"),
        ("bldg_rh_salon", SORIEL / "buildings" / "house_courtyard_villa.webp", "navy"),
    ]
    for name, src, tone in fac_specs:
        buildings[name] = cool_granite_building(Image.open(src), tone)

    # 2d. 11 款莱茵堡专属勋贵庄园、军官石宅、联排民居与待售精装雅宅
    house_specs = [
        ("house_rh_lot_knight", SORIEL / "buildings" / "house_townhouse_stone.webp", "navy"),
        ("house_rh_lot_manor", SORIEL / "buildings" / "house_courtyard_villa.webp", "slate"),
        ("house_rh_villa_navy", SORIEL / "buildings" / "house_noble_villa.webp", "navy"),
        ("house_rh_villa_slate", SORIEL / "buildings" / "house_cloister_hall.webp", "slate"),
        ("house_rh_town_navy", DAWN / "buildings" / "house_blue_tower.webp", "navy"),
        ("house_rh_town_slate", DAWN / "buildings" / "house_corner_turret.webp", "slate"),
        ("house_rh_town_crimson", SORIEL / "buildings" / "house_townhouse_red.webp", "crimson"),
        ("house_rh_row_slate", SORIEL / "buildings" / "house_row_blue.webp", "slate"),
        ("house_rh_row_navy", SORIEL / "buildings" / "house_row_blue.webp", "navy"),
        ("house_rh_row_crimson", SORIEL / "buildings" / "house_row_red.webp", "crimson"),
        ("house_rh_row_timber", SORIEL / "buildings" / "house_harbor_timber.webp", "steel"),
    ]
    for name, src, tone in house_specs:
        buildings[name] = cool_granite_building(Image.open(src), tone)

    anchors: dict[str, dict] = {}
    for name, im in buildings.items():
        im.save(bdir / f"{name}.webp", "WEBP", quality=92)
        anchors[name] = detect_door_anchor(im)

    (OUT / "anchors.json").write_text(json.dumps(anchors, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 3. 导出 22 件莱茵堡专属军事道具与城防重器（道具仅作自然冷石材去黄，绝不染荧光蓝）
    pdir = OUT / "props"
    props: dict[str, Image.Image] = {
        "fortress_gate": extracted["rhine_fortress_gate"],
        "bastion_tower": extracted["rhine_bastion_tower"],
        "parade_dais": extracted["rhine_parade_dais"],
        "imperial_banner_navy": make_imperial_banner_prop("navy"),
        "imperial_banner_crimson": make_imperial_banner_prop("crimson"),
        "iron_brazier": make_iron_brazier_prop(),
        "training_dummy": make_training_dummy_prop(),
        "archery_target": make_archery_target_prop(),
        "weapon_rack": make_weapon_rack_prop(),
        "sewer_grate": make_sewer_grate_prop(),
        "iron_fence": make_iron_fence_prop(),
        "fountain_eagle": cool_granite_building(Image.open(SORIEL / "props" / "fountain.webp"), "keep", False),
        "supply_cart": cool_granite_building(Image.open(SORIEL / "props" / "cart_0.webp"), "keep", False),
        "munitions_crate": cool_granite_building(Image.open(SORIEL / "props" / "crate_0.webp"), "keep", False),
        "iron_barrel": cool_granite_building(Image.open(SORIEL / "props" / "barrel_0.webp"), "keep", False),
        "notice_board": cool_granite_building(Image.open(SORIEL / "props" / "board_0.webp"), "keep", False),
        "stall_supply": cool_granite_building(Image.open(SORIEL / "props" / "stall_0.webp"), "navy", False),
        "cypress_0": Image.open(ALBENA / "props" / "cypress_0.webp").convert("RGBA"),
        "cypress_1": Image.open(ALBENA / "props" / "cypress_1.webp").convert("RGBA"),
        "tree_pine_0": Image.open(SORIEL / "props" / "tree_0.webp").convert("RGBA"),
        "bush_hedge": Image.open(SORIEL / "props" / "bush_0.webp").convert("RGBA"),
        "statue_sentinel": cool_granite_building(Image.open(SORIEL / "props" / "statue_angel.webp"), "keep", False),
    }
    for name, im in props.items():
        im.save(pdir / f"{name}.webp", "WEBP", quality=92)

    # 4. 生成 26 块冷青岩地砖
    make_rhine_tiles()

    # 5a. 生成 8 件新抠核心军事建筑的高清浅灰棋盘格防穿洞审核图
    def draw_checker_cell(target: Image.Image, x0: int, y0: int, w: int, h: int, sq: int = 12):
        d_c = ImageDraw.Draw(target)
        for cy in range(y0, y0 + h, sq):
            for cx in range(x0, x0 + w, sq):
                col = (210, 216, 224, 255) if ((cx // sq + cy // sq) % 2 == 0) else (182, 190, 200, 255)
                d_c.rectangle([cx, cy, min(x0 + w, cx + sq), min(y0 + h, cy + sq)], fill=col)

    n_cols, nc_w, nc_h = 4, 340, 340
    n_canvas = Image.new("RGBA", (n_cols * nc_w + 20, 2 * nc_h + 44), (36, 40, 48, 255))
    nd = ImageDraw.Draw(n_canvas)
    nd.text((14, 12), "Rhineburg New 8 Sprites Cutout Audit (Light Checkerboard = Zero Hole Check)", fill=(242, 210, 118, 255))
    for i, (k, im) in enumerate(extracted.items()):
        r, c = divmod(i, n_cols)
        x0, y0 = 10 + c * nc_w, 40 + r * nc_h
        draw_checker_cell(n_canvas, x0 + 4, y0 + 4, nc_w - 8, nc_h - 32, sq=14)
        scale = min((nc_w - 20) / max(1, im.width), (nc_h - 46) / max(1, im.height), 1.0)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        thumb = resize_px(im, nw, nh)
        n_canvas.alpha_composite(thumb, (x0 + (nc_w - nw) // 2, y0 + 10 + (nc_h - 42 - nh) // 2))
        nd.text((x0 + 8, y0 + nc_h - 24), f"{k} ({im.width}x{im.height})", fill=(235, 240, 248, 255))
    n_canvas.save(PREVIEW / "rhineburg_new8_audit.png", "PNG")

    # 5b. 生成全套资产总览审核图 scripts/_preview/rhineburg_kit_audit.png（浅灰底一眼查破洞和偏色）
    cols = 6
    cell_w, cell_h = 190, 175
    items = list(buildings.items()) + [(f"prop:{k}", v) for k, v in props.items()]
    rows = (len(items) + cols - 1) // cols
    canvas = Image.new("RGBA", (cols * cell_w + 20, rows * cell_h + 40), (34, 38, 46, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((14, 10), f"Rhineburg Military Capital Asset Kit ({len(buildings)} buildings + {len(props)} props)", fill=(238, 206, 118, 255))
    for i, (name, im) in enumerate(items):
        r, c = divmod(i, cols)
        x0 = 10 + c * cell_w
        y0 = 36 + r * cell_h
        draw.rectangle([x0 + 2, y0 + 2, x0 + cell_w - 4, y0 + cell_h - 26], fill=(176, 184, 194, 255), outline=(72, 84, 106, 255))
        scale = min((cell_w - 18) / max(1, im.width), (cell_h - 32) / max(1, im.height), 1.0)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        thumb = resize_px(im, nw, nh)
        canvas.alpha_composite(thumb, (x0 + (cell_w - nw) // 2, y0 + 6 + (cell_h - 32 - nh) // 2))
        draw.text((x0 + 8, y0 + cell_h - 20), name[:26], fill=(224, 232, 244, 255))
    canvas.save(PREVIEW / "rhineburg_kit_audit.png", "PNG")

    print(f"DONE: {len(buildings)} buildings, {len(props)} props, 20+ tiles, anchors={len(anchors)}")


if __name__ == "__main__":
    main()
