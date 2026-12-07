"""Clean chroma-key red/yellow fringe from Leia's 6 full-body sprites,
crop & eye-align them to crisp Galgame half-body transparent WebPs
in public/portraits/leia/{neutral,smile,angry,surprised,shy,combat}.webp,
save the bound dungeon CG to public/cg/leia_captive.webp,
and render a dark-background 3x2 QA preview sheet to scripts/_preview/leia_galgame_qa.png.
"""
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

MEDIA_DIR = Path(r'C:\Users\ASUS\.dsh\agy-link\media')
OUT_PORTRAITS = Path(r'C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\portraits\leia')
OUT_CG = Path(r'C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\cg')
PREVIEW_DIR = Path(r'C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\scripts\_preview')

OUT_PORTRAITS.mkdir(parents=True, exist_ok=True)
OUT_CG.mkdir(parents=True, exist_ok=True)
PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

SPRITES = {
    'smile': MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_2aee46296c48f670149feef3610ad9e89-12h68qk.webp',
    'angry': MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_ba67b7e24d38ccab5899c4779ceda4032-aefypo.webp',
    'surprised': MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_774f4e89223fddf26498cbbd4deaa536b-c67lzl.webp',
    'shy': MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_3d24f8c4dc91deaf56b1953867583d3a7-1ybb2ik.webp',
    'combat': MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_d792a874d56aa5049e2fbd99a96c48730-3ytywx.webp',
    'neutral': MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_8471071bd81b80e8ba82127cb8fc39f53-1tbby1j.png',
}
CG_SRC = MEDIA_DIR / 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_7b434aaa0b7001c0579143047730bb2df-u1ms77.png'


def dilate_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    im = Image.fromarray((mask.astype(np.uint8)) * 255, mode='L')
    for _ in range(radius):
        im = im.filter(ImageFilter.MaxFilter(3))
    return np.asarray(im) > 127


def flood_fill_white_bg(rgba: np.ndarray) -> np.ndarray:
    """Remove exterior pure/near-white background on neutral.png via border flood fill."""
    h, w, _ = rgba.shape
    r, g, b, a = rgba[:, :, 0].astype(int), rgba[:, :, 1].astype(int), rgba[:, :, 2].astype(int), rgba[:, :, 3]
    # Candidate background: bright and neutral/low saturation
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    is_white = (mn >= 232) & ((mx - mn) <= 22)
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_white[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if is_white[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_white[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if is_white[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))
    while q:
        cy, cx = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_white[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))
    out = rgba.copy()
    out[visited, 3] = 0
    # Soften 1-2px bright white halo right next to removed background
    ring = dilate_mask(visited, 2) & (~visited)
    halo = ring & (mn >= 215) & ((mx - mn) <= 30)
    out[halo, 3] = np.clip((255 - mn[halo]) * 4, 0, 255).astype(np.uint8)
    return out


def clean_red_yellow_fringe(rgba: np.ndarray) -> np.ndarray:
    """Clean bright neon red / neon yellow chroma-key halo left around the outer silhouette."""
    out = rgba.copy()
    h, w, _ = out.shape
    alpha = out[:, :, 3]

    # Treat near-black outer border pixels as transparent too if RGB without alpha
    if alpha.min() >= 250:
        r0, g0, b0 = out[:, :, 0].astype(int), out[:, :, 1].astype(int), out[:, :, 2].astype(int)
        is_dark = (r0 < 12) & (g0 < 12) & (b0 < 12)
        visited = np.zeros((h, w), dtype=bool)
        q = deque()
        for x in range(w):
            for y in (0, h - 1):
                if is_dark[y, x] and not visited[y, x]:
                    visited[y, x] = True
                    q.append((y, x))
        for y in range(h):
            for x in (0, w - 1):
                if is_dark[y, x] and not visited[y, x]:
                    visited[y, x] = True
                    q.append((y, x))
        while q:
            cy, cx = q.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_dark[ny, nx]:
                    visited[ny, nx] = True
                    q.append((ny, nx))
        out[visited, 3] = 0

    # Iteratively eat away neon-red / neon-yellow chroma fringe pixels touching transparency
    # Leia's real cape is deep wine-crimson (R~110-165, G~35-65, B~45-70) and hair is warm champagne blonde (R~210-250, G~175-225, B~135-190).
    # Chroma artifacts are ultra-saturated pure red (R>180, B<35, G<70) or neon yellow (R>200, G>170, B<55) or orange (R>200, G<170, B<40).
    for _ in range(12):
        bg = out[:, :, 3] < 40
        ring = dilate_mask(bg, 2) & (~bg)
        r = out[:, :, 0].astype(int)
        g = out[:, :, 1].astype(int)
        b = out[:, :, 2].astype(int)
        # Neon chroma-key fringe detector (only in exterior ring!)
        neon_red = (r >= 150) & (b <= 38) & (g <= 75) & ((r - b) >= 120)
        neon_yellow = (r >= 190) & (g >= 155) & (b <= 68) & ((r - b) >= 135) & ((g - b) >= 100)
        neon_orange = (r >= 185) & (g >= 65) & (g <= 175) & (b <= 50) & ((r - b) >= 145)
        # Also remove dark-red isolated speckles right on outer edge
        dark_neon_red = (r >= 95) & (g <= 25) & (b <= 25) & ((r - g) >= 75)
        fringe = ring & (neon_red | neon_yellow | neon_orange | dark_neon_red)
        if not fringe.any():
            break
        out[fringe, 3] = 0

    # Final 1-pass despill on the immediate 2px edge: neutralize any remaining subtle red/yellow tint
    bg = out[:, :, 3] < 20
    edge = dilate_mask(bg, 2) & (~bg)
    r = out[:, :, 0].astype(int)
    g = out[:, :, 1].astype(int)
    b = out[:, :, 2].astype(int)
    mild_spill = edge & (b <= 75) & ((r - b) >= 115) & ((r >= 165) | (g >= 145))
    # Soften alpha and pull toward warm natural hair/cape tone
    out[mild_spill, 3] = (out[mild_spill, 3].astype(float) * 0.35).astype(np.uint8)

    # Remove tiny disconnected floating islands (< 40 pixels) left behind after fringe cleanup
    opaque = out[:, :, 3] > 25
    visited = np.zeros((h, w), dtype=bool)
    for y in range(h):
        for x in range(w):
            if opaque[y, x] and not visited[y, x]:
                comp = []
                q = deque([(y, x)])
                visited[y, x] = True
                while q:
                    cy, cx = q.popleft()
                    comp.append((cy, cx))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and opaque[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            q.append((ny, nx))
                if len(comp) < 45:
                    for cy, cx in comp:
                        out[cy, cx, 3] = 0

    return out


def crop_galgame_halfbody(rgba: np.ndarray, key: str) -> Image.Image:
    """Crop full-body (1086x1448) to crisp Galgame upper-body portrait (~top 60%, waist/sword-hilt up)."""
    im = Image.fromarray(rgba, mode='RGBA')
    w, h = im.size  # 1086 x 1448
    # Find topmost opaque pixel so all 6 expressions align at the exact same head top margin!
    alpha = rgba[:, :, 3]
    ys = np.where(alpha.max(axis=1) > 40)[0]
    top_y = int(ys[0]) if len(ys) else 0

    # Keep from top_y up to top_y + ~840px (captures full hair ribbon, face, shoulders, chest armor, arms, cape, waist & sword hilt — classic VN half-body!)
    crop_h = min(h - top_y, 845)
    # Keep full horizontal width (especially needed for `angry` pointing arm!) with generous uniform canvas
    # Target final canvas: 920 x 760 (clean Galgame half-body aspect ratio, crisp retina resolution)
    sub = im.crop((0, top_y, w, top_y + crop_h))

    # Resize proportionally to fit height = 748 with 12px top breathing room
    scale = 748.0 / sub.height
    nw = round(sub.width * scale)
    nh = 748
    resized = sub.resize((nw, nh), Image.Resampling.LANCZOS)

    # Center horizontally on a uniform 960 x 760 transparent canvas, anchored flush to bottom (y=760)
    canvas = Image.new('RGBA', (960, 760), (0, 0, 0, 0))
    # For `angry` (arm points right, shifting visual bbox right), keep center aligned with her head/torso!
    # All 6 originals share the same 1086px width with her head centered around x=520..560,
    # so centering the resized full-width strip preserves exact head alignment across ALL 6 expressions!
    ox = (960 - nw) // 2
    oy = 760 - nh
    canvas.alpha_composite(resized, (ox, oy))
    return canvas


def main():
    rendered = {}
    for key, path in SPRITES.items():
        im = Image.open(path).convert('RGBA')
        arr = np.asarray(im)
        if key == 'neutral':
            cleaned = flood_fill_white_bg(arr)
        else:
            cleaned = clean_red_yellow_fringe(arr)
        half = crop_galgame_halfbody(cleaned, key)
        out_path = OUT_PORTRAITS / f'{key}.webp'
        half.save(out_path, format='WEBP', quality=92, method=5)
        rendered[key] = half
        print(f'Saved portrait: {out_path} ({half.size})')

    # Save bound dungeon CG
    cg_im = Image.open(CG_SRC).convert('RGB')
    cg_out = OUT_CG / 'leia_captive.webp'
    cg_im.save(cg_out, format='WEBP', quality=92, method=5)
    print(f'Saved CG: {cg_out} ({cg_im.size})')

    # Build 3x2 dark-background QA sheet to verify zero fringe & consistent head alignment
    order = ['neutral', 'smile', 'angry', 'surprised', 'shy', 'combat']
    tw, th = 480, 380
    sheet = Image.new('RGB', (tw * 3, th * 2 + 60), (18, 20, 26))
    draw = ImageDraw.Draw(sheet)
    for idx, k in enumerate(order):
        r, c = divmod(idx, 3)
        x0, y0 = c * tw, r * (th + 30)
        # Subtle dungeon dark gradient box
        draw.rectangle([x0 + 4, y0 + 4, x0 + tw - 4, y0 + th - 4], fill=(28, 26, 32), outline=(85, 72, 54))
        thumb = rendered[k].resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x0, y0), thumb)
        draw.text((x0 + 16, y0 + th + 6), f'{k} (half-body)', fill=(240, 224, 188))
    qa_path = PREVIEW_DIR / 'leia_galgame_qa.png'
    sheet.save(qa_path)
    print(f'Saved QA sheet: {qa_path}')


if __name__ == '__main__':
    main()
