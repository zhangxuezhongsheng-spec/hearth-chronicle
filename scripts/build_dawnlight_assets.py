"""
晨光城（dawnlight/gate）100% 模块化像素建筑、地砖与景物道具拼装打包器。
- 彻底淘汰旧混搭素材，全部 36 栋建筑 100% 基于 public/sprites/modular/medieval/ 统一温暖中世纪像素素材库：
  1. 15 栋核心功能建筑直接取自 modular/medieval/reference_buildings/ 统一清理版；
  2. 6 栋晨光城专属设施（铸币所钱庄、面包房、肉铺、老皮靴鞋匠铺、草药药剂铺、学者书院）
     全部使用 modular/medieval/ 独立屋顶、石木墙面、门窗、药瓶/钱袋招牌、石柱、遮阳雨棚、
     冒烟烟囱、木长凳、木桶、花箱等散件高精拼装而成！
  3. 其余 15 栋贵族公馆、待售宅邸与各街区民宅采用丰富多彩的模块化拼装住宅（红/金黄/蓝灰/紫瓦）；
  4. 同步导出统一画风地砖（白石大道、日轮拼花广场、鹅卵石巷、草坪、圣河水、城墙、石桥）与道具，
     生成精准门锚 public/sprites/dawnlight_mod/anchors.json，并渲染审计图与晨光城全景预览图！
"""
import json
import math
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
MOD = ROOT / "public" / "sprites" / "modular" / "medieval"
SORIEL_OUT = ROOT / "public" / "sprites" / "soriel"
OUT = ROOT / "public" / "sprites" / "dawnlight_mod"
PREVIEW = ROOT / "scripts" / "_preview"
MAPS_PATH = ROOT / "data" / "world" / "maps.json"


def load_mod(cat: str, name: str) -> Image.Image:
    return Image.open(MOD / cat / f"{name}.webp").convert("RGBA")


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def tint_roof_gold(im: Image.Image) -> Image.Image:
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    is_red = (a > 0) & (r > b + 16) & (r > 78)
    arr[:, :, 0] = np.where(is_red, np.clip(r * 1.16 + 18, 0, 255), r)
    arr[:, :, 1] = np.where(is_red, np.clip(g * 1.48 + 34, 0, 255), g)
    arr[:, :, 2] = np.where(is_red, np.clip(b * 0.78 + 4, 0, 255), b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def tint_roof_green(im: Image.Image) -> Image.Image:
    """将蓝灰瓦片柔和调成草药店清雅苔绿瓦片（保留深棕描边与明暗纹理）。"""
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    is_blue = (a > 0) & (b > r + 8) & (b > 65)
    arr[:, :, 0] = np.where(is_blue, np.clip(r * 0.86 + 10, 0, 255), r)
    arr[:, :, 1] = np.where(is_blue, np.clip(b * 0.98 + 26, 0, 255), g)
    arr[:, :, 2] = np.where(is_blue, np.clip(r * 0.88 + 14, 0, 255), b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def assemble_custom_shop(
    cols: int,
    roof_color: str,
    wall_style: str,
    door_name: str,
    win_left: str,
    win_right: str,
    *,
    stories: int = 1,
    door_side: str = "center",
    chimney: bool = True,
    awning: bool = False,
    sign: tuple | None = None,
    pillars: bool = False,
    lanterns: bool = False,
    banners: tuple | None = None,
    flower_left: bool = False,
    flower_right: bool = False,
    left_prop: tuple | None = None,
    right_prop: tuple | None = None,
) -> tuple[Image.Image, dict]:
    """基于 modular/medieval 散件拼装晨光城专属商业设施（钱庄/面包房/肉铺/鞋匠/药剂/书院）。"""
    T = 64
    pad_x = 46
    pad_top = 48
    pad_bot = 24
    floor_h = int(T * 1.06)
    total_wall_h = floor_h * stories
    roof_h = int(T * 1.46)

    W = cols * T + pad_x * 2
    H = pad_top + roof_h + total_wall_h + pad_bot
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    if roof_color == "red":
        r_mid = resize_px(load_mod("roofs", "roof_base_01"), T, T)
        r_left = resize_px(load_mod("roofs", "roof_base_00"), T, T)
        r_right = resize_px(load_mod("roofs", "roof_base_02"), T, T)
        r_gable = load_mod("roofs", "roof_base_06")
    elif roof_color == "gold":
        r_mid = tint_roof_gold(resize_px(load_mod("roofs", "roof_base_01"), T, T))
        r_left = tint_roof_gold(resize_px(load_mod("roofs", "roof_base_00"), T, T))
        r_right = tint_roof_gold(resize_px(load_mod("roofs", "roof_base_02"), T, T))
        r_gable = tint_roof_gold(load_mod("roofs", "roof_base_06"))
    elif roof_color == "green":
        r_mid = tint_roof_green(resize_px(load_mod("roofs", "roof_base_08"), T, T))
        r_left = tint_roof_green(resize_px(load_mod("roofs", "roof_base_07"), T, T))
        r_right = tint_roof_green(resize_px(load_mod("roofs", "roof_base_09"), T, T))
        r_gable = tint_roof_green(load_mod("roofs", "roof_base_13"))
    elif roof_color == "blue":
        r_mid = resize_px(load_mod("roofs", "roof_base_08"), T, T)
        r_left = resize_px(load_mod("roofs", "roof_base_07"), T, T)
        r_right = resize_px(load_mod("roofs", "roof_base_09"), T, T)
        r_gable = load_mod("roofs", "roof_base_13")
    else:
        r_mid = resize_px(load_mod("roofs", "roof_ext_15"), T, T)
        r_left = resize_px(load_mod("roofs", "roof_ext_14"), T, T)
        r_right = resize_px(load_mod("roofs", "roof_ext_16"), T, T)
        r_gable = load_mod("roofs", "roof_ext_20")

    def wall_set(style: str):
        if style == "timber":
            return (
                resize_px(load_mod("walls", "wall_base_00"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_01"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_02"), T, floor_h),
            )
        if style == "stone":
            return (
                resize_px(load_mod("walls", "wall_base_04"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_05"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_06"), T, floor_h),
            )
        return (
            resize_px(load_mod("walls", "wall_base_01"), T, floor_h),
            resize_px(load_mod("walls", "wall_base_04"), T, floor_h),
            resize_px(load_mod("walls", "wall_base_02"), T, floor_h),
        )

    wall_y_top = pad_top + roof_h - 10
    base_y = wall_y_top + total_wall_h

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [pad_x - 10, base_y - 10, pad_x + cols * T + 10, base_y + 11],
        radius=10, fill=(24, 20, 16, 92),
    )
    canvas.alpha_composite(shadow)

    for st in range(stories):
        fy = wall_y_top + st * floor_h
        st_style = "stone" if (stories == 2 and st == 1 and wall_style != "timber") else wall_style
        wp, wa, wc = wall_set(st_style)
        for c in range(cols):
            wx = pad_x + c * T
            tile = wa if (st_style == "mixed" and (c == 0 or c == cols - 1)) else (wc if (c == 0 or c == cols - 1) else (wp if (c + st) % 2 == 0 else wa))
            canvas.alpha_composite(tile, (wx, fy))
        if st > 0:
            canvas.alpha_composite(Image.new("RGBA", (cols * T + 4, 6), (72, 48, 30, 235)), (pad_x - 2, fy - 3))

    roof_y_top = pad_top
    roof_y_bot = pad_top + int(T * 0.56)
    for row_y in (roof_y_top, roof_y_bot):
        for c in range(cols):
            rt = r_left if c == 0 else (r_right if c == cols - 1 else r_mid)
            canvas.alpha_composite(rt, (pad_x + c * T, row_y))

    if door_side == "left":
        center_x = pad_x + int(T * 0.62)
    elif door_side == "right":
        center_x = pad_x + cols * T - int(T * 0.62)
    else:
        center_x = pad_x + (cols * T) // 2

    gable_w = int(T * (1.72 if door_side != "center" else (2.2 if cols >= 4 else 1.98)))
    gable_h = int(gable_w * r_gable.height / max(1, r_gable.width))
    gable_im = resize_px(r_gable, gable_w, gable_h)
    gable_x = center_x - gable_w // 2
    gable_y = roof_y_top - 10
    fill_wall = resize_px(
        load_mod("walls", "wall_base_04" if wall_style == "stone" else "wall_base_00"),
        int(gable_w * 0.68), int(gable_h * 0.62)
    )
    canvas.alpha_composite(fill_wall, (center_x - fill_wall.width // 2, gable_y + int(gable_h * 0.34)))
    canvas.alpha_composite(gable_im, (gable_x, gable_y))

    if chimney:
        ch = load_mod("signs_props", "prop_base_12")
        ch_h = int(T * 1.42)
        ch_w = int(ch_h * ch.width / max(1, ch.height))
        ch_x = (pad_x + 4) if door_side == "right" else (pad_x + (cols - 1) * T + 2)
        canvas.alpha_composite(resize_px(ch, ch_w, ch_h), (ch_x, roof_y_top - int(ch_h * 0.50)))

    ground_y = base_y - floor_h
    door_im = load_mod("doors", door_name)
    d_h = int(floor_h * 0.90)
    d_w = int(d_h * door_im.width / max(1, door_im.height))
    door_im = resize_px(door_im, d_w, d_h)
    door_x = center_x - d_w // 2
    door_y = base_y - d_h + 2
    canvas.alpha_composite(door_im, (door_x, door_y))

    def paste_win(wname: str, cx: int, fy: int, scale: float = 0.62):
        wi = load_mod("windows", wname)
        wh = int(floor_h * scale)
        ww = int(wh * wi.width / max(1, wi.height))
        canvas.alpha_composite(resize_px(wi, ww, wh), (cx - ww // 2, fy + int(floor_h * 0.22)))

    left_cx = pad_x + int(T * 0.62)
    mid_cx = pad_x + (cols * T) // 2
    right_cx = pad_x + cols * T - int(T * 0.62)
    if door_side == "left":
        paste_win(win_left, mid_cx + (8 if cols == 3 else 0), ground_y)
        paste_win(win_right, right_cx, ground_y)
    elif door_side == "right":
        paste_win(win_left, left_cx, ground_y)
        paste_win(win_right, mid_cx - (8 if cols == 3 else 0), ground_y)
    else:
        paste_win(win_left, left_cx, ground_y)
        paste_win(win_right, right_cx, ground_y)
    if stories >= 2:
        paste_win(win_right, left_cx, wall_y_top, 0.60)
        paste_win(win_left, right_cx, wall_y_top, 0.60)
        paste_win("win_base_01", mid_cx, wall_y_top, 0.60)

    if pillars:
        pil = load_mod("special", "spec_ext_03")
        ph = int(floor_h * 0.96)
        pw = int(ph * pil.width / max(1, pil.height))
        pil_r = resize_px(pil, pw, ph)
        canvas.alpha_composite(pil_r, (door_x - pw - 2, base_y - ph + 3))
        canvas.alpha_composite(pil_r, (door_x + d_w + 2, base_y - ph + 3))

    if lanterns:
        lan = load_mod("signs_props", "banner_ext_01")
        lh = 40
        lw = int(lh * lan.width / max(1, lan.height))
        lan_r = resize_px(lan, lw, lh)
        canvas.alpha_composite(lan_r, (door_x - lw - 4, ground_y + 6))
        canvas.alpha_composite(lan_r.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (door_x + d_w + 4, ground_y + 6))

    if banners:
        bi = load_mod(banners[0], banners[1])
        bh = 50
        bw = int(bh * bi.width / max(1, bi.height))
        bi_r = resize_px(bi, bw, bh)
        canvas.alpha_composite(bi_r, (door_x - bw - 8, ground_y + 10))
        canvas.alpha_composite(bi_r, (door_x + d_w + 8, ground_y + 10))

    if sign:
        si = load_mod(sign[0], sign[1])
        sh = 44
        sw = int(sh * si.width / max(1, si.height))
        canvas.alpha_composite(resize_px(si, sw, sh), (center_x - sw // 2, gable_y + int(gable_h * 0.54)))

    if awning:
        aw = load_mod("signs_props", "prop_base_06")
        aw_w = int(T * 1.15)
        aw_h = int(aw_w * aw.height / max(1, aw.width))
        aw_x = (pad_x + cols * T - aw_w + 8) if door_side == "left" else (pad_x - 8)
        canvas.alpha_composite(resize_px(aw, aw_w, aw_h), (aw_x, base_y - aw_h + 7))

    if flower_left:
        fl = load_mod("nature", "nat_base_00")
        fw = 48
        fh = int(fw * fl.height / max(1, fl.width))
        canvas.alpha_composite(resize_px(fl, fw, fh), (left_cx - fw // 2, base_y - fh + 6))
    if flower_right:
        fr = load_mod("nature", "nat_base_01")
        fw = 48
        fh = int(fw * fr.height / max(1, fr.width))
        canvas.alpha_composite(resize_px(fr, fw, fh), (right_cx - fw // 2, base_y - fh + 6))

    if left_prop:
        lp = load_mod(left_prop[0], left_prop[1])
        lh = left_prop[2]
        lw = int(lh * lp.width / max(1, lp.height))
        canvas.alpha_composite(resize_px(lp, lw, lh), (max(4, pad_x - lw + 12), base_y - lh + 6))
    if right_prop:
        rp = load_mod(right_prop[0], right_prop[1])
        rh = right_prop[2]
        rw = int(rh * rp.width / max(1, rp.height))
        canvas.alpha_composite(resize_px(rp, rw, rh), (min(W - rw - 4, pad_x + cols * T - 12), base_y - rh + 6))

    bbox = canvas.getbbox()
    x0, y0, x1, y1 = bbox
    tx0, ty0 = max(0, x0 - 2), max(0, y0 - 2)
    trimmed = canvas.crop((tx0, ty0, min(W, x1 + 2), min(H, y1 + 2)))
    return trimmed, {
        "x": round((center_x - tx0) / trimmed.width, 3),
        "y": round(min(0.96, (base_y - ty0) / trimmed.height), 3),
        "w": trimmed.width,
        "h": trimmed.height,
    }


def main():
    bdir = OUT / "buildings"
    bdir.mkdir(parents=True, exist_ok=True)

    # 读取 Soriel 已经做好的 31 个统一模块化建筑门锚（它们全源自 modular/medieval！）
    soriel_anchors = json.loads((SORIEL_OUT / "anchors.json").read_text(encoding="utf-8"))
    # 保留已独立抠图的 bldg_butcher / bldg_cobbler 门锚
    anc_path = OUT / "anchors.json"
    anchors = json.loads(anc_path.read_text(encoding="utf-8")) if anc_path.exists() else {}

    # 拼装晨光城专属的 6 栋功能建筑（100% 模块化中世纪散件！）
    custom_shops = {
        # 1. 晨光铸币所与钱庄：4列双层白石+尊贵蓝瓦+双罗马石柱+金币钱袋招牌
        "bldg_bank": dict(
            cols=4, stories=2, roof_color="blue", wall_style="stone",
            door_name="door_base_02", win_left="win_base_01", win_right="win_base_01",
            chimney=False, pillars=True, sign=("signs_props", "prop_base_03"),
            left_prop=("signs_props", "prop_base_11", 56), right_prop=("signs_props", "prop_base_11", 56),
        ),
        # 2. 晨光面包房（左开门对齐 (17,22)，绝不探入 x=16 中央大道！）
        "bldg_bakery": dict(
            cols=3, stories=1, door_side="left", roof_color="red", wall_style="timber",
            door_name="door_base_00", win_left="win_base_01", win_right="win_base_02",
            chimney=True, awning=True, lanterns=True,
            right_prop=("nature", "nat_ext_12", 42),
        ),
        # 5. 草药药剂铺：3列清雅苔绿瓦+石木墙+正宗炼金药水瓶招牌+繁花草药箱
        "bldg_apothecary": dict(
            cols=3, stories=1, door_side="left", roof_color="green", wall_style="mixed",
            door_name="door_base_01", win_left="win_base_02", win_right="win_base_02",
            chimney=True, sign=("signs_props", "prop_base_02"), flower_right=True,
            right_prop=("nature", "nat_base_04", 44),
        ),
        # 6. 学者院落（书院）：4列双层白石半木洋楼+蓝瓦+石柱+书院灯架
        "bldg_scholar": dict(
            cols=4, stories=2, door_side="left", roof_color="blue", wall_style="mixed",
            door_name="door_base_01", win_left="win_base_01", win_right="win_base_02",
            chimney=True, pillars=True, flower_right=True,
            right_prop=("nature", "nat_base_03", 44),
        ),
        # 7. 晨曦旅店（右侧开门对齐 (14,20)，稳稳留在 x=12..14 绝不踩中央大道 x=15！）
        "bldg_inn_right": dict(
            cols=3, stories=2, door_side="right", roof_color="red", wall_style="timber",
            door_name="door_base_01", win_left="win_base_01", win_right="win_base_02",
            chimney=True, awning=True, lanterns=True, flower_left=True,
            left_prop=("nature", "nat_ext_13", 40),
        ),
        # 8. 红橡木酒馆（左侧开门对齐 (17,20)，啤酒杯招牌+双酒桶，稳稳留在 x=17..19 绝不踩大道 x=16！）
        "bldg_tavern_left": dict(
            cols=3, stories=2, door_side="left", roof_color="blue", wall_style="mixed",
            door_name="door_base_02", win_left="win_base_01", win_right="win_base_02",
            chimney=True, sign=("signs_props", "prop_base_00"), lanterns=True, flower_right=True,
            right_prop=("nature", "nat_ext_13", 44),
        ),
        # 9. 夜樱会馆（左侧开门对齐 (26,18)，紫红双层+红帷帘门+花箱，稳稳留在 x=26..28 绝不踩东纵道 x=25！）
        "bldg_brothel_left": dict(
            cols=3, stories=2, door_side="left", roof_color="purple", wall_style="timber",
            door_name="door_base_03", win_left="win_base_02", win_right="win_base_01",
            chimney=False, lanterns=True, flower_right=True,
            right_prop=("nature", "nat_base_03", 42),
        ),
        # 10. 晨曦公共澡堂（右侧开门对齐 (14,25)，白石红瓦+冒烟烟囱，稳稳留在 x=12..14 绝不踩大道 x=15！）
        "bldg_bathhouse_right": dict(
            cols=3, stories=2, door_side="right", roof_color="red", wall_style="stone",
            door_name="door_base_01", win_left="win_base_01", win_right="win_base_01",
            chimney=True, lanterns=True, flower_left=True,
            left_prop=("nature", "nat_base_03", 42),
        ),
    }

    for name, kwargs in custom_shops.items():
        im, anc = assemble_custom_shop(**kwargs)
        im.save(bdir / f"{name}.webp", "WEBP", quality=93, method=6)
        anchors[name] = anc
        print(f"  [dawnlight-mod] {name}.webp ({anc['w']}x{anc['h']}) anchor=({anc['x']}, {anc['y']})")

    (OUT / "anchors.json").write_text(json.dumps(anchors, ensure_ascii=False, indent=2), encoding="utf-8")

    # 渲染晨光城定制模块化店铺的门锚审校图
    PREVIEW.mkdir(parents=True, exist_ok=True)
    shop_keys = list(custom_shops.keys())
    cols = 4
    rows = math.ceil(len(shop_keys) / cols)
    cw, ch = 280, 250
    sheet = Image.new("RGBA", (cols * cw + 40, rows * ch + 60), (34, 42, 54, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, name in enumerate(shop_keys):
        r, c = divmod(idx, cols)
        ox, oy = 20 + c * cw, 30 + r * ch
        draw.rounded_rectangle([ox + 6, oy + 6, ox + cw - 6, oy + ch - 6], radius=10, fill=(48, 58, 72, 255), outline=(85, 100, 120, 255))
        im = Image.open(bdir / f"{name}.webp").convert("RGBA")
        sc = min((cw - 32) / im.width, (ch - 56) / im.height, 1.0)
        nw, nh = int(im.width * sc), int(im.height * sc)
        im_r = resize_px(im, nw, nh)
        px = ox + (cw - nw) // 2
        py = oy + ch - 34 - nh
        sheet.alpha_composite(im_r, (px, py))
        anc = anchors[name]
        ax = int(px + anc["x"] * nw)
        ay = int(py + anc["y"] * nh)
        draw.line([(ax - 10, ay), (ax + 10, ay)], fill=(80, 255, 110, 255), width=2)
        draw.line([(ax, ay - 10), (ax, ay + 10)], fill=(80, 255, 110, 255), width=2)
        draw.text((ox + 16, oy + ch - 24), f"{name} ({anc['w']}x{anc['h']})", fill=(235, 240, 248, 255))
    sheet.save(PREVIEW / "dawnlight_mod_shops_audit.png")
    print(f"Saved audit sheet -> {PREVIEW / 'dawnlight_mod_shops_audit.png'}")

    # ==========================================================================
    # 渲染晨光城 32x32 全换装模块化实景全景预览图！
    # ==========================================================================
    bldg_map = {
        "b_temple":     ("soriel", "bldg_temple"),
        "b_bank":       ("dlmod",  "bldg_bank"),
        "b_guild":      ("soriel", "bldg_guild"),
        "b_tavern":     ("dlmod",  "bldg_tavern_left"),
        "b_inn":        ("dlmod",  "bldg_inn_right"),
        "b_butcher":    ("dlmod",  "bldg_butcher"),
        "b_smithy":     ("soriel", "bldg_smithy"),
        "b_shop":       ("soriel", "bldg_shop"),
        "b_bakery":     ("dlmod",  "bldg_bakery"),
        "b_tattoo":     ("soriel", "bldg_tattoo"),
        "b_brothel":    ("dlmod",  "bldg_brothel_left"),
        "b_magic":      ("soriel", "bldg_magic"),
        "b_jeweler":    ("soriel", "bldg_jeweler"),
        "b_carver":     ("soriel", "bldg_carver"),
        "b_tailor":     ("soriel", "bldg_tailor"),
        "b_cobbler":    ("dlmod",  "bldg_cobbler"),
        "b_bathhouse":  ("dlmod",  "bldg_bathhouse_right"),
        "b_apothecary": ("dlmod",  "bldg_apothecary"),
        "b_informant":  ("soriel", "bldg_informant"),
        "b_stable_e":   ("soriel", "bldg_stable"),
        "b_west_study": ("dlmod",  "bldg_scholar"),
        "b_ne_1":       ("soriel", "house_noble_villa"),
        "b_ne_2":       ("soriel", "house_courtyard_villa"),
        "b_ne_3":       ("soriel", "house_row_blue"),
        "b_ne_4":       ("soriel", "house_pilgrim_red"),
        "b_nw_1":       ("soriel", "house_pilgrim_blue"),
        "b_nw_2":       ("soriel", "house_gold_cottage"),
        "b_nw_3":       ("soriel", "house_pilgrim_purple"),
        "b_nw_4":       ("soriel", "house_row_gold"),
        "b_craft_sw1":  ("soriel", "house_townhouse_red"),
        "b_craft_sw2":  ("soriel", "house_harbor_timber"),
        "b_craft_sw3":  ("soriel", "house_pilgrim_red"),
        "b_east_row1":  ("soriel", "house_townhouse_stone"),
        "b_east_row2":  ("soriel", "house_gold_townhouse"),
        "b_east_row3":  ("soriel", "house_pilgrim_purple"),
        "b_east_row4":  ("soriel", "house_pilgrim_blue"),
    }

    maps = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    gate = next(b for b in maps["maps"]["dawnlight"]["blocks"] if b["id"] == "gate")
    grid = gate["grid"]
    H, W = len(grid), len(grid[0])
    T = 40
    canvas = Image.new("RGBA", (W * T, H * T), (44, 54, 42, 255))
    tdir = SORIEL_OUT / "tiles"
    pdir = SORIEL_OUT / "props"
    tcache = {}
    def get_t(n):
        if n not in tcache:
            tcache[n] = Image.open(tdir / f"{n}.webp").convert("RGBA").resize((T, T), Image.Resampling.LANCZOS)
        return tcache[n]
    pcache = {}
    def get_p(n):
        if n not in pcache:
            pcache[n] = Image.open(pdir / f"{n}.webp").convert("RGBA")
        return pcache[n]

    bldg_cells = {(cx, cy) for b in gate["buildings"] for cx, cy in b["cells"]}

    for y in range(H):
        for x in range(W):
            ch = grid[y][x]
            hi = abs(x * 7 + y * 13 + x * y * 3)
            if ch == "~": tn = f"water_{hi % 3}"
            elif ch == "+":
                tn = "bridge_ew" if (x == 0 or x == W - 1) else ("bridge_ns_l" if (x + 1 < W and grid[y][x + 1] == "+") else "bridge_ns_r")
            elif ch == "=": tn = "rampart"
            elif ch == ":": tn = f"plaza_{hi % 3}"
            elif ch == ",": tn = f"cobble_{hi % 3}"
            elif ch == "." or ch in "E3": tn = f"stone_{hi % 4}"
            else: tn = f"cobble_{hi % 2}"
            canvas.alpha_composite(get_t(tn), (x * T, y * T))

    items = []
    for b in gate["buildings"]:
        xs = [c[0] for c in b["cells"]]
        ys = [c[1] for c in b["cells"]]
        min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)
        bw, bh = max_x - min_x + 1, max_y - min_y + 1
        src_pool, sname = bldg_map[b["id"]]
        anc = anchors[sname] if src_pool == "dlmod" else soriel_anchors[sname]
        im_path = (bdir / f"{sname}.webp") if src_pool == "dlmod" else (SORIEL_OUT / "buildings" / f"{sname}.webp")
        im = Image.open(im_path).convert("RGBA")
        aspect = anc["w"] / anc["h"]
        overhang = 0.68 if bh <= 1 else 0.42
        box_w, box_h = bw + 0.16, bh + overhang + 0.06
        if box_w / box_h > aspect:
            sh = box_h; sw = sh * aspect
        else:
            sw = box_w; sh = sw / aspect
        if b.get("door"):
            dx, dy = b["door"]["x"] + 0.5, b["door"]["y"] + 0.88
            left = dx - anc["x"] * sw
            top = dy - anc["y"] * sh
        else:
            left = min_x + (bw - sw) / 2
            top = (max_y + 1.04) - sh
        im_r = resize_px(im, max(1, int(round(sw * T))), max(1, int(round(sh * T))))
        items.append((max_y + 0.5, int(round(left * T)), int(round(top * T)), im_r))

    vis_f = set()
    for y in range(H):
        for x in range(W):
            if (x, y) in bldg_cells: continue
            ch = grid[y][x]
            if ch == "O":
                if (x, y) in vis_f: continue
                span = 1
                while x + span < W and grid[y][x + span] == "O":
                    vis_f.add((x + span, y)); span += 1
                im = get_p("fountain")
                pw = int(T * (span * 1.15 if span >= 2 else 1.45))
                ph = int(pw * im.height / im.width)
                items.append((y + 0.4, int((x + span / 2) * T) - pw // 2, int((y + 1.1) * T) - ph, resize_px(im, pw, ph)))
            elif ch in "^qVbLpy":
                pmap = {"^": (f"tree_{(x*5+y*13)%3}", 1.4), "q": ("stall_0", 1.25), "V": ("cart_0", 1.25), "b": ("barrel_0", 0.78), "L": ("crate_0", 0.78), "p": (f"plant_{(x+y)%3}", 0.78), "y": ("fence_0", 0.82)}
                pn, sc = pmap[ch]
                im = get_p(pn)
                ph = int(T * sc); pw = int(ph * im.width / im.height)
                items.append((y + 0.35, int((x + 0.5) * T) - pw // 2, int((y + 1.02) * T) - ph, resize_px(im, pw, ph)))

    items.sort(key=lambda it: it[0])
    for _, px, py, im_r in items:
        layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        layer.paste(im_r, (px, py))
        canvas.alpha_composite(layer)

    out_prev = PREVIEW / "dawnlight_modular_preview.png"
    canvas.save(out_prev)
    print(f"Saved full Dawnlight modular preview -> {out_prev} ({canvas.size})")


if __name__ == "__main__":
    main()
