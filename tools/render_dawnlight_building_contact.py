from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'src/assets/tiles/dawnlight/buildings'
OUT = ROOT / 'previews/dawnlight/buildings-contact.png'
files = sorted(SRC.glob('*.png'))
cols, tw, th, label_h, gap = 6, 176, 176, 28, 12
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (tw + gap) + gap, rows * (th + label_h + gap) + gap), '#283137')
draw = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 13)
except OSError:
    font = ImageFont.load_default()
for i, file in enumerate(files):
    x = gap + (i % cols) * (tw + gap)
    y = gap + (i // cols) * (th + label_h + gap)
    draw.rectangle((x, y, x + tw - 1, y + th - 1), fill='#ded1b5', outline='#9b855c', width=2)
    art = Image.open(file).convert('RGBA')
    art.thumbnail((tw - 12, th - 12), Image.Resampling.NEAREST)
    px = x + (tw - art.width) // 2
    py = y + (th - art.height) // 2
    sheet.paste(art, (px, py), art)
    label = file.stem
    draw.text((x + 4, y + th + 4), label, fill='#f7e8c8', font=font)
OUT.parent.mkdir(parents=True, exist_ok=True)
sheet.save(OUT)
print(f'{len(files)} sprites -> {OUT} ({sheet.width}x{sheet.height})')
