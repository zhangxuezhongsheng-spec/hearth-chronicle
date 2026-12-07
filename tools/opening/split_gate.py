#!/usr/bin/env python3
"""
將老大提供的寫實厚重中世紀石砌拱門＋哥德鐵藝橡木雙開門原圖（1218x990）
精準無損拆解為 3 張嚴絲合縫的透明 WebP 圖層：
1. gate-frame.webp      (1218x990)：石砌拱門外框、藍色星芒掛旗、兩側鐵藝壁燈與石階（門洞內透明）
2. gate-door-left.webp  (329x870) ：左扇厚重哥德鐵藝橡木門（含頂部拱形裁切）
3. gate-door-right.webp (326x870) ：右扇厚重哥德鐵藝橡木門（含頂部拱形裁切）
"""

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = Path(r"C:\Users\ASUS\.dsh\agy-link\media\session-9bceef99-6a22-495c-b4a3-5af58ca250ee-sha256_6327d6d8be54f9c2a905a2d06735b3f21-1yssdcl.png")
SOURCE_DIR = Path(__file__).resolve().parents[2]
OUT_DIR = SOURCE_DIR / "public" / "opening"

# 實測亞像素精準拱門門洞幾何參數（對應 1218x990 原圖）
LX = 280
RX = 935
SX = 609
TOP_Y = 88
ARCH_CY = 418
BOT_Y = 958


def make_arch_mask(w: int, h: int, inset: int = 0) -> Image.Image:
    """建立門洞形狀遮罩（白色=門洞內部，黑色=石牆外框），4x 超採樣抗鋸齒"""
    scale = 4
    m = Image.new("L", (w * scale, h * scale), 0)
    d = ImageDraw.Draw(m)
    lx = (LX + inset) * scale
    rx = (RX - inset) * scale
    cy = ARCH_CY * scale
    by = (BOT_Y - inset) * scale
    ry = (ARCH_CY - (TOP_Y + inset)) * scale
    d.rectangle([lx, cy, rx, by], fill=255)
    d.ellipse([lx, cy - ry, rx, cy + ry], fill=255)
    return m.resize((w, h), Image.Resampling.LANCZOS)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC).convert("RGB")
    w, h = img.size
    assert (w, h) == (1218, 990), f"Unexpected size {w}x{h}"

    # 1) 石拱門框：門洞內部挖透（稍微往內縮 2px 讓門板完全藏於石框陰影邊緣之後，閉合時零白縫）
    hole_mask = make_arch_mask(w, h, inset=2)
    frame_alpha = Image.eval(hole_mask, lambda v: 255 - v)
    frame_rgba = img.copy()
    frame_rgba.putalpha(frame_alpha)
    frame_out = OUT_DIR / "gate-frame.webp"
    frame_rgba.save(frame_out, "WEBP", quality=90, method=6)

    # 2) 兩扇門板：略往外擴 2px 確保閉合時與石框完美疊合不漏光
    door_mask = make_arch_mask(w, h, inset=-2)
    door_rgba = img.copy()
    door_rgba.putalpha(door_mask)

    left_door = door_rgba.crop((LX, TOP_Y, SX, BOT_Y))
    right_door = door_rgba.crop((SX, TOP_Y, RX, BOT_Y))

    left_out = OUT_DIR / "gate-door-left.webp"
    right_out = OUT_DIR / "gate-door-right.webp"
    left_door.save(left_out, "WEBP", quality=90, method=6)
    right_door.save(right_out, "WEBP", quality=90, method=6)

    print(f"Saved gate-frame.webp: {frame_rgba.size} ({frame_out.stat().st_size//1024}KB)")
    print(f"Saved gate-door-left.webp: {left_door.size} ({left_out.stat().st_size//1024}KB)")
    print(f"Saved gate-door-right.webp: {right_door.size} ({right_out.stat().st_size//1024}KB)")
    print(f"Percent rect -> left:{LX/w*100:.4f}% top:{TOP_Y/h*100:.4f}% lw:{(SX-LX)/w*100:.4f}% rw:{(RX-SX)/w*100:.4f}% h:{(BOT_Y-TOP_Y)/h*100:.4f}% sx:{SX/w*100:.4f}%")


if __name__ == "__main__":
    main()
