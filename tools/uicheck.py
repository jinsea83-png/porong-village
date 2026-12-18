"""개발용 UI 확인 — 로비/게임/미션/온실"""
import os, sys, json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4455"
OUT = "/workspace/porong-village-server/tmp-art"
W, H = 915, 412

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": W, "height": H}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "chk-splash.png"))
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart"); page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, "chk-lobby.png"))
    print("lobby job:", page.evaluate("window.__porong.lobbyJob"), "style:", page.evaluate("window.__porong.lobbyStyle"))
    page.fill("#roomCode", "DEV-UI")
    page.fill("#nickInput", "테스터")
    page.click("#joinBtn")
    page.wait_for_selector("#game:not(.hidden)", timeout=8000)
    page.wait_for_timeout(1000)
    page.screenshot(path=os.path.join(OUT, "chk-game.png"))
    # 미션 모달
    page.click("#btnMission"); page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(OUT, "chk-mission-daily.png"))
    page.click('#missionTabs .tab[data-mtab="weekly"]'); page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, "chk-mission-weekly.png"))
    page.click('#missionTabs .tab[data-mtab="attend"]'); page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, "chk-mission-attend.png"))
    page.click("#mMission .x"); page.wait_for_timeout(300)
    # 온실 모달
    page.evaluate("window.__porong.openGreenhouse()"); page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "chk-greenhouse.png"))
    if page.locator(".gh-plot.empty .gh-act").count():
        page.click(".gh-plot.empty .gh-act"); page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(OUT, "chk-greenhouse-seeds.png"))
    page.click("#mGreenhouse .x"); page.wait_for_timeout(200)
    # 공사 도구 → 드로어 접힘 + pill
    page.click("#btnBuild"); page.wait_for_timeout(250)
    page.click('#toolWrap .tool[data-op="water"]'); page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(OUT, "chk-buildpill.png"))
    print("drawer open:", page.evaluate("document.getElementById('buildDrawer').classList.contains('open')"),
          "pill:", page.evaluate("document.getElementById('buildPill').classList.contains('hidden')"))
    print(json.dumps(errs[:8], ensure_ascii=False))
    b.close()
