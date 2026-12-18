"""포롱 온실 마을 — 카카오톡/메신저 공유용 OG 썸네일 (1200×630) 생성"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "public", "assets")
OUT = os.path.join(ASSETS, "og-share.png")
FONT = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"

W, H = 1200, 630


def font(size):
    return ImageFont.truetype(FONT, size)


def paste_fit(base, name, box_w, box_h, cx, bottom_y):
    im = Image.open(os.path.join(ASSETS, name)).convert("RGBA")
    bb = im.getbbox()
    if bb:
        im = im.crop(bb)
    r = min(box_w / im.width, box_h / im.height)
    im = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    base.alpha_composite(im, (round(cx - im.width / 2), round(bottom_y - im.height)))


def main():
    bg = Image.open(os.path.join(ASSETS, "splash-bg.png")).convert("RGB")
    # 1200×630 크롭 (가운데 기준)
    scale = max(W / bg.width, H / bg.height)
    bg = bg.resize((round(bg.width * scale), round(bg.height * scale)), Image.LANCZOS)
    left = (bg.width - W) // 2
    top = (bg.height - H) // 2
    bg = bg.crop((left, top, left + W, top + H)).convert("RGBA")

    # 왼쪽 글자 가독용 크림 그라데이션 베일
    veil = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    vd = ImageDraw.Draw(veil)
    for x in range(0, 760):
        a = int(190 * max(0.0, 1 - x / 760) ** 1.3)
        vd.line([(x, 0), (x, H)], fill=(255, 244, 222, a))
    bg.alpha_composite(veil)

    # 오른쪽 3D 미니어처 건물들
    paste_fit(bg, "greenhouse.png", 470, 420, 900, 600)
    paste_fit(bg, "house1.png", 240, 230, 1095, 350)
    paste_fit(bg, "shop.png", 250, 230, 700, 360)
    paste_fit(bg, "house3.png", 190, 180, 1090, 600)

    d = ImageDraw.Draw(bg)

    def text(xy, s, f, fill, stroke, sw=4):
        d.text(xy, s, font=f, fill=fill, stroke_width=sw, stroke_fill=stroke)

    # 타이틀 배지
    d.rounded_rectangle([54, 70, 388, 122], radius=26, fill=(255, 247, 227, 240), outline=(122, 79, 40, 255), width=4)
    text((78, 78), "실시간 온실 마을", font(26), "#5a3618", "#5a3618", 0)

    text((56, 150), "포롱 온실 마을", font(104), "#fff8e8", "#5a3417", 8)
    text((60, 296), "친구와 함께 가꾸는 초록빛 온실 정원", font(36), "#fff4dc", "#6b4423", 5)

    # 친구 코드 / 초대 문구 배지
    d.rounded_rectangle([60, 380, 706, 452], radius=36, fill=(255, 249, 235, 246), outline=(163, 106, 31, 255), width=4)
    text((86, 393), "친구 코드로 놀러 오세요!   PRG-XXXX", font(32), "#5a3618", "#5a3618", 0)

    d.rounded_rectangle([60, 478, 520, 548], radius=36, fill=(190, 236, 147, 255), outline=(63, 124, 49, 255), width=4)
    text((90, 492), "porong-village.onrender.com", font(30), "#fffdf5", "#2f5d25", 2)

    bg.convert("RGB").save(OUT, optimize=True)
    print("saved", OUT, os.path.getsize(OUT) // 1024, "KB")


if __name__ == "__main__":
    main()
