import os
from collections import deque
import numpy as np
from PIL import Image

MEDIA_DIR = r"C:\Users\ASUS\.dsh\agy-link\media"
OUT_DIR = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\sprites\galgame\npc_anastasia"

SOURCES = {
    "angry": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_30712308f1ad91521f05d3af69c15d358-13tlmj0.jpg",
    "tease": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_1cbc2e6f9b4ca890e3901a250154979cb-bpi8tn.png",
    "blush": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_6410f4d776212427c5626221547bad8d9-19s5i4m.jpg",
    "happy": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_b491ad9049b6fb188bc7b4b5253549106-44iexw.jpg",
    "surprised": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_f7cd1aa55cfe7cfaaa9bf5fd51e47f34b-1ydaff9.jpg",
    "sad": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_65e837a1997885079d27e0a8e6bef6085-sh00sp.jpg",
    "default": "session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_922d03a04e324edb315d2fc3c089a53f3-9il19w.jpg",
}


def matte_white_bg(img: Image.Image) -> Image.Image:
    rgb = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape

    # Sample background color from the four corners
    corners = np.concatenate([
        rgb[:16, :16].reshape(-1, 3),
        rgb[:16, -16:].reshape(-1, 3),
        rgb[-16:, :16].reshape(-1, 3),
        rgb[-16:, -16:].reshape(-1, 3),
    ], axis=0)
    bg = np.median(corners, axis=0)

    diff = np.linalg.norm(rgb - bg, axis=2)
    sat = np.max(rgb, axis=2) - np.min(rgb, axis=2)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    # Candidate background pixels:
    # 1) Normal region: near-white / very low saturation close to bg
    is_bg_cand = (diff <= 26.0) & (sat <= 20.0) & (lum >= 225.0)
    # 2) Floor shadow zone at very bottom (y >= 0.925*h): remove soft grey floor cast shadow
    floor_mask = np.zeros((h, w), dtype=bool)
    floor_mask[int(h * 0.925):, :] = True
    is_floor_shadow = floor_mask & (sat <= 18.0) & (lum >= 165.0) & (diff <= 85.0)
    passable = is_bg_cand | is_floor_shadow

    # Flood-fill from all 4 image borders
    bg_mask = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if passable[0, x]:
            bg_mask[0, x] = True
            q.append((0, x))
        if passable[h - 1, x]:
            bg_mask[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(1, h - 1):
        if passable[y, 0]:
            bg_mask[y, 0] = True
            q.append((y, 0))
        if passable[y, w - 1]:
            bg_mask[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and passable[ny, nx]:
                bg_mask[ny, nx] = True
                q.append((ny, nx))

    # Also remove enclosed pure-white gaps inside hair curls & between legs/boots
    # Exclude torso/blouse/skirt interior (where warm cream fabric lives)
    pure_white = (diff <= 14.0) & (sat <= 10.0) & (lum >= 242.0) & (~bg_mask)
    ys, xs = np.mgrid[0:h, 0:w]
    in_hair_outer = (xs < int(w * 0.34)) | (xs > int(w * 0.66)) | (ys < int(h * 0.16))
    in_between_legs = (ys >= int(h * 0.52)) & (ys <= int(h * 0.94)) & (xs >= int(w * 0.44)) & (xs <= int(w * 0.56))
    enclosed_seed = pure_white & (in_hair_outer | in_between_legs)
    if np.any(enclosed_seed):
        # Grow slightly into adjacent very-white pixels (strict threshold so cream sleeves stay 100% opaque)
        strict_white = (diff <= 20.0) & (sat <= 14.0) & (lum >= 235.0)
        sy, sx = np.where(enclosed_seed)
        q2 = deque()
        for y, x in zip(sy.tolist(), sx.tolist()):
            if not bg_mask[y, x]:
                bg_mask[y, x] = True
                q2.append((y, x))
        while q2:
            cy, cx = q2.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and strict_white[ny, nx]:
                    # Don't leak into torso cream shirt
                    if int(h * 0.18) <= ny <= int(h * 0.52) and int(w * 0.35) <= nx <= int(w * 0.65):
                        continue
                    bg_mask[ny, nx] = True
                    q2.append((ny, nx))

    # Build soft alpha & defringe 2-pixel border against bg
    alpha = np.where(bg_mask, 0.0, 1.0).astype(np.float32)

    # Dilate bg_mask by 1 and 2 pixels to find anti-aliased edge pixels
    def dilate1(m: np.ndarray) -> np.ndarray:
        out = m.copy()
        out[1:, :] |= m[:-1, :]
        out[:-1, :] |= m[1:, :]
        out[:, 1:] |= m[:, :-1]
        out[:, :-1] |= m[:, 1:]
        return out

    ring1 = dilate1(bg_mask) & (~bg_mask)
    ring2 = dilate1(bg_mask | ring1) & (~bg_mask) & (~ring1)

    # Soft alpha on ring1/ring2 based on color distance from bg
    edge_alpha_1 = np.clip((diff - 10.0) / 58.0, 0.0, 1.0)
    edge_alpha_2 = np.clip((diff - 4.0) / 36.0, 0.0, 1.0)
    alpha = np.where(ring1, np.minimum(alpha, edge_alpha_1), alpha)
    alpha = np.where(ring2, np.minimum(alpha, edge_alpha_2), alpha)

    # Color decontamination (un-blend white halo on semi-transparent border pixels)
    out_rgb = rgb.copy()
    semi = (alpha > 0.02) & (alpha < 0.995)
    if np.any(semi):
        a = alpha[semi, None]
        fg = (rgb[semi] - (1.0 - a) * bg[None, :]) / np.maximum(a, 0.12)
        out_rgb[semi] = np.clip(fg, 0.0, 255.0)
    out_rgb[alpha <= 0.02] = 0.0
    alpha[alpha <= 0.02] = 0.0

    rgba = np.dstack([
        np.round(out_rgb).astype(np.uint8),
        np.round(alpha * 255.0).astype(np.uint8),
    ])
    return Image.fromarray(rgba, mode="RGBA")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    matted = {}
    # Compute shared bounding box across all 7 sprites so transitions have zero jitter
    min_x, min_y, max_x, max_y = 10**9, 10**9, 0, 0
    for key, fname in SOURCES.items():
        path = os.path.join(MEDIA_DIR, fname)
        im = Image.open(path)
        res = matte_white_bg(im)
        matted[key] = res
        bbox = res.getbbox()
        if bbox:
            min_x = min(min_x, bbox[0])
            min_y = min(min_y, bbox[1])
            max_x = max(max_x, bbox[2])
            max_y = max(max_y, bbox[3])
        print(f"matted {key}: size={res.size} bbox={bbox}")

    # Pad slightly while keeping bounds within image
    w0, h0 = next(iter(matted.values())).size
    pad = 12
    crop_box = (
        max(0, min_x - pad),
        max(0, min_y - pad),
        min(w0, max_x + pad),
        min(h0, max_y + pad),
    )
    print(f"shared crop_box={crop_box} -> {crop_box[2]-crop_box[0]}x{crop_box[3]-crop_box[1]}")

    for key, res in matted.items():
        cropped = res.crop(crop_box)
        out_path = os.path.join(OUT_DIR, f"{key}.webp")
        cropped.save(out_path, "WEBP", quality=93, method=6)
        sz = os.path.getsize(out_path)
        print(f"saved {out_path} ({cropped.size[0]}x{cropped.size[1]}, {sz/1024:.1f} KB)")


if __name__ == "__main__":
    main()
