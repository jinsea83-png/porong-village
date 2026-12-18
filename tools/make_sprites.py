"""포롱 온실 마을 — 3D 미니어처 다이오라마 스프라이트 후처리

raw/ 폴더의 생성 이미지(흰 배경)를 투명 PNG 스프라이트로 잘라 public/assets 에 저장한다.
- 테두리에서 연결된 흰 배경만 지운다(캐릭터 내부의 밝은 색은 보존)
- 알파 가장자리를 페더링 + 흰색 번짐 제거(unpremultiply)
- 여백 크롭 후 LANCZOS 로 축소 (부드러운 3D 느낌 유지, 도트화 없음)
"""
import os
import sys
import colorsys
from collections import deque
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw3d")
OUT = os.path.join(ROOT, "public", "assets")
PREV = os.path.join(os.path.dirname(os.path.abspath(__file__)), "preview3d")

# name: (target width, target height, bg tolerance)
SPEC = {
    "greenhouse": (520, 520, 26),
    "house1": (400, 400, 26),
    "house2": (400, 400, 26),
    "house3": (400, 400, 26),
    "house4": (400, 400, 26),
    "shop": (430, 430, 26),
    "townhall": (470, 470, 26),
    "tree-apple": (300, 300, 26),
    "tree-oak": (300, 300, 26),
    "bush-flower": (180, 180, 26),
    "rock": (150, 150, 26),
    "log": (150, 150, 26),
    "seeds": (150, 150, 26),
    "char_gardener": (300, 300, 26),
    "char_florist": (300, 300, 26),
    "char_traveler": (300, 300, 26),
    "char_leaf": (300, 300, 24),
    "char_slime": (300, 300, 24),
    "char_mushroom": (300, 300, 24),
    "char_fox": (300, 300, 24),
    # 5% 히든 레어 3종 — 고해상도 원본을 300px 투명 스프라이트로 정규화
    # (연한 날개·드레스가 배경으로 지워지지 않게 낮은 허용치, 아래쪽 회색 바닥 그림자는 별도 제거)
    "rare_starlight_knight": (300, 300, 14),
    "rare_moon_fairy": (300, 300, 10),
    "rare_golden_dragon": (300, 300, 14),
    "npc_rabbit": (300, 300, 26),
    "npc_cat": (300, 300, 26),
    "npc_corgi": (300, 300, 26),
    "npc_raccoon": (300, 300, 26),
    "npc_deer": (300, 300, 26),
    "npc_otter": (300, 300, 26),
    "npc_swan": (300, 300, 26),
    "npc_bear": (300, 300, 26),
    "npc_owl": (300, 300, 26),
    "npc_frog": (300, 300, 26),
    "npc_sheep": (300, 300, 26),
    "npc_squirrel": (300, 300, 26),
    "npc_hedgehog": (300, 300, 26),
}


def background_mask(im, tol):
    """가장자리에서 연결된 '배경처럼 밝은' 픽셀만 True"""
    w, h = im.size
    px = im.load()
    mask = bytearray(w * h)
    q = deque()

    def is_bg(x, y):
        r, g, b = px[x, y][:3]
        mx, mn = max(r, g, b), min(r, g, b)
        # 순백 계열 + 아주 옅은 회색 그림자
        return (255 - mn) <= tol * 3 and (mx - mn) <= tol * 0.9

    for x in range(w):
        for y in (0, h - 1):
            if is_bg(x, y) and not mask[y * w + x]:
                mask[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(x, y) and not mask[y * w + x]:
                mask[y * w + x] = 1
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if nx < 0 or ny < 0 or nx >= w or ny >= h:
                continue
            k = ny * w + nx
            if mask[k]:
                continue
            if is_bg(nx, ny):
                mask[k] = 1
                q.append((nx, ny))
    return mask


def cutout(path, tol):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    mask = background_mask(im, tol)
    # 알파: 배경 0, 나머지 255 — 살짝 페더링
    alpha = Image.new("L", (w, h), 255)
    ap = alpha.load()
    for y in range(h):
        row = y * w
        for x in range(w):
            if mask[row + x]:
                ap[x, y] = 0
    alpha = alpha.filter(ImageFilter.GaussianBlur(1.1))
    ap = alpha.load()
    src = im.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    for y in range(h):
        for x in range(w):
            a = ap[x, y]
            if a <= 8:
                continue
            r, g, b = src[x, y]
            if a < 246:
                # 흰 배경이 섞인 가장자리 색을 되돌린다 (흰 테두리 방지)
                k = a / 255.0
                r = max(0, min(255, round((r - (1 - k) * 255) / k)))
                g = max(0, min(255, round((g - (1 - k) * 255) / k)))
                b = max(0, min(255, round((b - (1 - k) * 255) / k)))
            op[x, y] = (r, g, b, a)
    return out


def strip_neutral_ground_shadow(im):
    """아래쪽 32%의 무채색 회색 바닥 그림자만 지운다 — 금빛 갑옷·피부처럼 색이 있는 픽셀은 건드리지 않는다."""
    w, h = im.size
    px = im.load()
    for y in range(int(h * 0.68), h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if not a:
                continue
            _, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if v > 0.48 and s < 0.13:
                px[x, y] = (0, 0, 0, 0)
    return im


def fit(im, box, pad=2):
    bb = im.getbbox()
    if bb:
        im = im.crop(bb)
    tw, th = box
    ratio = min(tw / im.width, th / im.height)
    size = (max(1, round(im.width * ratio)), max(1, round(im.height * ratio)))
    return im.resize(size, Image.LANCZOS)


def main(names):
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PREV, exist_ok=True)
    items = []
    for name in names:
        src = os.path.join(RAW, name + ".png")
        if not os.path.exists(src):
            print("missing", src)
            continue
        w, h, tol = SPEC.get(name, (300, 300, 26))
        cut = cutout(src, tol)
        if name.startswith("rare_") and name != "rare_moon_fairy":
            cut = strip_neutral_ground_shadow(cut)
        im = fit(cut, (w, h))
        dst = os.path.join(OUT, name + ".png")
        im.save(dst, optimize=True)
        items.append((name, im))
        print(f"{name:16s} -> {im.size} {os.path.getsize(dst) // 1024}KB")
    if items:
        sheet_w = sum(i.width + 16 for _, i in items)
        sheet_h = max(i.height for _, i in items) + 26
        sheet = Image.new("RGB", (sheet_w, sheet_h), (246, 238, 222))
        x = 8
        for name, im in items:
            sheet.paste(im, (x, 8), im)
            x += im.width + 16
        sheet.save(os.path.join(PREV, "sheet.png"))


if __name__ == "__main__":
    main(sys.argv[1:] or list(SPEC))
