"""
银月城（Silvermoon）林冠精灵主城模块化像素资产构建与打包器。
完全基于 public/sprites/modular/elf/ 102 件精灵散件（结合少量无违和调色与树冠补强）：
1. 精修 6 栋 elf 参考建筑（精准去除右上角中文胶囊标签与外围展示石板边，完整保留紫藤花瀑与翠叶檐）。
2. 程序化拼装 10 栋银月城特色功能设施（月露酒馆、秘银弓箭工坊、月光裁缝、自然奥术圣斋、星露珠宝、
   风叶耳目亭、光藤纹身馆、银月刻印斋、双层宏伟月影圣树王殿、王廷偏殿）。
3. 程序化拼装 12 款多色系（翡翠/银月青/紫藤紫/金秋叶）精灵民宅、紧凑斜街树屋与双层树冠贵族庄园。
4. 打包银月城专属高清地面（象牙金边石道、叶纹大理石广场、苔藓步石、野花草坪、发光月泉水、
   双向无缝精灵木桥、翡翠金纹王殿长毯）与自然景物（翠树、紫藤古树、花藤拱门、水晶月泉、符文石等）。
5. 导出精确门锚文件 public/sprites/silvermoon/anchors.json，并渲染可视化审计图 scripts/_preview/silvermoon_kit_audit.png。
"""
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
ELF = ROOT / "public" / "sprites" / "modular" / "elf"
MED = ROOT / "public" / "sprites" / "modular" / "medieval"
OUT = ROOT / "public" / "sprites" / "silvermoon"
PREVIEW = ROOT / "scripts" / "_preview"


def load_elf(cat: str, name: str) -> Image.Image:
    return Image.open(ELF / cat / f"{name}.webp").convert("RGBA")


def load_med(cat: str, name: str) -> Image.Image:
    return Image.open(MED / cat / f"{name}.webp").convert("RGBA")


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


# ---------- 精灵叶瓦/树冠精准调色 ----------
def tint_leaf_roof(im: Image.Image, mode: str) -> Image.Image:
    """
    将精灵翡翠绿叶瓦无损调色为：
    - emerald: 原版翡翠绿（不改动）
    - moon: 银月青蓝 / 月华冷碧（用于奥术圣斋、珠宝、银月民宅、王殿）
    - wisteria: 紫藤暮紫 / 丁香花叶（用于裁缝、纹身馆、紫藤树屋）
    - autumn: 鎏金琥珀 / 金秋枫叶（用于林间温暖民宅与商坊点缀）
    - teal: 深林青翠（用于弓箭工坊、风叶耳目亭）
    严格保留深色像素描边、金色木檐与亮白高光。
    """
    if mode == "emerald":
        return im.copy()
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    # 识别叶瓦主体：偏绿或黄绿且非纯黑描边
    is_leaf = (a > 10) & (g > b + 6) & (g > 55) & (g >= r - 18)
    if mode == "moon":
        # 银月冷青蓝（微带星辉）
        nr = np.clip(r * 0.62 + 34, 0, 255)
        ng = np.clip(g * 0.92 + 16, 0, 255)
        nb = np.clip(b * 1.38 + 68, 0, 255)
    elif mode == "wisteria":
        # 清雅薰衣草紫藤（贴合参考建筑上的垂坠紫藤花色，温润不刺眼）
        nr = np.clip(r * 0.96 + 34, 0, 255)
        ng = np.clip(g * 0.72 + 16, 0, 255)
        nb = np.clip(b * 1.62 + 86, 0, 255)
    elif mode == "autumn":
        # 暖金秋叶 / 蜂蜜琥珀
        nr = np.clip(g * 1.14 + 26, 0, 255)
        ng = np.clip(g * 0.86 + 10, 0, 255)
        nb = np.clip(b * 0.72 + 4, 0, 255)
    elif mode == "teal":
        # 深林幽翠
        nr = np.clip(r * 0.56 + 10, 0, 255)
        ng = np.clip(g * 0.88 + 6, 0, 255)
        nb = np.clip(b * 1.18 + 38, 0, 255)
    else:
        return im.copy()

    arr[:, :, 0] = np.where(is_leaf, nr, r)
    arr[:, :, 1] = np.where(is_leaf, ng, g)
    arr[:, :, 2] = np.where(is_leaf, nb, b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def crop_elf_banners() -> dict[str, Image.Image]:
    """从 elf/signs_props/banner_00.webp (339x95) 精准切分出独立挂旗、酒杯木牌、卷轴牌与吊灯。"""
    sheet = load_elf("signs_props", "banner_00")
    # 实测 339x95 布局：顶部横杆 y=0..16，下方各挂件按 X 区间整齐排列
    items = {
        "flag_leaf": (10, 12, 52, 80),
        "flag_gold": (54, 12, 95, 80),
        "flag_stag": (98, 12, 144, 86),
        "flag_purple": (148, 12, 190, 82),
        "sign_mug": (192, 12, 232, 58),
        "sign_book": (233, 12, 270, 56),
        "vine_hang": (272, 12, 304, 62),
        "lamp_hang": (305, 12, 338, 62),
    }
    out = {}
    for k, box in items.items():
        out[k] = trim_alpha(sheet.crop(box), pad=1)
    return out


def clean_elf_reference(name: str, *, trim_bottom_px: int = 16, wipe_label_box: tuple[int, int, int, int] | None = None) -> Image.Image:
    """
    精修 elf/reference_buildings 中的 6 栋精灵参考建筑：
    1. 擦除右上角黑底中文胶囊标签（如「教堂」「旅馆」「杂货铺」「娼馆」）。
    2. 温和裁去最底部 14~18px 的展示用石板框底边与左右底角碎石块，
       同时完整保留建筑台阶、门廊、紫藤垂蔓与两侧林冠！
    """
    im = load_elf("reference_buildings", name).copy()
    w, h = im.size
    arr = np.array(im, dtype=np.int16)

    # 1. 清除顶部最外 10px 内可能残留的展示框褐色细横线与右上角标签
    if wipe_label_box is not None:
        lx0, ly0, lx1, ly1 = wipe_label_box
        lx0, ly0 = max(0, lx0), max(0, ly0)
        lx1, ly1 = min(w, lx1), min(h, ly1)
        sub = arr[ly0:ly1, lx0:lx1]
        r, g, b, a = sub[:, :, 0], sub[:, :, 1], sub[:, :, 2], sub[:, :, 3]
        is_foliage = (g > r + 6) & (g > b + 12) & (g > 72)
        clear_mask = (a > 0) & (~is_foliage)
        sub[clear_mask, 3] = 0
        arr[ly0:ly1, lx0:lx1] = sub

    # 1b. 对整张图做浅米色展示底 (#f3ead7 附近) 的四边外部 BFS 泛洪去背，彻底清净所有展示卡片底色
    r0, g0, b0, a0 = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    is_parchment = (
        (a0 > 0)
        & (r0 > 205) & (g0 > 192) & (b0 > 165)
        & (np.abs(r0 - g0) < 26)
        & ((r0 - b0) < 48)
    )
    vis_bg = np.zeros((h, w), dtype=bool)
    qb = deque()
    for x in range(w):
        for y in (0, 1, h - 1):
            if (a0[y, x] == 0 or is_parchment[y, x]) and not vis_bg[y, x]:
                vis_bg[y, x] = True
                qb.append((x, y))
    for y in range(h):
        for x in (0, 1, w - 2, w - 1):
            if (a0[y, x] == 0 or is_parchment[y, x]) and not vis_bg[y, x]:
                vis_bg[y, x] = True
                qb.append((x, y))
    while qb:
        cx, cy = qb.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not vis_bg[ny, nx]:
                if a0[ny, nx] == 0 or is_parchment[ny, nx]:
                    vis_bg[ny, nx] = True
                    qb.append((nx, ny))
    arr[vis_bg, 3] = 0

    # 清理顶部 12px 内悬空的孤立极细黑/棕展示框线像素（仅在上方周围无绿叶/屋顶时）
    top_band = arr[:10, :, :]
    for x in range(w):
        if np.any(top_band[:, x, 3] > 0) and np.all(arr[10:20, x, 3] == 0):
            top_band[:, x, 3] = 0
    arr[:10, :, :] = top_band

    # 2. 去掉底部的矩形展示石板框边：在底部 trim_bottom_px 行以及左右最外 12px 底部圆角区域，
    #    用外部泛洪清除浅灰石板与草框边
    cut_y = h - trim_bottom_px
    # 底部浅灰展示石板带直接柔和裁切
    arr[cut_y:, :, 3] = 0

    # 对左右两缘下半部（y > h * 0.56）的展示框浅石块/亮绿边框做外缘泛洪
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    # 展示框浅灰石板色：高明度低饱和暖灰
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    lum = (r + g + b) // 3
    is_border_stone = (a > 0) & (sat < 36) & (lum > 140)
    # 亮黄绿矩形背景草边（仅允许在最外侧 18px 泛洪，不进建筑主体）
    is_outer_rim = np.zeros((h, w), dtype=bool)
    is_outer_rim[:, :20] = True
    is_outer_rim[:, w - 20:] = True
    is_outer_rim[cut_y - 12:, :] = True
    cand = is_outer_rim & (is_border_stone | ((a > 0) & (g > 155) & (r > 120) & (b < 115)))

    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for y in range(h):
        for x in (0, 1, w - 2, w - 1):
            if cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((x, y))
    for x in range(w):
        if cut_y - 1 >= 0 and cand[cut_y - 1, x] and not vis[cut_y - 1, x]:
            vis[cut_y - 1, x] = True
            q.append((x, cut_y - 1))
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx] and cand[ny, nx]:
                vis[ny, nx] = True
                q.append((nx, ny))
    arr[vis, 3] = 0

    # 3. 底部最末 3px 做轻微柔化羽化，让建筑和精灵草地/石路过渡丝滑自然
    for dy, factor in ((1, 0.72), (2, 0.90)):
        row_y = cut_y - dy
        if 0 <= row_y < h:
            arr[row_y, :, 3] = (arr[row_y, :, 3] * factor).astype(np.int16)

    res = Image.fromarray(arr.astype(np.uint8), "RGBA")
    return trim_alpha(res, pad=2)


def assemble_elf_building(
    cols: int,
    roof_mode: str,
    wall_style: str,
    door_name: str,
    win_name: str,
    *,
    stories: int = 1,
    center_gable: bool = True,
    roof_row_variant: int = 0,
    left_prop: Image.Image | None = None,
    right_prop: Image.Image | None = None,
    flank_banners: Image.Image | None = None,
    center_sign: Image.Image | None = None,
    center_upper_accent: Image.Image | None = None,
    flank_statues: Image.Image | None = None,
    flank_crystals: Image.Image | None = None,
    lamps: bool = False,
    flower_boxes: bool = False,
    vines_eaves: bool = True,
    door_col: float | None = None,
) -> tuple[Image.Image, dict]:
    """
    银月城精灵建筑模块化拼装引擎：
    支持 2~6 列宽、单层或双层树冠殿堂，100% 拼装自 elf/ 独立散件，
    返回 RGBA 精灵图与精确门锚 (doorAnchorX, doorAnchorY)。
    """
    T = 64
    pad_x = 40
    pad_top = 56 if stories == 2 else 44
    pad_bot = 22
    floor_h = int(T * 1.08)
    total_wall_h = floor_h * stories
    roof_h = int(T * (1.52 if stories == 2 else 1.38))

    W = cols * T + pad_x * 2
    H = pad_top + roof_h + total_wall_h + pad_bot
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    # 选择 elf 屋顶散件（3组：0..6, 7..13, 14..20）
    base_idx = (roof_row_variant % 3) * 7
    r_left = tint_leaf_roof(resize_px(load_elf("roofs", f"roof_{base_idx:02d}"), T, T), roof_mode)
    r_mid = tint_leaf_roof(resize_px(load_elf("roofs", f"roof_{base_idx + 1:02d}"), T, T), roof_mode)
    r_right = tint_leaf_roof(resize_px(load_elf("roofs", f"roof_{base_idx + 2:02d}"), T, T), roof_mode)
    r_gable = tint_leaf_roof(load_elf("roofs", f"roof_{base_idx + 6:02d}"), roof_mode)

    def wall_set(style: str):
        if style == "timber":
            return (
                resize_px(load_elf("walls", "wall_00"), T, floor_h),
                resize_px(load_elf("walls", "wall_01"), T, floor_h),
                resize_px(load_elf("walls", "wall_02"), T, floor_h),
            )
        if style == "stone":
            return (
                resize_px(load_elf("walls", "wall_04"), T, floor_h),
                resize_px(load_elf("walls", "wall_05"), T, floor_h),
                resize_px(load_elf("walls", "wall_06"), T, floor_h),
            )
        # mixed: 金弧木墙配精灵白石角柱
        return (
            resize_px(load_elf("walls", "wall_01"), T, floor_h),
            resize_px(load_elf("walls", "wall_04"), T, floor_h),
            resize_px(load_elf("walls", "wall_03"), T, floor_h),
        )

    wall_y_top = pad_top + roof_h - 12
    base_y = wall_y_top + total_wall_h

    # 柔和林荫接地阴影
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [pad_x - 10, base_y - 10, pad_x + cols * T + 10, base_y + 12],
        radius=12,
        fill=(18, 30, 22, 92),
    )
    canvas.alpha_composite(shadow)

    # 逐层拼外墙
    for st in range(stories):
        fy = wall_y_top + st * floor_h
        st_style = "stone" if (stories == 2 and st == 1 and wall_style == "mixed") else wall_style
        wp, wa, wc = wall_set(st_style)
        for c in range(cols):
            wx = pad_x + c * T
            if c == 0 or c == cols - 1:
                tile = wa if st_style == "mixed" else wp
            else:
                tile = wc if (c % 2 == 1) else wp
            canvas.alpha_composite(tile, (wx, fy))

    # 双层建筑的精灵金藤腰线
    if stories == 2:
        band_y = wall_y_top + floor_h - 5
        d = ImageDraw.Draw(canvas)
        d.rectangle([pad_x - 3, band_y, pad_x + cols * T + 3, band_y + 7], fill=(116, 86, 48, 255))
        d.rectangle([pad_x - 3, band_y, pad_x + cols * T + 3, band_y + 2], fill=(214, 186, 118, 255))
        d.rectangle([pad_x - 3, band_y + 6, pad_x + cols * T + 3, band_y + 8], fill=(42, 58, 38, 175))

    # 主屋顶两排叠瓦（带精致出檐）
    r_over = 8
    roof_w = cols * T + r_over * 2
    tile_w = int(round(roof_w / cols))
    for row in range(2):
        ry = pad_top + row * int(T * 0.58)
        for c in range(cols):
            rx = pad_x - r_over + c * tile_w
            src = r_left if c == 0 else (r_right if c == cols - 1 else r_mid)
            canvas.alpha_composite(resize_px(src, tile_w + 2, T), (rx, ry))

    # 门列位置
    dc = (cols - 1) / 2.0 if door_col is None else door_col
    door_cx = int(round(pad_x + (dc + 0.5) * T))

    # 屋顶中央精灵叶饰山花
    if center_gable:
        gw = int(T * (2.25 if cols >= 5 else (1.85 if cols >= 3 else 1.50)))
        gh = int(gw * r_gable.height / r_gable.width)
        gab = resize_px(r_gable, gw, gh)
        gx = door_cx - gw // 2
        gy = pad_top - (14 if stories == 2 else 8)
        canvas.alpha_composite(gab, (gx, gy))
        # 王殿/大宅额外加左右副山花增强层次
        if cols >= 5:
            sgw = int(T * 1.45)
            sgh = int(sgw * r_gable.height / r_gable.width)
            sgab = resize_px(r_gable, sgw, sgh)
            canvas.alpha_composite(sgab, (pad_x + int(T * 0.35), pad_top + 4))
            canvas.alpha_composite(sgab, (pad_x + cols * T - sgw - int(T * 0.35), pad_top + 4))

    # 一层与二层精灵拱窗
    win_src = load_elf("windows", win_name)
    win_w, win_h = 34, 46
    win_im = resize_px(win_src, win_w, win_h)
    ground_y = wall_y_top + (stories - 1) * floor_h

    # 一层窗（避开门列）
    for c in range(cols):
        cx = pad_x + c * T + T // 2
        if abs(cx - door_cx) < int(T * 0.62):
            continue
        canvas.alpha_composite(win_im, (cx - win_w // 2, ground_y + 10))

    # 二层窗
    if stories == 2:
        for c in range(cols):
            cx = pad_x + c * T + T // 2
            if center_upper_accent is not None and abs(cx - door_cx) < int(T * 0.55):
                continue
            canvas.alpha_composite(win_im, (cx - win_w // 2, wall_y_top + 10))

    # 二层中央装饰（如王殿/刻印斋的发光彩绘圣窗 spec_03）
    if center_upper_accent is not None:
        aw = int(T * 0.84)
        ah = int(aw * center_upper_accent.height / center_upper_accent.width)
        acc = resize_px(center_upper_accent, aw, ah)
        ay = wall_y_top + max(2, (floor_h - ah) // 2)
        canvas.alpha_composite(acc, (door_cx - aw // 2, ay))

    # 一层精灵尖拱门（精准落于 base_y）
    door_src = load_elf("doors", door_name)
    dw = 48 if cols >= 3 else 44
    dh = int(dw * door_src.height / door_src.width)
    dh = min(dh, floor_h - 2)
    door_im = resize_px(door_src, dw, dh)
    canvas.alpha_composite(door_im, (door_cx - dw // 2, base_y - dh + 2))

    # 门两侧挂旗
    if flank_banners is not None and cols >= 3:
        bh = 44
        bw = max(18, int(bh * flank_banners.width / flank_banners.height))
        bi = resize_px(flank_banners, bw, bh)
        offset = int(T * 0.62)
        canvas.alpha_composite(bi, (door_cx - offset - bw // 2, ground_y + 10))
        canvas.alpha_composite(bi, (door_cx + offset - bw // 2, ground_y + 10))

    # 门上方招牌（酒杯/书卷/金叶 — 居中高悬于山花正中，清晰不遮挡门框）
    if center_sign is not None:
        sh = 34
        sw = max(24, int(sh * center_sign.width / center_sign.height))
        si = resize_px(center_sign, sw, sh)
        sy = ground_y - 26 if stories == 1 else (wall_y_top + floor_h - 16)
        canvas.alpha_composite(si, (door_cx - sw // 2, sy))

    # 门前发光金铃花灯
    if lamps:
        lamp = resize_px(load_elf("special", "spec_04"), 26, 36)
        lo = int(T * 0.56)
        canvas.alpha_composite(lamp, (door_cx - lo - 13, base_y - 34))
        canvas.alpha_composite(lamp, (door_cx + lo - 13, base_y - 34))

    # 门前双精灵天使像（王殿专属）
    if flank_statues is not None:
        sh = 54
        sw = int(sh * flank_statues.width / flank_statues.height)
        st_im = resize_px(flank_statues, sw, sh)
        so = int(T * 0.96)
        canvas.alpha_composite(st_im, (door_cx - so - sw // 2, base_y - sh + 4))
        canvas.alpha_composite(st_im, (door_cx + so - sw // 2, base_y - sh + 4))

    # 门前双蓝水晶方尖碑（奥术圣斋/王殿）
    if flank_crystals is not None:
        ch = 50
        cw = int(ch * flank_crystals.width / flank_crystals.height)
        cr_im = resize_px(flank_crystals, cw, ch)
        co = int(T * (1.58 if cols >= 5 else 0.92))
        canvas.alpha_composite(cr_im, (door_cx - co - cw // 2, base_y - ch + 5))
        canvas.alpha_composite(cr_im, (door_cx + co - cw // 2, base_y - ch + 5))

    # 窗下精灵花箱
    if flower_boxes:
        fb0 = resize_px(load_elf("nature", "nat_00"), 34, 30)
        fb1 = resize_px(load_elf("nature", "nat_06"), 36, 24)
        canvas.alpha_composite(fb0, (pad_x + 8, base_y - 24))
        canvas.alpha_composite(fb1, (pad_x + cols * T - 44, base_y - 20))

    # 屋檐两侧小垂藤/叶丛装饰，增加自然林冠气息
    if vines_eaves:
        vine = resize_px(load_elf("nature", "nat_05"), 36, 22)
        canvas.alpha_composite(vine, (pad_x - 10, base_y - 16))
        canvas.alpha_composite(vine, (pad_x + cols * T - 26, base_y - 16))

    # 左右侧专属门前小道具
    if left_prop is not None:
        ph = min(44, left_prop.height)
        pw = int(ph * left_prop.width / left_prop.height)
        lp = resize_px(left_prop, pw, ph)
        canvas.alpha_composite(lp, (pad_x - pw // 2 + 4, base_y - ph + 4))
    if right_prop is not None:
        ph = min(44, right_prop.height)
        pw = int(ph * right_prop.width / right_prop.height)
        rp = resize_px(right_prop, pw, ph)
        canvas.alpha_composite(rp, (pad_x + cols * T - pw // 2 - 4, base_y - ph + 4))

    bbox = canvas.getbbox()
    x0, y0, x1, y1 = bbox
    crop_x0 = max(0, x0 - 2)
    crop_y0 = max(0, y0 - 2)
    crop_x1 = min(W, x1 + 2)
    crop_y1 = min(H, y1 + 2)
    trimmed = canvas.crop((crop_x0, crop_y0, crop_x1, crop_y1))
    tw, th = trimmed.size
    anchor = {
        "doorAnchorX": round((door_cx - crop_x0) / tw, 4),
        "doorAnchorY": round((base_y - crop_y0) / th, 4),
        "width": tw,
        "height": th,
    }
    return trimmed, anchor


# ---------- 精灵古树与花藤地标 ----------
def tint_tree_to_elf(im: Image.Image, style: str) -> Image.Image:
    """将高清像素树冠调色为银月城专属的深翠林冠、紫藤花瀑古树或银月幽松。"""
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    is_leaf = (a > 10) & (g > b + 6) & (g > 48)
    if style == "emerald":
        nr = np.clip(r * 0.82, 0, 255)
        ng = np.clip(g * 1.12 + 12, 0, 255)
        nb = np.clip(b * 1.06 + 10, 0, 255)
    elif style == "moon":
        nr = np.clip(r * 0.62 + 18, 0, 255)
        ng = np.clip(g * 1.02 + 14, 0, 255)
        nb = np.clip(b * 1.44 + 46, 0, 255)
    elif style == "wisteria":
        # 保留主体翡翠叶，并把树冠下半部/高光斑点染出绚丽紫藤花瀑！
        h, w = r.shape
        yy = np.linspace(0, 1, h)[:, None]
        xx = np.linspace(0, 1, w)[None, :]
        # 周期花簇波纹（下半部树冠垂坠紫藤花串）
        blossom = is_leaf & (yy > 0.34) & (yy < 0.80) & (((np.sin(xx * 24.0) + np.cos(yy * 14.0)) > 0.48) | (g > 142))
        nr = np.where(blossom, np.clip(r * 1.28 + 72, 0, 255), np.clip(r * 0.82, 0, 255))
        ng = np.where(blossom, np.clip(g * 0.72 + 18, 0, 255), np.clip(g * 1.08 + 10, 0, 255))
        nb = np.where(blossom, np.clip(b * 1.75 + 115, 0, 255), np.clip(b * 1.15 + 16, 0, 255))
    else:
        return im.copy()
    arr[:, :, 0] = np.where(is_leaf, nr, r)
    arr[:, :, 1] = np.where(is_leaf, ng, g)
    arr[:, :, 2] = np.where(is_leaf, nb, b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def build_moon_mother_tree() -> Image.Image:
    """合成「月輝之母」圣树巨冠地标：蓝水晶圣圈 + 巨型发光紫藤古树 + 环绕荧光蘑菇与蓝晶石。"""
    W, H = 220, 220
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    # 底部银月光环
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([24, 134, W - 24, H - 10], fill=(104, 210, 255, 76))
    gd.ellipse([44, 146, W - 44, H - 22], fill=(168, 236, 255, 96))
    canvas.alpha_composite(glow)
    # 底部花藤与蓝晶石圈
    ring = resize_px(load_elf("special", "spec_06"), 124, 74)
    canvas.alpha_composite(ring, (W // 2 - 62, 132))
    # 中心巨型银月紫藤圣树（三层树冠叠合成参天古树！）
    t_big = tint_tree_to_elf(load_med("nature", "nat_base_06"), "wisteria")
    t_side = tint_tree_to_elf(load_med("nature", "nat_base_07"), "moon")
    s1 = resize_px(t_side, 110, 126)
    s2 = resize_px(t_side.transpose(Image.Transpose.FLIP_LEFT_RIGHT), 110, 126)
    c_main = resize_px(t_big, 152, 168)
    canvas.alpha_composite(s1, (14, 52))
    canvas.alpha_composite(s2, (W - 124, 52))
    canvas.alpha_composite(c_main, (W // 2 - 76, 10))
    # 树根两侧蓝水晶与荧光菇
    crys = resize_px(load_elf("special", "spec_02"), 26, 54)
    mush = resize_px(load_elf("nature", "nat_15"), 32, 34)
    canvas.alpha_composite(crys, (44, 134))
    canvas.alpha_composite(crys, (W - 70, 134))
    canvas.alpha_composite(mush, (26, 164))
    canvas.alpha_composite(mush, (W - 58, 164))
    return trim_alpha(canvas, pad=2)


def build_elf_stall() -> Image.Image:
    """合成精灵林间灵草/药剂集市小摊（绿金叶篷 + 发光药瓶柜台）。"""
    W, H = 96, 86
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    # 摊棚顶（取翡翠叶瓦窄条做精灵叶篷）
    roof = resize_px(load_elf("roofs", "roof_01"), 86, 36)
    counter = resize_px(load_elf("furniture", "furn_04"), 78, 46)
    d = ImageDraw.Draw(canvas)
    # 两侧木立柱
    d.rectangle([12, 26, 18, 72], fill=(112, 76, 44, 255))
    d.rectangle([78, 26, 84, 72], fill=(112, 76, 44, 255))
    canvas.alpha_composite(counter, (9, 34))
    canvas.alpha_composite(roof, (5, 4))
    return trim_alpha(canvas, pad=2)


def build_elf_tiles(tile_dir: Path):
    """生成银月城全套 64x64 高清无缝地砖与精灵桥梁。"""
    tile_dir.mkdir(parents=True, exist_ok=True)
    T = 64

    def save_tile(im: Image.Image, name: str):
        im.resize((T, T), Image.Resampling.LANCZOS).save(tile_dir / f"{name}.webp", "WEBP", quality=92)

    def shift_tint(im: Image.Image, dr: int, dg: int, db: int) -> Image.Image:
        arr = np.array(im.convert("RGBA"), dtype=np.int16)
        arr[:, :, 0] = np.clip(arr[:, :, 0] + dr, 0, 255)
        arr[:, :, 1] = np.clip(arr[:, :, 1] + dg, 0, 255)
        arr[:, :, 2] = np.clip(arr[:, :, 2] + db, 0, 255)
        return Image.fromarray(arr.astype(np.uint8), "RGBA")

    # 1. 主干道：精灵象牙金边石砖（floor_06 为主，柔和变体）
    f6 = load_elf("floors", "floor_06")
    save_tile(f6, "stone_0")
    save_tile(shift_tint(f6, -4, 4, -2), "stone_1")
    save_tile(shift_tint(f6, 3, -2, 4), "stone_2")

    # 2. 广场地砖：叶纹雕刻大理石（floor_05）+ 精灵苔藓切石（floor_03/04）
    save_tile(load_elf("floors", "floor_05"), "plaza_0")
    save_tile(load_elf("floors", "floor_03"), "plaza_1")
    save_tile(load_elf("floors", "floor_04"), "plaza_2")

    # 3. 林间小巷/步石：road_00/01/02
    save_tile(load_elf("roads", "road_00"), "alley_0")
    save_tile(load_elf("roads", "road_01"), "alley_1")
    save_tile(load_elf("roads", "road_02"), "alley_2")

    # 4. 精灵野花草坪：road_04/05/06/03
    save_tile(load_elf("roads", "road_04"), "grass_0")
    save_tile(load_elf("roads", "road_05"), "grass_1")
    save_tile(load_elf("roads", "road_06"), "grass_2")
    save_tile(load_elf("roads", "road_03"), "grass_3")

    # 5. 林间苔土
    save_tile(shift_tint(load_elf("roads", "road_02"), -8, 6, -6), "soil_0")

    # 6. 发光月泉碧水（以 medieval/roads/water_river 为基底调成月辉青碧荧光水）
    w0 = load_med("roads", "water_river")
    arr = np.array(w0, dtype=np.float32)
    arr[:, :, 0] = np.clip(arr[:, :, 0] * 0.72 + 12, 0, 255)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * 1.18 + 26, 0, 255)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 1.14 + 34, 0, 255)
    w_elf0 = Image.fromarray(arr.astype(np.uint8), "RGBA")
    w_elf1 = Image.fromarray(np.roll(arr.astype(np.uint8), 12, axis=1), "RGBA")
    save_tile(w_elf0, "water_0")
    save_tile(w_elf1, "water_1")

    # 7. 王殿翡翠金纹仪礼毯（取 furn_08 中心纹理铺满 64x64 并加金丝边框）
    rug = load_elf("furniture", "furn_08")
    # 裁剪内芯无透明边
    rw, rh = rug.size
    rug_inner = rug.crop((4, 4, rw - 4, rh - 4)).resize((T, T), Image.Resampling.LANCZOS)
    save_tile(rug_inner, "carpet_0")

    # 8. 精灵无缝暖木雕花桥（双向双车道 4 片：bridge_ns_l/r, bridge_ew_t/b）
    plank_h = resize_px(load_elf("floors", "floor_00"), T, T)
    plank_v = plank_h.rotate(90)

    def make_bridge_ns(side: str) -> Image.Image:
        im = plank_h.copy()
        d = ImageDraw.Draw(im)
        if side == "l":
            # 左侧金木扶手 + 藤叶点缀
            d.rectangle([0, 0, 7, T - 1], fill=(92, 62, 36, 255))
            d.rectangle([2, 0, 5, T - 1], fill=(198, 166, 98, 255))
            d.rectangle([8, 0, 9, T - 1], fill=(40, 28, 16, 150))
            for py in (6, 28, 50):
                d.rectangle([1, py, 6, py + 5], fill=(76, 162, 82, 255))
        else:
            d.rectangle([T - 8, 0, T - 1, T - 1], fill=(92, 62, 36, 255))
            d.rectangle([T - 6, 0, T - 3, T - 1], fill=(198, 166, 98, 255))
            d.rectangle([T - 10, 0, T - 9, T - 1], fill=(40, 28, 16, 150))
            for py in (6, 28, 50):
                d.rectangle([T - 7, py, T - 2, py + 5], fill=(76, 162, 82, 255))
        return im

    def make_bridge_ew(side: str) -> Image.Image:
        im = plank_v.copy()
        d = ImageDraw.Draw(im)
        if side == "t":
            d.rectangle([0, 0, T - 1, 7], fill=(92, 62, 36, 255))
            d.rectangle([0, 2, T - 1, 5], fill=(198, 166, 98, 255))
            d.rectangle([0, 8, T - 1, 9], fill=(40, 28, 16, 150))
            for px in (6, 28, 50):
                d.rectangle([px, 1, px + 5, 6], fill=(76, 162, 82, 255))
        else:
            d.rectangle([0, T - 8, T - 1, T - 1], fill=(92, 62, 36, 255))
            d.rectangle([0, T - 6, T - 1, T - 3], fill=(198, 166, 98, 255))
            d.rectangle([0, T - 10, T - 1, T - 9], fill=(40, 28, 16, 150))
            for px in (6, 28, 50):
                d.rectangle([px, T - 7, px + 5, T - 2], fill=(76, 162, 82, 255))
        return im

    save_tile(make_bridge_ns("l"), "bridge_ns_l")
    save_tile(make_bridge_ns("r"), "bridge_ns_r")
    save_tile(make_bridge_ew("t"), "bridge_ew_t")
    save_tile(make_bridge_ew("b"), "bridge_ew_b")


def build_elf_props(prop_dir: Path):
    """生成银月城全套林冠古树、紫藤花树、花藤拱门、月泉、雕像、水晶、路灯等景物。"""
    prop_dir.mkdir(parents=True, exist_ok=True)

    def save_prop(im: Image.Image, name: str):
        trim_alpha(im, pad=2).save(prop_dir / f"{name}.webp", "WEBP", quality=92)

    # 4 款高辨识度精灵古树（彻底无石墙，用森林本身围合城池！）
    save_prop(tint_tree_to_elf(load_med("nature", "nat_base_06"), "emerald"), "tree_emerald_0")
    save_prop(tint_tree_to_elf(load_med("nature", "nat_base_07"), "emerald"), "tree_emerald_1")
    save_prop(tint_tree_to_elf(load_med("nature", "nat_base_06"), "wisteria"), "tree_wisteria")
    save_prop(tint_tree_to_elf(load_med("nature", "nat_base_08"), "moon"), "tree_moon_pine")

    # 精灵大地标
    save_prop(load_elf("nature", "nat_02"), "archway_vine")
    save_prop(load_elf("nature", "nat_03"), "archway_flower")
    save_prop(load_elf("special", "spec_00"), "fountain_moon")
    save_prop(build_moon_mother_tree(), "mother_tree")

    # 精灵路边自然与仪礼景物
    save_prop(load_elf("special", "spec_01"), "statue_angel")
    save_prop(load_elf("special", "spec_02"), "crystal_obelisk")
    save_prop(load_elf("special", "spec_04"), "lamp_bell")
    save_prop(load_elf("special", "spec_10"), "notice_board")
    save_prop(load_elf("nature", "nat_15"), "mushroom_glow")
    save_prop(load_elf("nature", "nat_12"), "rune_stone")
    save_prop(load_elf("nature", "nat_13"), "crystal_rock")
    save_prop(load_elf("nature", "nat_05"), "bush_flower")
    save_prop(load_elf("nature", "nat_00"), "flowerbox_0")
    save_prop(load_elf("nature", "nat_06"), "flowerbox_1")
    save_prop(load_elf("nature", "nat_08"), "fence_vine_0")
    save_prop(load_elf("nature", "nat_09"), "fence_vine_1")
    save_prop(load_elf("nature", "nat_04"), "stump_elf")
    save_prop(build_elf_stall(), "stall_elf")
    save_prop(load_elf("furniture", "furn_12"), "barrel_elf")
    save_prop(load_elf("furniture", "furn_06"), "crate_elf")
    save_prop(load_elf("furniture", "furn_07"), "planter_elf")


def main():
    bldg_dir = OUT / "buildings"
    bldg_dir.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)

    banners = crop_elf_banners()
    anchors: dict[str, dict] = {}
    built_images: list[tuple[str, Image.Image, dict]] = []

    def register(key: str, im: Image.Image, anchor: dict):
        im.save(bldg_dir / f"{key}.webp", "WEBP", quality=92)
        anchors[key] = anchor
        built_images.append((key, im, anchor))

    # ========== 1. 精修 6 栋精灵参考建筑 ==========
    # 实测 6 栋原图尺寸：brothel(474x232), guild(472x226), inn(470x232), shop(462x220), stable(461x240), temple(452x260)
    ref_specs = [
        ("bldg_elf_guild", "guild", 16, (290, 0, 470, 26), 0.495, 0.96),
        ("bldg_elf_inn", "inn", 16, (295, 0, 470, 34), 0.505, 0.96),
        ("bldg_elf_shop", "shop", 16, (280, 0, 464, 34), 0.500, 0.96),
        ("bldg_elf_brothel", "brothel", 16, (300, 0, 474, 34), 0.498, 0.96),
        ("bldg_elf_temple", "temple", 18, (275, 0, 450, 56), 0.498, 0.96),
        ("bldg_elf_stable", "stable", 16, (280, 0, 462, 26), 0.500, 0.96),
    ]
    for key, src_name, trim_b, wipe_box, ax, ay in ref_specs:
        im = clean_elf_reference(src_name, trim_bottom_px=trim_b, wipe_label_box=wipe_box)
        register(key, im, {"doorAnchorX": ax, "doorAnchorY": ay, "width": im.width, "height": im.height})

    # ========== 2. 拼装 10 栋银月城缺失特色功能建筑 ==========
    spec_angel = load_elf("special", "spec_01")
    spec_crystal = load_elf("special", "spec_02")
    spec_stained = load_elf("special", "spec_03")
    spec_book = load_elf("special", "spec_07")
    nat_rune = load_elf("nature", "nat_12")
    nat_mush = load_elf("nature", "nat_15")
    nat_crys = load_elf("nature", "nat_13")
    furn_barrels = load_elf("furniture", "furn_12")
    furn_table = load_elf("furniture", "furn_01")
    furn_potions = load_elf("furniture", "furn_04")
    furn_crate = load_elf("furniture", "furn_06")

    # 2.1 月露精靈酒館
    im, anc = assemble_elf_building(
        4, "emerald", "timber", "door_02", "win_01",
        stories=1, roof_row_variant=0,
        flank_banners=banners["flag_gold"],
        center_sign=banners["sign_mug"],
        left_prop=furn_table, right_prop=furn_barrels,
        lamps=True, flower_boxes=False,
    )
    register("bldg_elf_tavern", im, anc)

    # 2.2 秘銀弓箭工坊
    im, anc = assemble_elf_building(
        4, "teal", "mixed", "door_01", "win_00",
        stories=1, roof_row_variant=1,
        flank_banners=banners["flag_stag"],
        center_sign=banners["flag_leaf"],
        left_prop=furn_crate, right_prop=nat_rune,
        lamps=True,
    )
    register("bldg_elf_bowyer", im, anc)

    # 2.3 月光織葉裁縫
    im, anc = assemble_elf_building(
        3, "wisteria", "timber", "door_03", "win_02",
        stories=1, roof_row_variant=2,
        flank_banners=banners["flag_purple"],
        center_sign=banners["vine_hang"],
        lamps=False, flower_boxes=True,
    )
    register("bldg_elf_tailor", im, anc)

    # 2.4 自然奧術聖齋（双层银月蓝顶法师塔感）
    im, anc = assemble_elf_building(
        4, "moon", "stone", "door_00", "win_03",
        stories=2, roof_row_variant=1,
        center_upper_accent=spec_stained,
        center_sign=banners["sign_book"],
        flank_crystals=spec_crystal,
        left_prop=spec_book, right_prop=nat_crys,
        lamps=True,
    )
    register("bldg_elf_magic", im, anc)

    # 2.5 星露珠寶樹屋
    im, anc = assemble_elf_building(
        3, "moon", "mixed", "door_00", "win_03",
        stories=1, roof_row_variant=0,
        flank_banners=banners["flag_purple"],
        left_prop=furn_potions, right_prop=nat_crys,
        lamps=True, flower_boxes=True,
    )
    register("bldg_elf_jeweler", im, anc)

    # 2.6 風葉耳目亭
    im, anc = assemble_elf_building(
        3, "teal", "timber", "door_01", "win_00",
        stories=1, roof_row_variant=2,
        left_prop=nat_rune, right_prop=nat_mush,
        vines_eaves=True,
    )
    register("bldg_elf_informant", im, anc)

    # 2.7 光藤紋身館
    im, anc = assemble_elf_building(
        3, "wisteria", "mixed", "door_03", "win_01",
        stories=1, roof_row_variant=1,
        flank_banners=banners["flag_purple"],
        lamps=True, flower_boxes=True,
    )
    register("bldg_elf_tattoo", im, anc)

    # 2.8 銀月刻印齋
    im, anc = assemble_elf_building(
        3, "moon", "stone", "door_00", "win_02",
        stories=2, roof_row_variant=0,
        center_upper_accent=spec_stained,
        left_prop=nat_rune, right_prop=spec_book,
        lamps=True,
    )
    register("bldg_elf_carver", im, anc)

    # 2.9 月影聖樹王殿（宏伟 6 列双层精灵王殿！）
    im, anc = assemble_elf_building(
        6, "moon", "stone", "door_00", "win_03",
        stories=2, roof_row_variant=0,
        center_upper_accent=spec_stained,
        flank_banners=banners["flag_gold"],
        flank_statues=spec_angel,
        flank_crystals=spec_crystal,
        lamps=True, flower_boxes=True,
    )
    register("bldg_elf_palace_main", im, anc)

    # 2.10 王廷偏殿（4 列双层翡翠白石仪礼殿）
    im, anc = assemble_elf_building(
        4, "emerald", "stone", "door_00", "win_03",
        stories=2, roof_row_variant=1,
        flank_banners=banners["flag_leaf"],
        lamps=True, flower_boxes=True,
    )
    register("bldg_elf_palace_wing", im, anc)

    # ========== 3. 拼装 12 款多色系精灵民宅、紧凑斜街树屋与树冠大庄园 ==========
    house_specs = [
        # 2格紧凑斜街树屋（四色系，让斜向街道密密匝匝又有色彩韵律！）
        ("bldg_elf_house_em_sm", 2, "emerald", "timber", "door_01", "win_02", 1, 0, True, False),
        ("bldg_elf_house_mo_sm", 2, "moon", "stone", "door_00", "win_03", 1, 1, False, True),
        ("bldg_elf_house_wi_sm", 2, "wisteria", "timber", "door_03", "win_01", 1, 2, True, False),
        ("bldg_elf_house_au_sm", 2, "autumn", "timber", "door_02", "win_02", 1, 0, True, False),
        # 3格花藤林荫民宅（四色系）
        ("bldg_elf_house_em_md", 3, "emerald", "timber", "door_02", "win_02", 1, 1, True, False),
        ("bldg_elf_house_mo_md", 3, "moon", "mixed", "door_00", "win_03", 1, 0, True, True),
        ("bldg_elf_house_wi_md", 3, "wisteria", "mixed", "door_03", "win_01", 1, 2, True, False),
        ("bldg_elf_house_au_md", 3, "autumn", "timber", "door_01", "win_02", 1, 1, True, False),
        # 3格精装待售林间小筑（lots 专属）
        ("bldg_elf_cottage_lot", 3, "emerald", "mixed", "door_00", "win_02", 1, 0, True, True),
        # 4格双层树冠大庄园（三色系，用于贵族宅、树冠待售庄园与王殿区贵宅）
        ("bldg_elf_villa_em", 4, "emerald", "mixed", "door_00", "win_02", 2, 0, True, True),
        ("bldg_elf_villa_mo", 4, "moon", "stone", "door_00", "win_03", 2, 1, True, True),
        ("bldg_elf_villa_wi", 4, "wisteria", "mixed", "door_03", "win_01", 2, 2, True, True),
    ]
    for key, cols, rmode, wstyle, dname, wname, st, rv, fb, lmp in house_specs:
        im, anc = assemble_elf_building(
            cols, rmode, wstyle, dname, wname,
            stories=st, roof_row_variant=rv,
            flower_boxes=fb, lamps=lmp,
            flank_banners=(banners["flag_leaf"] if st == 2 and rmode == "emerald" else
                           banners["flag_purple"] if st == 2 and rmode == "wisteria" else None),
        )
        register(key, im, anc)

    # 写入 anchors.json
    (OUT / "anchors.json").write_text(json.dumps(anchors, indent=2, ensure_ascii=False), encoding="utf-8")

    # 导出地砖与景物
    build_elf_tiles(OUT / "tiles")
    build_elf_props(OUT / "props")

    # ========== 4. 渲染完整可视化审计图 scripts/_preview/silvermoon_kit_audit.png ==========
    cols_n = 5
    cell_w, cell_h = 320, 220
    rows_n = (len(built_images) + cols_n - 1) // cols_n
    audit = Image.new("RGBA", (cols_n * cell_w + 40, rows_n * cell_h + 260), (235, 244, 232, 255))
    draw = ImageDraw.Draw(audit)
    for idx, (key, im, anc) in enumerate(built_images):
        r = idx // cols_n
        c = idx % cols_n
        cx = 20 + c * cell_w
        cy = 20 + r * cell_h
        draw.rectangle([cx + 4, cy + 4, cx + cell_w - 6, cy + cell_h - 6], fill=(214, 232, 206, 255), outline=(120, 156, 112, 255))
        scale = min((cell_w - 28) / im.width, (cell_h - 42) / im.height, 1.0)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        disp = resize_px(im, nw, nh)
        px = cx + (cell_w - nw) // 2
        py = cy + cell_h - 14 - nh
        audit.alpha_composite(disp, (px, py))
        # 红十字标注门锚
        ax = px + int(nw * anc["doorAnchorX"])
        ay = py + int(nh * anc["doorAnchorY"])
        draw.line([(ax - 7, ay), (ax + 7, ay)], fill=(230, 40, 40, 255), width=2)
        draw.line([(ax, ay - 7), (ax, ay + 7)], fill=(230, 40, 40, 255), width=2)
        draw.text((cx + 10, cy + 8), f"{key} ({im.width}x{im.height})", fill=(28, 52, 28, 255))

    # 底部展示新做的树冠、花藤拱门、月辉之母圣树、月泉、精灵桥梁
    py0 = rows_n * cell_h + 30
    draw.text((24, py0 - 18), "Silvermoon Props & Tiles Preview:", fill=(24, 56, 30, 255))
    prop_names = [
        "tree_emerald_0", "tree_emerald_1", "tree_wisteria", "tree_moon_pine",
        "archway_vine", "archway_flower", "fountain_moon", "mother_tree",
        "statue_angel", "crystal_obelisk", "lamp_bell", "mushroom_glow", "rune_stone", "stall_elf",
    ]
    px = 24
    for pn in prop_names:
        pim = Image.open(OUT / "props" / f"{pn}.webp").convert("RGBA")
        sc = min(105 / pim.width, 130 / pim.height, 1.0)
        dp = resize_px(pim, max(1, int(pim.width * sc)), max(1, int(pim.height * sc)))
        audit.alpha_composite(dp, (px, py0 + 135 - dp.height))
        draw.text((px, py0 + 140), pn[:14], fill=(28, 52, 28, 255))
        px += max(dp.width, 76) + 14

    tile_names = ["stone_0", "plaza_0", "alley_0", "grass_0", "grass_3", "water_0", "carpet_0", "bridge_ns_l", "bridge_ns_r", "bridge_ew_t", "bridge_ew_b"]
    tx = 24
    ty = py0 + 165
    for tn in tile_names:
        tim = Image.open(OUT / "tiles" / f"{tn}.webp").convert("RGBA")
        audit.alpha_composite(tim, (tx, ty))
        draw.text((tx, ty + 66), tn[:10], fill=(28, 52, 28, 255))
        tx += 76

    audit_path = PREVIEW / "silvermoon_kit_audit.png"
    audit.save(audit_path)
    print(f"Built {len(built_images)} Silvermoon buildings + tiles + props -> {audit_path}")


if __name__ == "__main__":
    main()
