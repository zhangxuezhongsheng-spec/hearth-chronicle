#!/usr/bin/env python3
"""Generate transparent, role-specific Dawnlight building sprites from map footprints.

The generated PNGs are 4x oversampled pixel art (128 px per 32 px map cell). The map
JSON is read-only input: footprints, doors, road cells, and gameplay coordinates are
never changed. This local raster generator is used because the image-model tool only
returns chat attachments here and its local-file output backend is quota-exhausted.
"""
from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
MAP_PATH = ROOT / "data/world/maps.json"
OUT_DIR = ROOT / "src/assets/tiles/dawnlight/buildings"
PAVING = ROOT / "src/assets/tiles/dawnlight/kenney-stone-paving.png"
SUNWHEEL = ROOT / "src/assets/tiles/dawnlight/kenney-stone-paving-sunwheel.png"
SCALE = 4
CELL = 32
UNIT = SCALE * CELL

# roof, shade, highlight, wall, wall shade, accent, secondary accent
PALETTES = {
    "temple":       ("#bd8a2d", "#76521f", "#f3d278", "#eee0bf", "#b9a47e", "#f6d76f", "#fff0ba"),
    "bank":         ("#536b7c", "#344754", "#8fa4ad", "#d8c7a6", "#9d8764", "#d7ad47", "#f4e4b0"),
    "guild":        ("#41678c", "#2a405c", "#7394b1", "#e4d5b5", "#ac9672", "#d7b85f", "#f4e2a0"),
    "tavern":       ("#a74432", "#69291f", "#d06b4d", "#d8bd91", "#977754", "#e1a34f", "#f7dfad"),
    "bakery":       ("#95613a", "#5d3e29", "#d09557", "#ead4aa", "#a78a61", "#d99b46", "#f3d58b"),
    "cobbler":      ("#88603a", "#583c27", "#c29058", "#d9c49e", "#987b55", "#a77244", "#edd6a0"),
    "tailor":       ("#537249", "#33492f", "#86a366", "#ead7b2", "#a28b68", "#a64f68", "#e6bb70"),
    "stable":       ("#775434", "#4a3829", "#ad8051", "#d7c39a", "#8d7759", "#c99b55", "#ead29a"),
    "inn":          ("#3f687b", "#294553", "#7ea7b2", "#e1d1ad", "#9f8963", "#e2b05d", "#f5e2ab"),
    "butcher":      ("#8e3c37", "#5a2929", "#c86253", "#e2cba6", "#a18a68", "#c4483e", "#f0d6ae"),
    "bathhouse":    ("#4e7f87", "#31565e", "#83b7b0", "#e0d4b6", "#9a896a", "#64b8b5", "#e9d898"),
    "tattoo":       ("#544973", "#352f4c", "#8876a2", "#d9c8a9", "#938064", "#cf6f81", "#edc67a"),
    "shop":         ("#a8793e", "#684d2e", "#d2aa62", "#e8d4ad", "#a38a63", "#c65745", "#f0d38a"),
    "smithy":       ("#6c4334", "#422b25", "#a65a3a", "#d5c09c", "#8c7555", "#ee813e", "#ffd16d"),
    "craft":        ("#806044", "#503b2d", "#b38a58", "#dfcba5", "#9e8764", "#c08748", "#edd28f"),
    "apothecary":   ("#496b56", "#30483d", "#80a879", "#dfd0ae", "#998664", "#77a37b", "#dce7ad"),
    "jeweler":      ("#58577f", "#373956", "#9291bb", "#e5d8bd", "#a59370", "#5dc5c5", "#f0d273"),
    "brothel":      ("#79465f", "#4e3047", "#b46b86", "#e5c9aa", "#a08769", "#d66f98", "#f3c46c"),
    "magic":        ("#434970", "#2d3152", "#777eb2", "#d9d1bf", "#93886d", "#a999df", "#f2d16e"),
    "carver":       ("#815b3b", "#513b2a", "#b48250", "#e0caa0", "#9d8460", "#d89c53", "#efd9a0"),
    "study":        ("#486a79", "#2e4552", "#7897a1", "#e3d4b4", "#9d8966", "#d6b05d", "#f2e2b4"),
    "informant":    ("#554d49", "#342f2d", "#887a69", "#cdbb9c", "#897553", "#85959b", "#d6c78f"),
    "home_row":     ("#8d583c", "#5a382a", "#bd8052", "#e3d0ad", "#9e8765", "#b77752", "#e9cf96"),
    "home_nw":      ("#536d73", "#34474d", "#89a0a0", "#e6d7b7", "#a08c6a", "#839c8d", "#ebd59c"),
    "home_ne":      ("#65744c", "#414b36", "#9da66c", "#e9d9b8", "#a18b67", "#b99759", "#f0dca5"),
}

ROLE_BY_ID = {
    "b_temple": "temple", "b_bank": "bank", "b_guild": "guild", "b_tavern": "tavern",
    "b_bakery": "bakery", "b_cobbler": "cobbler", "b_tailor": "tailor", "b_stable_e": "stable",
    "b_inn": "inn", "b_butcher": "butcher", "b_bathhouse": "bathhouse", "b_tattoo": "tattoo",
    "b_shop": "shop", "b_smithy": "smithy", "b_apothecary": "apothecary", "b_jeweler": "jeweler",
    "b_brothel": "brothel", "b_magic": "magic", "b_carver": "carver", "b_west_study": "study",
    "b_informant": "informant", "b_craft_sw1": "craft", "b_craft_sw2": "craft", "b_craft_sw3": "craft",
}


def role_for(building_id: str) -> str:
    if building_id in ROLE_BY_ID:
        return ROLE_BY_ID[building_id]
    if building_id.startswith("b_east_row"):
        return "home_row"
    if building_id.startswith("b_nw_"):
        return "home_nw"
    if building_id.startswith("b_ne_"):
        return "home_ne"
    return "home_row"


def cxy(box: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    return tuple(round(v * SCALE) for v in box)  # type: ignore[return-value]


def draw_sprite(building: dict) -> Image.Image:
    cells = {tuple(map(int, p)) for p in building["cells"]}
    min_x = min(x for x, _ in cells); max_x = max(x for x, _ in cells)
    min_y = min(y for _, y in cells); max_y = max(y for _, y in cells)
    width = max_x - min_x + 1; height = max_y - min_y + 1
    local = {(x - min_x, y - min_y) for x, y in cells}
    door = building.get("door", {})
    door_xy = (int(door.get("x", min_x)) - min_x, int(door.get("y", max_y)) - min_y)
    role = role_for(building["id"])
    roof, roof_dark, roof_hi, wall, wall_dark, accent, accent_hi = PALETTES[role]
    W, H = width * UNIT, height * UNIT
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    mask = Image.new("L", (W, H), 0)
    md = ImageDraw.Draw(mask)
    roof_cells = {(x, y) for x, y in local if y < height - 1}
    wall_cells = {(x, y) for x, y in local if y == height - 1}
    if not roof_cells: roof_cells = set(local) - {door_xy}
    if not wall_cells and door_xy in local: wall_cells = {door_xy}

    def cell_rect(x: int, y: int) -> tuple[int, int, int, int]:
        return (x * UNIT, y * UNIT, (x + 1) * UNIT - 1, (y + 1) * UNIT - 1)

    for x, y in local: md.rectangle(cell_rect(x, y), fill=255)
    # Pixel outline, kept inside the footprint so no cell/road coordinates are obscured.
    erosion = mask.filter(ImageFilter.MinFilter(3))
    edge = Image.eval(Image.blend(mask, erosion, 0.0), lambda v: v)  # independent copy
    edge = Image.frombytes("L", mask.size, bytes(max(0, a - b) for a, b in zip(mask.tobytes(), erosion.tobytes())))
    outline = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    outline.paste((55, 40, 31, 255), (0, 0, W, H), edge)
    img.alpha_composite(outline)

    # Hipped/gabled roof: clipped chamfered silhouette, raised ridge, and staggered shingles.
    roof_support = Image.new("L", (W, H), 0); rs = ImageDraw.Draw(roof_support)
    for x, y in roof_cells: rs.rectangle(cell_rect(x, y), fill=255)
    roof_shape = Image.new("L", (W, H), 0); rsh = ImageDraw.Draw(roof_shape)
    inset = 2 * SCALE
    peak_y = 2 * SCALE
    eave_y = min(H - UNIT + 3 * SCALE, H - 2 * SCALE)
    mid_x = W // 2
    rsh.polygon([(inset, peak_y + 7*SCALE), (mid_x, peak_y), (W-inset, peak_y + 7*SCALE),
                 (W-inset-4*SCALE, eave_y-5*SCALE), (mid_x, eave_y), (inset+4*SCALE, eave_y-5*SCALE)], fill=255)
    roof_mask = ImageChops_multiply(roof_support, roof_shape)
    roof_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    roof_layer.paste((*tuple(bytes.fromhex(roof.lstrip("#"))), 255), (0, 0, W, H), roof_mask)
    rdraw = ImageDraw.Draw(roof_layer)
    # Two sloped planes meet at a raised ridge; the dark plane creates a roof shadow, not a flat tiled slab.
    rdraw.polygon([(mid_x, peak_y), (W-inset, peak_y+7*SCALE), (W-inset-4*SCALE, eave_y-5*SCALE), (mid_x, eave_y)], fill=roof_dark)
    rdraw.polygon([(inset, peak_y+7*SCALE), (mid_x, peak_y), (mid_x, eave_y), (inset+4*SCALE, eave_y-5*SCALE)], fill=roof)
    for yy in range(12 * SCALE, max(13*SCALE, eave_y-3*SCALE), 9 * SCALE):
        rdraw.line((inset+6*SCALE, yy, mid_x-2*SCALE, yy), fill=roof_hi, width=1*SCALE)
        rdraw.line((mid_x+2*SCALE, yy, W-inset-6*SCALE, yy), fill=roof, width=1*SCALE)
        offset = 7*SCALE if (yy // (9*SCALE)) % 2 else 0
        for xx in range(inset+offset, max(inset+1,W-inset), 14*SCALE):
            rdraw.line((xx, yy-3*SCALE, xx, yy+4*SCALE), fill=roof_dark, width=SCALE)
    rdraw.line((mid_x, peak_y, mid_x, eave_y), fill=roof_hi, width=3*SCALE)
    rdraw.line((inset+4*SCALE, eave_y-5*SCALE, W-inset-4*SCALE, eave_y-5*SCALE), fill=accent_hi, width=2*SCALE)
    roof_layer.putalpha(ImageChops_multiply(roof_layer.getchannel("A"), roof_mask))
    img.alpha_composite(roof_layer)

    # Continuous carved-stone façade, with masonry seams instead of a stack of square wall tiles.
    facade = Image.new("RGBA", (W, H), (0, 0, 0, 0)); fd = ImageDraw.Draw(facade)
    for x, y in wall_cells: fd.rectangle(cell_rect(x, y), fill=wall)
    if wall_cells:
        y_base = max(y for _, y in wall_cells) * UNIT
        for seam_y in (y_base + 9*SCALE, y_base + 19*SCALE, y_base + 29*SCALE):
            fd.line((2*SCALE, seam_y, W-3*SCALE, seam_y), fill="#b8a27c", width=SCALE)
        for x, y in wall_cells:
            x0, y0, x1, y1 = cell_rect(x, y)
            seam_x = x0 + (12 if y % 2 else 21) * SCALE
            fd.line((seam_x, y0+2*SCALE, seam_x, y1-2*SCALE), fill="#c1ac86", width=SCALE)
    for x, y in wall_cells:
        x0, y0, x1, y1 = cell_rect(x, y)
        if (x, y) == door_xy:
            dw, dh = 9 * SCALE, 16 * SCALE
            dx = x0 + (UNIT - dw) // 2; dy = y1 - dh - SCALE
            fd.rounded_rectangle((dx - SCALE, dy - SCALE, dx + dw + SCALE, y1 - SCALE), radius=3 * SCALE, fill="#62432d", outline="#392b24", width=SCALE)
            fd.rectangle((dx, dy + 4 * SCALE, dx + dw, y1 - SCALE), fill="#8c5434", outline="#4e3327", width=SCALE)
            fd.line((dx + dw // 2, dy + 5 * SCALE, dx + dw // 2, y1 - 2 * SCALE), fill="#d1a263", width=SCALE)
            fd.rectangle((dx + dw - 2 * SCALE, dy + 10 * SCALE, dx + dw - SCALE, dy + 11 * SCALE), fill="#f1d37a")
            # Two-step stoop points toward the unchanged road-side door.
            fd.rectangle((dx - 2 * SCALE, y1 - SCALE, dx + dw + 2 * SCALE, y1 + 2 * SCALE), fill="#d7c4a0", outline=wall_dark, width=SCALE)
            fd.rectangle((dx - 3 * SCALE, y1 + 2 * SCALE, dx + dw + 3 * SCALE, y1 + 4 * SCALE), fill="#ad9671", outline=wall_dark, width=SCALE)
        else:
            # Deep-set mullioned window with flowerbox, readable at native game zoom.
            ww, wh = 7 * SCALE, 9 * SCALE
            wx = x0 + (UNIT - ww) // 2; wy = y0 + 5 * SCALE
            fd.rectangle((wx - SCALE, wy - SCALE, wx + ww + SCALE, wy + wh + SCALE), fill="#704b32", outline="#48362a", width=SCALE)
            fd.rectangle((wx, wy, wx + ww, wy + wh), fill="#82a6a8", outline="#dfd3ad", width=SCALE)
            fd.line((wx + ww // 2, wy, wx + ww // 2, wy + wh), fill="#e4d2a5", width=SCALE)
            fd.rectangle((wx - SCALE, wy + wh, wx + ww + SCALE, wy + wh + 2 * SCALE), fill=accent)
    img.alpha_composite(facade)

    # Role emblems are drawn directly into roof textures; no generic square signage.
    if roof_cells:
        cx = int((sum(x for x, _ in roof_cells) / len(roof_cells) + 0.5) * UNIT)
        cy = int((sum(y for _, y in roof_cells) / len(roof_cells) + 0.48) * UNIT)
        d = ImageDraw.Draw(img)
        ix, iy = cx, cy
        dark = "#3c3028"
        if role == "temple":
            d.ellipse((ix-8*SCALE,iy-5*SCALE,ix+8*SCALE,iy+7*SCALE), fill=accent, outline=dark, width=SCALE)
            d.ellipse((ix-5*SCALE,iy-9*SCALE,ix+5*SCALE,iy+4*SCALE), fill=accent_hi, outline="#8d692b", width=SCALE)
            d.rectangle((ix-2*SCALE,iy-12*SCALE,ix+2*SCALE,iy-8*SCALE), fill="#fff2c8")
            d.rectangle((ix-8*SCALE,iy+5*SCALE,ix+8*SCALE,iy+8*SCALE), fill="#fff0bd")
        elif role == "bank":
            d.ellipse((ix-8*SCALE,iy-8*SCALE,ix+8*SCALE,iy+8*SCALE), fill=accent, outline="#694c2b", width=2*SCALE)
            d.ellipse((ix-5*SCALE,iy-5*SCALE,ix+5*SCALE,iy+5*SCALE), outline="#f5df9e", width=SCALE)
            d.line((ix,iy-4*SCALE,ix,iy+4*SCALE), fill="#f5df9e", width=2*SCALE)
        elif role == "guild":
            d.polygon([(ix,iy-10*SCALE),(ix+8*SCALE,iy-5*SCALE),(ix+6*SCALE,iy+6*SCALE),(ix,iy+11*SCALE),(ix-6*SCALE,iy+6*SCALE),(ix-8*SCALE,iy-5*SCALE)], fill=accent_hi, outline=dark)
            d.line((ix-5*SCALE,iy+4*SCALE,ix+5*SCALE,iy-5*SCALE), fill="#f8eed1", width=2*SCALE)
            d.line((ix-4*SCALE,iy-4*SCALE,ix+4*SCALE,iy+5*SCALE), fill="#f8eed1", width=SCALE)
        elif role in ("tavern", "inn"):
            d.rectangle((ix-7*SCALE,iy-5*SCALE,ix+5*SCALE,iy+8*SCALE), fill=accent_hi, outline=dark, width=SCALE)
            d.rectangle((ix-8*SCALE,iy-8*SCALE,ix+5*SCALE,iy-5*SCALE), fill="#fff0c9", outline=dark, width=SCALE)
            d.arc((ix+2*SCALE,iy-3*SCALE,ix+10*SCALE,iy+6*SCALE), 270, 90, fill=accent_hi, width=2*SCALE)
        elif role == "bakery":
            d.ellipse((ix-9*SCALE,iy-5*SCALE,ix+9*SCALE,iy+6*SCALE), fill=accent_hi, outline=dark, width=SCALE)
            for k in (-4,0,4): d.line((ix+k*SCALE,iy-2*SCALE,ix+k*SCALE,iy+3*SCALE), fill=accent, width=SCALE)
        elif role == "cobbler":
            d.polygon([(ix-8*SCALE,iy+3*SCALE),(ix-4*SCALE,iy-6*SCALE),(ix+2*SCALE,iy-4*SCALE),(ix+4*SCALE,iy+2*SCALE),(ix+9*SCALE,iy+4*SCALE),(ix+8*SCALE,iy+8*SCALE),(ix-7*SCALE,iy+8*SCALE)], fill=accent_hi, outline=dark)
        elif role == "tailor":
            d.ellipse((ix-6*SCALE,iy-6*SCALE,ix+6*SCALE,iy+6*SCALE), fill=accent_hi, outline=dark, width=SCALE)
            d.ellipse((ix-3*SCALE,iy-3*SCALE,ix+3*SCALE,iy+3*SCALE), fill=roof)
            d.line((ix+5*SCALE,iy-5*SCALE,ix+12*SCALE,iy-11*SCALE), fill="#e7d9c0", width=SCALE)
        elif role == "stable":
            d.polygon([(ix-8*SCALE,iy+6*SCALE),(ix-6*SCALE,iy-4*SCALE),(ix-2*SCALE,iy-8*SCALE),(ix+5*SCALE,iy-6*SCALE),(ix+8*SCALE,iy),(ix+5*SCALE,iy+6*SCALE)], fill=accent_hi, outline=dark)
            d.ellipse((ix-3*SCALE,iy-3*SCALE,ix-SCALE,iy-SCALE), fill=dark)
        elif role == "butcher":
            d.polygon([(ix,iy-9*SCALE),(ix+8*SCALE,iy-3*SCALE),(ix+5*SCALE,iy+7*SCALE),(ix,iy+9*SCALE),(ix-5*SCALE,iy+7*SCALE),(ix-8*SCALE,iy-3*SCALE)], fill=accent_hi, outline=dark)
            d.line((ix,iy-5*SCALE,ix,iy+6*SCALE), fill="#f4d6b3", width=SCALE)
        elif role == "bathhouse":
            for k in (-6,0,6): d.line((ix+k*SCALE,iy+8*SCALE,ix+(k-3)*SCALE,iy+3*SCALE,ix+(k+2)*SCALE,iy-2*SCALE,ix+k*SCALE,iy-8*SCALE), fill=accent_hi, width=2*SCALE)
        elif role == "tattoo":
            d.ellipse((ix-7*SCALE,iy-7*SCALE,ix+7*SCALE,iy+7*SCALE), outline=accent_hi, width=2*SCALE)
            d.polygon([(ix,iy-5*SCALE),(ix+4*SCALE,iy+4*SCALE),(ix,iy+2*SCALE),(ix-4*SCALE,iy+4*SCALE)], fill=accent)
        elif role == "shop":
            d.rectangle((ix-9*SCALE,iy-5*SCALE,ix+9*SCALE,iy+6*SCALE), fill="#f3e3c4", outline=dark, width=SCALE)
            for k in range(-8,9,4): d.rectangle((ix+k*SCALE,iy-5*SCALE,ix+(k+2)*SCALE,iy+6*SCALE), fill=accent)
        elif role == "smithy":
            d.polygon([(ix-10*SCALE,iy+5*SCALE),(ix-4*SCALE,iy-3*SCALE),(ix+5*SCALE,iy-3*SCALE),(ix+10*SCALE,iy+5*SCALE),(ix+6*SCALE,iy+8*SCALE),(ix-7*SCALE,iy+8*SCALE)], fill="#45403a", outline=dark)
            d.ellipse((ix-3*SCALE,iy-8*SCALE,ix+3*SCALE,iy-2*SCALE), fill="#ffcb59")
        elif role == "apothecary":
            for ox, col in ((-6,accent_hi),(2,accent)):
                d.rectangle((ix+(ox-3)*SCALE,iy-2*SCALE,ix+(ox+3)*SCALE,iy+8*SCALE), fill=col, outline=dark, width=SCALE)
                d.rectangle((ix+(ox-2)*SCALE,iy-6*SCALE,ix+(ox+2)*SCALE,iy-2*SCALE), fill="#e9d6ac", outline=dark, width=SCALE)
        elif role == "jeweler":
            d.polygon([(ix,iy-10*SCALE),(ix+8*SCALE,iy-3*SCALE),(ix+5*SCALE,iy+8*SCALE),(ix-5*SCALE,iy+8*SCALE),(ix-8*SCALE,iy-3*SCALE)], fill=accent_hi, outline="#f5e7c2")
            d.line((ix-8*SCALE,iy-3*SCALE,ix+8*SCALE,iy-3*SCALE), fill="#eafff4", width=SCALE)
        elif role == "brothel":
            d.ellipse((ix-8*SCALE,iy-8*SCALE,ix+8*SCALE,iy+8*SCALE), fill=accent, outline=dark, width=SCALE)
            d.polygon([(ix,iy+7*SCALE),(ix-6*SCALE,iy),(ix-5*SCALE,iy-5*SCALE),(ix,iy-2*SCALE),(ix+5*SCALE,iy-5*SCALE),(ix+6*SCALE,iy)], fill=accent_hi)
        elif role == "magic":
            d.polygon([(ix,iy-12*SCALE),(ix+3*SCALE,iy-3*SCALE),(ix+11*SCALE,iy),(ix+3*SCALE,iy+3*SCALE),(ix,iy+12*SCALE),(ix-3*SCALE,iy+3*SCALE),(ix-11*SCALE,iy),(ix-3*SCALE,iy-3*SCALE)], fill=accent_hi, outline="#f7e8b8")
            d.ellipse((ix-3*SCALE,iy-3*SCALE,ix+3*SCALE,iy+3*SCALE), fill="#fff8cf")
        elif role in ("craft", "carver"):
            d.line((ix-9*SCALE,iy+8*SCALE,ix+5*SCALE,iy-7*SCALE), fill=accent_hi, width=4*SCALE)
            d.polygon([(ix+2*SCALE,iy-9*SCALE),(ix+11*SCALE,iy-6*SCALE),(ix+7*SCALE,iy+SCALE),(ix+2*SCALE,iy-2*SCALE)], fill="#e6d1a5", outline=dark)
        elif role == "study":
            d.polygon([(ix-9*SCALE,iy-6*SCALE),(ix,iy-4*SCALE),(ix+9*SCALE,iy-6*SCALE),(ix+8*SCALE,iy+8*SCALE),(ix,iy+5*SCALE),(ix-8*SCALE,iy+8*SCALE)], fill=accent_hi, outline=dark)
            d.line((ix,iy-4*SCALE,ix,iy+5*SCALE), fill=dark, width=SCALE)
        elif role == "informant":
            d.ellipse((ix-11*SCALE,iy-7*SCALE,ix+11*SCALE,iy+7*SCALE), outline=accent_hi, width=2*SCALE)
            d.ellipse((ix-4*SCALE,iy-4*SCALE,ix+4*SCALE,iy+4*SCALE), fill=accent_hi, outline=dark, width=SCALE)
        else:
            d.ellipse((ix-5*SCALE,iy-5*SCALE,ix+5*SCALE,iy+5*SCALE), fill=accent_hi, outline=dark, width=SCALE)

    # Role-specific fixtures on the roof edge add differentiated silhouettes.
    d = ImageDraw.Draw(img)
    if role in ("bakery", "smithy") and width >= 2:
        cx = min(W - 8*SCALE, 4*SCALE)
        d.rectangle((cx, 2*SCALE, cx + 5*SCALE, 16*SCALE), fill="#5a4638", outline="#382d27", width=SCALE)
        d.rectangle((cx + SCALE, 6*SCALE, cx + 4*SCALE, 13*SCALE), fill=accent_hi)
        d.rectangle((cx - SCALE, SCALE, cx + 6*SCALE, 3*SCALE), fill="#c7b28e")
    if role == "magic" and height >= 3:
        cx = W - 9*SCALE
        d.polygon([(cx, 2*SCALE),(cx+5*SCALE, 8*SCALE),(cx+4*SCALE,16*SCALE),(cx-4*SCALE,16*SCALE),(cx-5*SCALE,8*SCALE)], fill="#49445e", outline="#2f2c42")
        d.ellipse((cx-2*SCALE, 7*SCALE, cx+2*SCALE, 11*SCALE), fill=accent_hi)
    if role in ("tailor", "shop", "brothel") and height >= 2:
        # Striped shop awning anchored above the entrance, the tiled sprite still crops by cell.
        x = min(W - 22*SCALE, max(2*SCALE, door_xy[0]*UNIT + UNIT//2 - 9*SCALE))
        y = max(0, (height-1)*UNIT - 8*SCALE)
        d.rectangle((x, y, x+18*SCALE, y+5*SCALE), fill="#f3e3c4", outline="#4a392b", width=SCALE)
        for k in range(0,18,4): d.rectangle((x+k*SCALE,y+SCALE,x+(k+2)*SCALE,y+4*SCALE), fill=accent)

    # Trim final alpha to the actual building footprint, preserving transparent holes in L-shaped blocks.
    img.putalpha(ImageChops_multiply(img.getchannel("A"), mask))
    return img


def ImageChops_multiply(a: Image.Image, b: Image.Image) -> Image.Image:
    from PIL import ImageChops
    return ImageChops.multiply(a, b)


def write_registry(buildings: list[dict]) -> None:
    lines = ["// Generated by tools/generate_dawnlight_buildings.py; do not edit by hand."]
    for b in buildings:
        bid = b["id"]
        lines.append(f"import {bid}Url from '../../assets/tiles/dawnlight/buildings/{bid}.png?url'")
    lines.append("\nexport const DAWNLIGHT_BUILDING_SPRITES: Record<string, string> = {")
    for b in buildings:
        lines.append(f"  '{b['id']}': {b['id']}Url,")
    lines.append("}\n")
    target = ROOT / "src/components/ui/dawnlightBuildingSprites.ts"
    target.write_text("\n".join(lines), encoding="utf-8")


def darken_paving() -> None:
    for source, name in ((PAVING, "kenney-stone-paving-dark.png"), (SUNWHEEL, "kenney-stone-paving-sunwheel-dark.png")):
        image = Image.open(source).convert("RGBA")
        rgb = Image.new("RGB", image.size, (0, 0, 0))
        rgb.paste(image.convert("RGB"))
        rgb = ImageEnhance.Brightness(rgb).enhance(0.74)
        dark = rgb.convert("RGBA"); dark.putalpha(image.getchannel("A"))
        dark.save(source.parent / name, optimize=True)


def main() -> None:
    data = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    gate = next(block for block in data["maps"]["dawnlight"]["blocks"] if block["id"] == "gate")
    buildings = gate["buildings"]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for b in buildings:
        sprite = draw_sprite(b)
        sprite.save(OUT_DIR / f"{b['id']}.png", optimize=True)
        role = role_for(b["id"])
        print(f"{b['id']:16} role={role:12} footprint={len(b['cells']):2} size={sprite.width}x{sprite.height}")
    write_registry(buildings)
    darken_paving()
    print(f"Generated {len(buildings)} Dawnlight building sprites and dark paving assets.")

if __name__ == "__main__":
    main()
