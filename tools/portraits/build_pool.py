#!/usr/bin/env python3
"""
通用角色立繪池批量處理工具（build_pool.py）
功能：
1. 掃描 _portrait_pool_raw/ 裡所有 <classId>_<m|f>_<n>.(jpg|jpeg|png|webp) 原圖
2. 自動去除外圍深色黑邊（如截圖殘留的黑條），還原乾淨純暖米白底
3. 輸出高畫質全身立繪 WebP -> public/portraits/pool/full/<id>.webp（供「角色設定」頁展示與放大）
4. 自動偵測人物頭頂與輪廓，精準裁出「頭部＋頸肩一小部分」1:1 正方形頭像 -> public/portraits/pool/avatar/<id>.webp（供左上角大圓框與全遊戲頭像使用）
5. 生成清單 -> src/data/portraitPoolManifest.json
6. 順手輸出一張全身＋圓形頭像對照總覽圖 -> _previews/portrait-pool-contact-sheet.png 供目視驗收
"""

import json
import os
import re
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SOURCE_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = SOURCE_DIR.parent
RAW_DIR = ROOT_DIR / "_portrait_pool_raw"
OUT_FULL = SOURCE_DIR / "public" / "portraits" / "pool" / "full"
OUT_AVATAR = SOURCE_DIR / "public" / "portraits" / "pool" / "avatar"
MANIFEST_PATH = SOURCE_DIR / "src" / "data" / "portraitPoolManifest.json"
SHEET_PATH = ROOT_DIR / "_previews" / "portrait-pool-contact-sheet.png"

FILENAME_RE = re.compile(r"^([a-z0-9_]+)_(m|f)_(\d+)\.(jpg|jpeg|png|webp)$", re.IGNORECASE)

FULL_HEIGHT = 960
AVATAR_SIZE = 256


def strip_dark_borders(img: Image.Image) -> Image.Image:
    """裁掉截圖外圍可能存在的深色/純黑邊條（如左右黑框）"""
    arr = np.asarray(img.convert("RGB"))
    h, w, _ = arr.shape
    # 計算每一欄／每一列的平均亮度，從四邊往內裁掉亮度 < 60 的純暗條
    col_mean = arr.mean(axis=(0, 2))
    row_mean = arr.mean(axis=(1, 2))
    left = 0
    while left < w // 6 and col_mean[left] < 60:
        left += 1
    right = w - 1
    while right > w - w // 6 and col_mean[right] < 60:
        right -= 1
    top = 0
    while top < h // 6 and row_mean[top] < 60:
        top += 1
    bottom = h - 1
    while bottom > h - h // 6 and row_mean[bottom] < 60:
        bottom -= 1
    # 額外多縮 2px 避免黑邊抗鋸齒殘影
    if left > 0:
        left = min(left + 2, w - 10)
    if right < w - 1:
        right = max(right - 2, left + 10)
    if top > 0:
        top = min(top + 2, h - 10)
    if bottom < h - 1:
        bottom = max(bottom - 2, top + 10)
    return img.crop((left, top, right + 1, bottom + 1))


def estimate_background_rgb(arr: np.ndarray) -> np.ndarray:
    """從圖片四個邊角估算暖米白背景色"""
    h, w, _ = arr.shape
    pad = max(6, min(h, w) // 40)
    samples = np.concatenate([
        arr[:pad, :pad].reshape(-1, 3),
        arr[:pad, -pad:].reshape(-1, 3),
        arr[-pad:, :pad].reshape(-1, 3),
        arr[-pad:, -pad:].reshape(-1, 3),
    ], axis=0)
    return np.median(samples, axis=0)


def smart_head_crop(img: Image.Image, is_hat_class: bool = False) -> Image.Image:
    """
    精準裁出「頭部＋頸肩領口」1:1 正方形頭像：
    - 偵測人物全身高度 H_char 與頭部區域水平重心 head_cx
    - 不會因為手持長槍／大斧往側邊延伸而把臉裁歪
    - 若是寬簷巫師帽（如 wizard），往下微調焦點確保臉部居中在圓框裡
    """
    rgb = img.convert("RGB")
    arr = np.asarray(rgb, dtype=np.float32)
    h, w, _ = arr.shape
    bg = estimate_background_rgb(arr)
    diff = np.linalg.norm(arr - bg, axis=2)
    fg = diff > 20.0

    ys, xs = np.where(fg)
    if len(ys) < 100:
        # 找不到明顯前景時退回偏上居中正方形
        side = int(min(w, h) * 0.45)
        cx = w // 2
        cy = int(h * 0.22)
        return _crop_padded_square(rgb, cx, cy, side, tuple(int(c) for c in bg))

    top_y = int(np.percentile(ys, 0.3))
    bot_y = int(np.percentile(ys, 99.7))
    char_h = max(bot_y - top_y, int(h * 0.5))

    # 找上段（頭與肩）的水平重心：避開伸到兩側的武器（長槍、大斧）
    # 取人物中央 55% 寬度區間內的頭部像素找重心
    mid_lo = int(w * 0.22)
    mid_hi = int(w * 0.78)
    head_band_top = top_y + int(char_h * (0.09 if is_hat_class else 0.02))
    head_band_bot = top_y + int(char_h * (0.26 if is_hat_class else 0.19))
    band = fg[max(0, head_band_top):min(h, head_band_bot), mid_lo:mid_hi]
    bys, bxs = np.where(band)
    if len(bxs) > 30:
        head_cx = int(mid_lo + np.median(bxs))
    else:
        head_cx = w // 2

    # 頭部正方形邊長：約全身高的 29.5%（剛好完整包住頭頂留白＋臉＋頸＋披肩／肩甲領口）
    if is_hat_class:
        # 戴高帽的法師（例如女法師巫師帽）：稍微放大取景框並向下移一點點讓臉部居於圓心
        crop_side = int(char_h * 0.31)
        crop_top = top_y + int(char_h * 0.06)
    else:
        crop_side = int(char_h * 0.295)
        crop_top = top_y - int(char_h * 0.032)

    cy = crop_top + crop_side // 2
    cropped = _crop_padded_square(rgb, head_cx, cy, crop_side, tuple(int(c) for c in bg))
    return cropped.resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)


def _crop_padded_square(img: Image.Image, cx: int, cy: int, side: int, bg_rgb: tuple[int, int, int]) -> Image.Image:
    """以 (cx, cy) 為中心裁出 side×side，若超出原圖邊界則用背景色柔和補齊"""
    half = side // 2
    x0 = cx - half
    y0 = cy - half
    canvas = Image.new("RGB", (side, side), bg_rgb)
    sx0 = max(0, x0)
    sy0 = max(0, y0)
    sx1 = min(img.width, x0 + side)
    sy1 = min(img.height, y0 + side)
    if sx1 > sx0 and sy1 > sy0:
        patch = img.crop((sx0, sy0, sx1, sy1))
        canvas.paste(patch, (sx0 - x0, sy0 - y0))
    return canvas


def build_contact_sheet(entries: list[dict]):
    """產生全身立繪＋圓形頭像對照預覽表，方便人工逐張確認裁剪品質"""
    if not entries:
        return
    cols = min(5, len(entries))
    rows = (len(entries) + cols - 1) // cols
    cell_w, cell_h = 260, 290
    sheet = Image.new("RGB", (cols * cell_w + 20, rows * cell_h + 20), (242, 236, 224))
    draw = ImageDraw.Draw(sheet)

    for idx, item in enumerate(entries):
        r, c = divmod(idx, cols)
        ox = 10 + c * cell_w
        oy = 10 + r * cell_h
        full_img = Image.open(OUT_FULL / f"{item['id']}.webp").convert("RGB")
        av_img = Image.open(OUT_AVATAR / f"{item['id']}.webp").convert("RGB")

        # 左側縮略全身圖
        full_thumb = full_img.copy()
        full_thumb.thumbnail((148, 235), Image.Resampling.LANCZOS)
        sheet.paste(full_thumb, (ox + 6, oy + 26))

        # 右側圓形頭像（模擬遊戲左上角大圓框效果）
        av_small = av_img.resize((88, 88), Image.Resampling.LANCZOS)
        mask = Image.new("L", (88, 88), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, 87, 87), fill=255)
        # 金色圓環框
        draw.ellipse((ox + 160, oy + 40, ox + 252, oy + 132), fill=(212, 175, 95), outline=(45, 32, 18), width=2)
        sheet.paste(av_small, (ox + 162, oy + 42), mask)

        # 標籤文字
        draw.text((ox + 8, oy + 6), item["id"], fill=(48, 34, 22))
        draw.rectangle((ox + 2, oy + 2, ox + cell_w - 4, oy + cell_h - 4), outline=(196, 180, 152), width=1)

    SHEET_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(SHEET_PATH)
    print(f"Contact sheet saved: {SHEET_PATH}")


def main():
    OUT_FULL.mkdir(parents=True, exist_ok=True)
    OUT_AVATAR.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)

    if not RAW_DIR.exists():
        print(f"Raw directory not found: {RAW_DIR}", file=sys.stderr)
        sys.exit(1)

    # 清理舊的輸出檔案以保持與 raw 完全同步
    for p in OUT_FULL.glob("*.webp"):
        p.unlink()
    for p in OUT_AVATAR.glob("*.webp"):
        p.unlink()

    manifest: dict[str, dict[str, list[dict[str, str]]]] = {}
    all_entries: list[dict] = []

    files = sorted(RAW_DIR.iterdir(), key=lambda p: p.name.lower())
    for path in files:
        if not path.is_file():
            continue
        m = FILENAME_RE.match(path.name)
        if not m:
            continue
        class_id, g_short, num = m.group(1).lower(), m.group(2).lower(), int(m.group(3))
        gender = "male" if g_short == "m" else "female"
        entry_id = f"{class_id}_{g_short}_{num}"

        img = Image.open(path)
        img = strip_dark_borders(img)

        # 1) 全身立繪 WebP
        scale = FULL_HEIGHT / img.height
        full_w = max(1, int(round(img.width * scale)))
        full_resized = img.convert("RGB").resize((full_w, FULL_HEIGHT), Image.Resampling.LANCZOS)
        full_out = OUT_FULL / f"{entry_id}.webp"
        full_resized.save(full_out, "WEBP", quality=86, method=5)

        # 2) 精準頭部特寫正方形頭像 WebP
        is_hat = (entry_id == "wizard_f_1")
        avatar_img = smart_head_crop(img, is_hat_class=is_hat)
        avatar_out = OUT_AVATAR / f"{entry_id}.webp"
        avatar_img.save(avatar_out, "WEBP", quality=88, method=5)

        entry = {
            "id": entry_id,
            "full": f"portraits/pool/full/{entry_id}.webp",
            "avatar": f"portraits/pool/avatar/{entry_id}.webp",
        }
        manifest.setdefault(class_id, {"male": [], "female": []})[gender].append(entry)
        all_entries.append(entry)
        print(f"Processed {entry_id}: full={full_w}x{FULL_HEIGHT} ({full_out.stat().st_size//1024}KB), avatar={AVATAR_SIZE}x{AVATAR_SIZE} ({avatar_out.stat().st_size//1024}KB)")

    MANIFEST_PATH.write_text(json.dumps({"version": 1, "classes": manifest}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote manifest ({len(all_entries)} entries): {MANIFEST_PATH}")
    build_contact_sheet(all_entries)


if __name__ == "__main__":
    main()
