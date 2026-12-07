"""
切图并入库 4 座新增特殊地标像素建筑：
1. landmark_idol_stage      -> 河谷镇・星屑三重奏的河岸舞台与后台 (rivervale/buildings/bldg_idol_stage.webp)
2. landmark_healers_academy -> 晨光城・治愈者学院 (dawnlight_mod/buildings/bldg_healers_academy.webp)
3. landmark_maid_cafe       -> 晨光城・会员制女仆咖啡厅 (dawnlight_mod/buildings/bldg_maid_cafe.webp)
4. landmark_odd_tower       -> 晨光城・怪人之塔 (dawnlight_mod/buildings/bldg_odd_tower.webp)

全部同步归档至 public/sprites/modular/medieval/reference_buildings/ 与 manifest.json，
采用严格 tol=16 防穿洞外部 BFS 去背，并输出亮灰白棋盘格底高清审图 scripts/_preview/special_landmarks_cutout_audit.png。
"""
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
SHEET = Path(
    r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d\dawn_city_landmark_buildings_2x2_front_1796440003278.jpg"
)
MED_REF = ROOT / "public" / "sprites" / "modular" / "medieval" / "reference_buildings"
MANIFEST = ROOT / "public" / "sprites" / "modular" / "manifest.json"
RV_BLDG = ROOT / "public" / "sprites" / "rivervale" / "buildings"
RV_ANCHORS = ROOT / "public" / "sprites" / "rivervale" / "anchors.json"
DL_BLDG = ROOT / "public" / "sprites" / "dawnlight_mod" / "buildings"
PREVIEW = ROOT / "scripts" / "_preview"


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def extract_navy_bg_piece(im: Image.Image, tol: float = 16.0) -> Image.Image:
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

    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    soft = (dist <= tol + 8.0) & ((arr[:, :, 2] - arr[:, :, 0]) >= 12) & (lum >= 24) & (~vis)
    pad = np.pad(vis, 1, mode="constant", constant_values=True)
    adj = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    out[soft & adj, 3] = 0
    return trim_alpha(Image.fromarray(out.astype(np.uint8), "RGBA"), pad=2)


def draw_checker(target: Image.Image, x0: int, y0: int, w: int, h: int, sq: int = 14):
    d = ImageDraw.Draw(target)
    for cy in range(y0, y0 + h, sq):
        for cx in range(x0, x0 + w, sq):
            col = (212, 218, 226, 255) if ((cx // sq + cy // sq) % 2 == 0) else (184, 192, 202, 255)
            d.rectangle([cx, cy, min(x0 + w, cx + sq), min(y0 + h, cy + sq)], fill=col)


def main():
    sheet = Image.open(SHEET).convert("RGBA")
    W, H = sheet.size

    specs = [
        # (mod_name, city_dest, box, target_w, door_x_ratio, door_y_ratio)
        ("landmark_idol_stage", RV_BLDG / "bldg_idol_stage.webp", (0, 0, W // 2, H // 2), 400, 0.48, 0.93),
        ("landmark_healers_academy", DL_BLDG / "bldg_healers_academy.webp", (W // 2, 0, W, H // 2), 400, 0.50, 0.935),
        ("landmark_maid_cafe", DL_BLDG / "bldg_maid_cafe.webp", (0, H // 2, W // 2, H), 340, 0.35, 0.945),
        ("landmark_odd_tower", DL_BLDG / "bldg_odd_tower.webp", (W // 2, H // 2, W, H), 270, 0.44, 0.945),
    ]

    MED_REF.mkdir(parents=True, exist_ok=True)
    RV_BLDG.mkdir(parents=True, exist_ok=True)
    DL_BLDG.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)

    mf = json.loads(MANIFEST.read_text(encoding="utf-8"))
    existing = {(it["style"], it["category"], it["name"]) for it in mf["items"]}

    rv_anchors = json.loads(RV_ANCHORS.read_text(encoding="utf-8")) if RV_ANCHORS.exists() else {}

    extracted = []
    for mod_name, dest, box, target_w, dx, dy in specs:
        piece = extract_navy_bg_piece(sheet.crop(box))
        if piece.width > target_w:
            nh = int(round(piece.height * target_w / piece.width))
            piece = piece.resize((target_w, nh), Image.Resampling.LANCZOS)

        # Save to modular archive + city folder
        piece.save(MED_REF / f"{mod_name}.webp", "WEBP", quality=92)
        piece.save(dest, "WEBP", quality=92)

        if ("medieval", "reference_buildings", mod_name) not in existing:
            mf["items"].append({
                "style": "medieval",
                "category": "reference_buildings",
                "name": mod_name,
                "path": f"sprites/modular/medieval/reference_buildings/{mod_name}.webp",
                "width": piece.width,
                "height": piece.height,
            })
            existing.add(("medieval", "reference_buildings", mod_name))

        if dest.parent == RV_BLDG:
            rv_anchors[dest.stem] = {"x": dx, "y": dy, "w": piece.width, "h": piece.height}

        extracted.append((mod_name, piece, dx, dy))
        print(f"Saved {mod_name} -> {dest.relative_to(ROOT)} ({piece.width}x{piece.height}) anchor=({dx},{dy})")

    mf["total"] = len(mf["items"])
    MANIFEST.write_text(json.dumps(mf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    RV_ANCHORS.write_text(json.dumps(rv_anchors, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Render light checkerboard cutout audit
    cw, ch = 360, 360
    canvas = Image.new("RGBA", (4 * cw + 20, ch + 44), (32, 36, 44, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((14, 12), "Special Landmarks Cutout Audit (Idol Stage, Healers Academy, Maid Cafe, Odd Tower)", fill=(242, 210, 118, 255))
    for i, (name, im, dx, dy) in enumerate(extracted):
        x0, y0 = 10 + i * cw, 40
        draw_checker(canvas, x0 + 4, y0 + 4, cw - 8, ch - 34, 14)
        scale = min((cw - 20) / max(1, im.width), (ch - 48) / max(1, im.height), 1.0)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        thumb = im.resize((nw, nh), Image.Resampling.LANCZOS)
        ox = x0 + (cw - nw) // 2
        oy = y0 + 10 + (ch - 44 - nh) // 2
        canvas.alpha_composite(thumb, (ox, oy))
        # Draw tiny red dot at door anchor to verify alignment!
        ax, ay = int(ox + dx * nw), int(oy + dy * nh)
        draw.ellipse([ax - 4, ay - 4, ax + 4, ay + 4], fill=(235, 50, 50, 255), outline=(255, 255, 255, 255))
        draw.text((x0 + 8, y0 + ch - 24), f"{name} ({im.width}x{im.height})", fill=(235, 240, 248, 255))
    canvas.save(PREVIEW / "special_landmarks_cutout_audit.png", "PNG")
    print("DONE special_landmarks_cutout_audit.png")


if __name__ == "__main__":
    main()
