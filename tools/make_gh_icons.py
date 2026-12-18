"""포롱 온실 마을 — 온실·농장 3D 미니어처 아이콘 후처리

tools/raw_gh/*.png (흰 배경 생성 이미지)에서 배경을 투명하게 지우고
public/assets/gh_*.png (132px 정사각) 로 저장한다.
사용: python3 tools/make_gh_icons.py [이름 ...]
"""
import os
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw_gh")
OUT = os.path.join(ROOT, "public", "assets")
PREV = os.path.join(os.path.dirname(os.path.abspath(__file__)), "preview_gh")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_sprites import cutout, fit  # noqa: E402

SIZE = 132          # 온실 UI 아이콘(gh_*.png)
WORLD_SIZE = 200    # 야외 밭 작물 월드 스프라이트(crop_*.png) — 확대해도 선명하게


def main(names):
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PREV, exist_ok=True)
    files = names or sorted(f[:-4] for f in os.listdir(RAW) if f.endswith(".png"))
    items = []
    for name in files:
        src = os.path.join(RAW, name + ".png")
        if not os.path.exists(src):
            print("missing", src)
            continue
        tol = 24
        sz = WORLD_SIZE if name.startswith("crop_") else SIZE
        im = fit(cutout(src, tol), (sz, sz))
        dst = os.path.join(OUT, name + ".png")
        im.save(dst, optimize=True)
        items.append((name, im))
        print(f"{name:24s} -> {im.size} {os.path.getsize(dst) // 1024}KB")
    if items:
        cols = 4
        cell = 216
        rows = (len(items) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cell, rows * cell), (253, 245, 228))
        for k, (name, im) in enumerate(items):
            x = (k % cols) * cell + 8
            y = (k // cols) * cell + 8
            sheet.paste(im, (x, y), im)
        sheet.save(os.path.join(PREV, "sheet.png"))


if __name__ == "__main__":
    main(sys.argv[1:])
