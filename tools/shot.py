"""개발용 스크린샷 — 지정 뷰포트로 입장 후 캔버스 캡처"""
import os, sys, json
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4455")
OUT = os.environ.get("OUT", "/workspace/porong-village-server/tmp-art/shot.png")
W = int(os.environ.get("W", "915"))
H = int(os.environ.get("H", "412"))
STYLE = os.environ.get("STYLE", "gardener")
ROOM = os.environ.get("ROOM", "DEV-SHOT")
NICK = os.environ.get("NICK", "테스터")
ZOOM = os.environ.get("ZOOM", "")

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": W, "height": H}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(400)
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart")
        page.wait_for_timeout(300)
    page.fill("#roomCode", ROOM)
    page.fill("#nickInput", NICK)
    page.click(f'.style-card[data-style="{STYLE}"]')
    page.click("#joinBtn")
    page.wait_for_selector("#game:not(.hidden)", timeout=8000)
    page.wait_for_timeout(1200)
    if ZOOM:
        page.evaluate(f"window.__porong.setCamera(410, 250, {ZOOM})")
        page.wait_for_timeout(400)
    page.screenshot(path=OUT)
    print(json.dumps({"errs": errs[:6], "zoom": page.evaluate("window.__porong.S.zoom")}, ensure_ascii=False))
    b.close()
