#!/usr/bin/env python3
"""
處理老大上傳的《爐火傳說 · HEARTHFIRE LEGENDS》高清招牌圖：
1. 精準修復左右邊緣的半透明 < 和 > 翻頁圓鈕（對稱／鄰域紋理無縫修補）
2. 外圍純暗褐背景透過邊界連通域柔和去底（保留招牌內部全部深色木紋、陰影與燈光）
3. 輸出透明通道高清 WebP -> source/public/opening/hearthfire-logo.webp
4. 輸出對照檢查圖 -> _previews/hearthfire-logo-clean-check.png 供目視確認
"""

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

SRC = Path(r"C:\Users\ASUS\.dsh\agy-link\media\session-9bceef99-6a22-495c-b4a3-5af58ca250ee-sha256_708495d683ba9a307b390ed979f660c0d-gv41ah.png")
SOURCE_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = SOURCE_DIR.parent
OUT_WEBP = SOURCE_DIR / "public" / "opening" / "hearthfire-logo.webp"
CHECK_PNG = ROOT_DIR / "_previews" / "hearthfire-logo-clean-check.png"


def inspect_arrows(arr: np.ndarray):
    """列印左右亮白箭頭像素座標，確認精確位置"""
    h, w, _ = arr.shape
    lum = arr.mean(axis=2)
    # 左箭頭在 x < 160, y 在中間區間
    left_mask = (lum[int(h*0.42):int(h*0.66), :160] > 160)
    ly, lx = np.where(left_mask)
    if len(lx):
        print(f"Left arrow bright px: x=[{lx.min()}..{lx.max()}], y=[{ly.min()+int(h*0.42)}..{ly.max()+int(h*0.42)}]")
    right_mask = (lum[int(h*0.42):int(h*0.66), w-160:] > 160)
    ry, rx = np.where(right_mask)
    if len(rx):
        print(f"Right arrow bright px: x=[{rx.min()+w-160}..{rx.max()+w-160}], y=[{ry.min()+int(h*0.42)}..{ry.max()+int(h*0.42)}]")


def remove_arrow_buttons(rgb: np.ndarray) -> np.ndarray:
    """
    左右翻頁圓鈕位在木牌兩側深色金屬窄條（含鳶尾花暗紋）正中央。
    用上下垂直鄰域的乾淨原紋理對稱柔和克隆修補圓鈕區域，並保留暗框邊界與光影。
    """
    out = rgb.copy().astype(np.float32)
    h, w, _ = out.shape
    lum = out.mean(axis=2)

    def patch_button(cx: int, cy: int, rad: int):
        # 製作平滑圓形遮罩
        yy, xx = np.ogrid[:h, :w]
        dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
        mask = np.clip((rad + 4 - dist) / 8.0, 0.0, 1.0)
        ys, xs = np.where(mask > 0)
        # 逐像素從圓鈕上方或下方（避開箭頭圓鈕，沿同 x 縱向取金屬框＋背景原紋理）混合填補
        for y, x in zip(ys, xs):
            m = mask[y, x]
            # 計算對稱上下安全取樣點（在圓鈕上下外圍）
            y_up = max(0, cy - rad - 10 + int((y - cy) * 0.35))
            y_dn = min(h - 1, cy + rad + 10 + int((y - cy) * 0.35))
            # 依 y 相對圓心位置平滑內插上方與下方紋理
            t = np.clip((y - (cy - rad)) / (2.0 * rad), 0.0, 1.0)
            sample = out[y_up, x] * (1.0 - t) + out[y_dn, x] * t
            # 特別注意如果該像素在半透明灰黑圓鈕外圈內，用 sample 替換
            out[y, x] = out[y, x] * (1.0 - m) + sample * m

    # 偵測左箭頭中心
    ly, lx = np.where(lum[int(h*0.42):int(h*0.66), :160] > 165)
    if len(lx):
        lcx = int(np.median(lx))
        lcy = int(np.median(ly)) + int(h*0.42)
        print(f"Patching left arrow at ({lcx}, {lcy})")
        patch_button(lcx, lcy, 38)

    # 偵測右箭頭中心
    ry, rx = np.where(lum[int(h*0.42):int(h*0.66), w-160:] > 165)
    if len(rx):
        rcx = int(np.median(rx)) + (w - 160)
        rcy = int(np.median(ry)) + int(h*0.42)
        print(f"Patching right arrow at ({rcx}, {rcy})")
        patch_button(rcx, rcy, 38)

    return np.clip(out, 0, 255).astype(np.uint8)


def extract_transparent_logo(rgb: np.ndarray) -> Image.Image:
    """
    從四邊進行連通域背景偵測，將招牌外的深暗褐背景轉為透明通道，
    招牌內部暗紋與邊框 100% 保留，並做 1.5px 柔和羽化讓招牌自然融入壁爐暖光。
    """
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    # 從四個角落估算背景色
    pad = 24
    corners = np.concatenate([
        f[:pad, :pad].reshape(-1, 3),
        f[:pad, -pad:].reshape(-1, 3),
        f[-pad:, :pad].reshape(-1, 3),
        f[-pad:, -pad:].reshape(-1, 3),
    ], axis=0)
    bg = np.median(corners, axis=0)
    print(f"Estimated exterior bg RGB: {bg}")

    dist = np.linalg.norm(f - bg, axis=2)
    # 邊界 BFS 連通域：只有從畫布四邊連通且與背景色差 < 24 的像素才算外部背景
    candidate = dist < 24.0
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if candidate[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if candidate[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and candidate[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(visited, 0, 255).astype(np.uint8)
    alpha_img = Image.fromarray(alpha, mode="L")
    # 輕微羽化抗鋸齒
    alpha_img = alpha_img.filter(ImageFilter.GaussianBlur(radius=1.2))
    # 保持主體內部實心不透明
    a_arr = np.asarray(alpha_img, dtype=np.float32)
    a_arr = np.clip((a_arr - 28.0) / (235.0 - 28.0) * 255.0, 0, 255).astype(np.uint8)

    rgba = np.dstack([rgb, a_arr])
    im = Image.fromarray(rgba, mode="RGBA")
    # 緊貼前景邊界裁切（留 10px 餘邊）
    bbox = im.getbbox()
    if bbox:
        x0 = max(0, bbox[0] - 10)
        y0 = max(0, bbox[1] - 10)
        x1 = min(w, bbox[2] + 10)
        y1 = min(h, bbox[3] + 10)
        im = im.crop((x0, y0, x1, y1))
    return im


def main():
    img = Image.open(SRC).convert("RGB")
    rgb = np.asarray(img)
    inspect_arrows(rgb)
    cleaned = remove_arrow_buttons(rgb)
    logo = extract_transparent_logo(cleaned)

    OUT_WEBP.parent.mkdir(parents=True, exist_ok=True)
    logo.save(OUT_WEBP, "WEBP", quality=92, method=6)
    print(f"Saved transparent logo: {OUT_WEBP} ({logo.width}x{logo.height}, {OUT_WEBP.stat().st_size//1024}KB)")

    # 輸出在暖橘壁爐暗底上的檢查預覽圖，方便確認去箭頭與去底邊緣是否乾淨
    bg_check = Image.new("RGBA", (logo.width + 80, logo.height + 80), (26, 15, 9, 255))
    bg_check.alpha_composite(logo, (40, 40))
    CHECK_PNG.parent.mkdir(parents=True, exist_ok=True)
    bg_check.convert("RGB").save(CHECK_PNG)
    print(f"Saved check preview: {CHECK_PNG}")


if __name__ == "__main__":
    main()
