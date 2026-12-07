# -*- coding: utf-8 -*-
"""Render representative outdoor settlement maps as a top-down QA montage."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
MAP_PATH = ROOT / 'data' / 'world' / 'maps.json'
LM_PATH = ROOT / 'data' / 'world' / 'landmarks.json'
OUT = ROOT / 'previews' / 'settlements'
OUT.mkdir(parents=True, exist_ok=True)

PALETTE = {
    'grass': '#75975b', 'sand': '#d8bd73', 'snow': '#c9d8df', 'grave_ground': '#8d8377',
    'ash_ground': '#655e58', 'swamp_ground': '#718268', 'snow_tree': '#527078',
    'dead_tree': '#695c47', 'lava_pool': '#cb4d2e', 'bog_mire': '#515b3e',
    'obsidian_rock': '#34313b', 'rock': '#77736a', 'bush': '#477344',
    'tombstone': '#9b978f', 'rot_stump': '#5a4432', 'battlement': '#898a8b',
    'road': '#c3a978', 'plaza': '#d9c79d', 'bridge': '#a8754d', 'water': '#528caf',
    'wall': '#514f54', 'tree': '#355f3a', 'building': '#ad6459', 'door': '#efcc73',
    'special': '#f2e7c2', 'default': '#82916d',
}

def font(size):
    for path in ('C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf', 'C:/Windows/Fonts/arial.ttf'):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default()

def main():
    data = json.loads(MAP_PATH.read_text(encoding='utf-8'))
    lmraw = json.loads(LM_PATH.read_text(encoding='utf-8'))
    landmarks = lmraw.get('landmarks', lmraw) if isinstance(lmraw, dict) else lmraw
    lm_by_area = {}
    for lm in landmarks:
        if lm.get('at'):
            lm_by_area.setdefault(lm['at']['area'], []).append((lm['at']['x'], lm['at']['y']))
    selected = [
        ('soriel', 'pilgrim', '聖環城・朝聖環'),
        ('rhineburg', 'gate', '萊茵堡・星形城門'),
        ('tidehaven', 'docks', '潮汐港・月牙碼頭'),
        ('ironforge', 'forge', '鐵爐堡・雪山熔爐'),
        ('sandcastle', 'camp', '沙堡鎮・綠洲營地'),
        ('rotmarsh', 'main', '腐沼村・濕地木道'),
    ]
    tile = 28; pad = 20; head = 44; gap = 22; cols = 2
    blocks = []
    max_w = max_h = 0
    for loc, bid, title in selected:
        b = next(b for b in data['maps'][loc]['blocks'] if b['id'] == bid and not b.get('indoor'))
        rows = b['grid']; w = len(rows[0]); h = len(rows)
        blocks.append((loc, bid, title, b, w, h))
        max_w = max(max_w, w * tile + 2 * pad)
        max_h = max(max_h, h * tile + head + 2 * pad)
    rows_count = (len(blocks) + cols - 1) // cols
    canvas = Image.new('RGB', (cols * max_w + (cols + 1) * gap, rows_count * max_h + (rows_count + 1) * gap), '#ece9df')
    draw = ImageDraw.Draw(canvas)
    title_font = font(20); sub_font = font(13)
    legend = data.get('legend', {})
    for i, (loc, bid, title, b, w, h) in enumerate(blocks):
        cx = gap + (i % cols) * (max_w + gap)
        cy = gap + (i // cols) * (max_h + gap)
        x0 = cx + pad; y0 = cy + head
        draw.rounded_rectangle((cx, cy, cx + max_w, cy + max_h), radius=10, fill='#fbfaf6', outline='#c7c2b7', width=2)
        draw.text((cx + pad, cy + 8), title, font=title_font, fill='#2f3537')
        draw.text((cx + pad, cy + 31), f'{loc}/{bid} · {w}×{h}', font=sub_font, fill='#74746e')
        bcoords = set()
        for bd in b.get('buildings', []):
            cells = bd.get('cells')
            if cells is None:
                cells = [[x + bd.get('x', 0), y + bd.get('y', 0)] for y in range(bd.get('h', 0)) for x in range(bd.get('w', 0))]
            bcoords.update(tuple(p) for p in cells)
        lmcoords = set(lm_by_area.get(f'{loc}/{bid}', []))
        for y, row in enumerate(b['grid']):
            for x, ch in enumerate(row):
                kind = legend.get(ch, {}).get('kind', 'wall')
                color = PALETTE.get(kind)
                if (x, y) in bcoords:
                    color = PALETTE['building']
                if ch in ('.', ','):
                    color = PALETTE['road']
                elif ch == ':':
                    color = PALETTE['plaza']
                elif ch == '+':
                    color = PALETTE['bridge']
                elif ch == '~':
                    color = PALETTE['water']
                elif ch == '#':
                    color = PALETTE['wall']
                elif ch == 'E' or ch.isdigit() or ch in (b.get('doors') or {}):
                    color = PALETTE['special']
                if color is None:
                    color = PALETTE['default']
                if (x, y) in bcoords:
                    door = any(bd.get('door') == {'x': x, 'y': y} for bd in b.get('buildings', []))
                    color = PALETTE['door'] if door else PALETTE['building']
                px = x0 + x * tile; py = y0 + y * tile
                draw.rectangle((px, py, px + tile - 1, py + tile - 1), fill=color, outline='#e4e0d4', width=1)
                if ch == 'E' or ch.isdigit():
                    draw.text((px + 8, py + 4), ch, font=sub_font, fill='#273039')
                elif (x, y) in lmcoords:
                    draw.ellipse((px + 8, py + 8, px + 20, py + 20), fill='#d4473d', outline='white', width=2)
                elif (x, y) in bcoords and (b.get('grid', [])[y][x] in (b.get('doors') or {})):
                    draw.rectangle((px + 6, py + 6, px + 22, py + 22), fill=PALETTE['door'])
    path = OUT / 'settlements_overview.png'
    canvas.save(path)
    print(path)

if __name__ == '__main__':
    main()
