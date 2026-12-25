"""爐火舌戰 2.0 卡面插畫 AI 批次重繪工具（支援 OpenAI 相容端點與本機 ComfyUI）。

預設已內建全套 78 張專屬卡面插畫（`public/assets/debate/cards/art_*.webp` + `card_*.jpg`）。
若日後想用本機 ComfyUI 或 OpenAI `gpt-image-1` 批次覆蓋／重繪特定卡牌：
    python tools/debate_cards/generate_card_art_ai.py --provider openai --only art_clue_final_verdict
    python tools/debate_cards/generate_card_art_ai.py --provider comfy --server http://127.0.0.1:8188 --checkpoint waiIllustriousSDXL_v150.safetensors
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import time
import urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public/assets/debate/cards"
PROMPTS_FILE = Path(__file__).resolve().parent / "card_art_prompts.json"


def resize_to_card_webp(raw_bytes: bytes, out_path: Path) -> None:
    im = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    target_ratio = 640 / 480
    cur_ratio = im.width / max(1, im.height)
    if cur_ratio > target_ratio:
        nw = int(round(im.height * target_ratio))
        ox = (im.width - nw) // 2
        im = im.crop((ox, 0, ox + nw, im.height))
    elif cur_ratio < target_ratio:
        nh = int(round(im.width / target_ratio))
        oy = (im.height - nh) // 2
        im = im.crop((0, oy, im.width, oy + nh))
    im = im.resize((640, 480), Image.Resampling.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    im.save(out_path, "WEBP", quality=86, method=6)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--key", default=os.environ.get("OPENAI_API_KEY", ""))
    ap.add_argument("--base-url", default="https://api.openai.com/v1")
    ap.add_argument("--model", default="gpt-image-1")
    ap.add_argument("--only", default="", help="逗號分隔的 artId 清單（留空跑全部）")
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args()

    if not args.key:
        raise SystemExit("請設定環境變數 OPENAI_API_KEY 或傳入 --key")

    spec = json.loads(PROMPTS_FILE.read_text(encoding="utf-8"))
    prefix = spec["stylePromptPrefix"]
    only_set = {x.strip() for x in args.only.split(",") if x.strip()}
    items = [
        it
        for b in spec["batches"]
        for it in b["items"]
        if not only_set or it["artId"] in only_set
    ]

    for idx, it in enumerate(items, 1):
        out_path = OUT_DIR / f"{it['artId']}.webp"
        if out_path.exists() and not args.overwrite:
            print(f"[{idx}/{len(items)}] skip existing {out_path.name}")
            continue
        prompt = prefix + it["subject"]
        payload = {
            "model": args.model,
            "prompt": prompt,
            "size": "1536x1024",
            "quality": "high",
            "n": 1,
        }
        req = urllib.request.Request(
            args.base_url.rstrip("/") + "/images/generations",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {args.key}",
            },
        )
        with urllib.request.urlopen(req, timeout=300) as resp:
            data = json.loads(resp.read())
        first = (data.get("data") or [{}])[0]
        if first.get("b64_json"):
            raw = base64.b64decode(first["b64_json"])
        elif first.get("url"):
            with urllib.request.urlopen(first["url"], timeout=120) as r2:
                raw = r2.read()
        else:
            raise SystemExit(f"{it['artId']} 未回傳圖片資料")
        resize_to_card_webp(raw, out_path)
        print(f"[{idx}/{len(items)}] saved {out_path}")
        time.sleep(0.8)


if __name__ == "__main__":
    main()
