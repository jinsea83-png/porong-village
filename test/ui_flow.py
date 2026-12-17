"""포롱 온실 마을 — 상점·공사·설정·재접속 플로우 검수"""
import os, sys, json
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4328")
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "browser", "porong"))
os.makedirs(OUT, exist_ok=True)
results = []
def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR")
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.goto(BASE, wait_until="networkidle")
        pg.fill("#roomCode", "FLOW-TEST")
        pg.click('.role-card[data-role="sprout"]')
        pg.fill("#nickInput", "새싹")
        pg.click("#joinBtn")
        pg.wait_for_selector("#game:not(.hidden)", timeout=8000)
        pg.wait_for_timeout(800)
        for _ in range(4):
            pg.wait_for_timeout(700)
            if pg.is_visible("#mExit"):
                pg.click("#exitDemo"); pg.wait_for_timeout(500)
        print("exit modal visible:", pg.is_visible("#mExit"), "snooze:", pg.evaluate("window.__porong.S.curfewSnooze"))
        pg.screenshot(path=os.path.join(OUT, "flow-joined.png"))

        # 1) 상점: 별빛 충전 → 코인 교환 → 자재 구매 → 쿠폰
        gem0 = pg.evaluate("window.__porong.S.me.gems")
        pg.click("#gemChip"); pg.wait_for_timeout(400)
        pg.screenshot(path=os.path.join(OUT, "flow-shop-gem.png"))
        pg.click("#gemGrid .shop-item:nth-child(1) .btn"); pg.wait_for_timeout(700)
        gem1 = pg.evaluate("window.__porong.S.me.gems")
        ok("별빛 모의 충전 (+100)", gem1 == gem0 + 100, f"{gem0} → {gem1}")

        pg.click('#shopTabs .tab[data-tab="coin"]'); pg.wait_for_timeout(300)
        coin0 = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#coinGrid .shop-item:nth-child(1) .btn"); pg.wait_for_timeout(700)
        coin1 = pg.evaluate("window.__porong.S.me.coins")
        ok("보석 → 코인 교환 (+100)", coin1 == coin0 + 100, f"{coin0} → {coin1}")
        ok("일일 교환 한도 기록", pg.evaluate("window.__porong.S.me.exchange.spent") == 100,
           str(pg.evaluate("window.__porong.S.me.exchange.spent")))

        pg.click('#shopTabs .tab[data-tab="mat"]'); pg.wait_for_timeout(300)
        wood0 = pg.evaluate("window.__porong.S.me.mats.wood")
        pg.click("#matGrid .shop-item:nth-child(1) .btn"); pg.wait_for_timeout(700)
        wood1 = pg.evaluate("window.__porong.S.me.mats.wood")
        ok("자재 구매 (+30 목재)", wood1 == wood0 + 30, f"{wood0} → {wood1}")

        pg.click('#shopTabs .tab[data-tab="coupon"]'); pg.wait_for_timeout(300)
        pg.fill("#couponInput", "PORONGHOME")
        coin2 = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#couponBtn"); pg.wait_for_timeout(800)
        coin3 = pg.evaluate("window.__porong.S.me.coins")
        ok("쿠폰 사용 (+200 코인)", coin3 == coin2 + 200, f"{coin2} → {coin3}")
        pg.click("#mShop .mfoot .btn.ghost"); pg.wait_for_timeout(300)

        # 2) 테라포밍: 도구 → 블록 선택 → 공사 실행
        pg.click("#tbToggle"); pg.wait_for_timeout(300)
        pg.click('#toolWrap .tool[data-op="path"]'); pg.wait_for_timeout(200)
        c = pg.evaluate("window.__porong.centerOf(1, 1)")
        pg.touchscreen.tap(c["x"], c["y"])
        pg.wait_for_timeout(300)
        ok("블록 선택(터치)", pg.evaluate("!!window.__porong.S.blockSel"), str(pg.evaluate("window.__porong.S.blockSel")))
        ok("공사 실행 버튼 표시", pg.is_visible("#btnApply"))
        coins_before = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#btnApply"); pg.wait_for_timeout(900)
        coins_after = pg.evaluate("window.__porong.S.me.coins")
        ok("길 공사로 코인 차감(60)", coins_after == coins_before - 60, f"{coins_before} → {coins_after}")
        ok("공사 후 되돌리기 활성", pg.evaluate("!document.getElementById('btnUndo').disabled"))
        pg.screenshot(path=os.path.join(OUT, "flow-terra.png"))
        pg.click("#btnUndo"); pg.wait_for_timeout(800)
        ok("되돌리기 후 재화 50% 환급", pg.evaluate("window.__porong.S.me.coins") == coins_after + 30,
           str(pg.evaluate("window.__porong.S.me.coins")))
        pg.click("#tbToggle"); pg.wait_for_timeout(200)

        # 3) 채팅: 퀵 문구 + 일본어 번역 확인
        pg.click("#chatHandle"); pg.wait_for_timeout(300)
        pg.select_option("#chatLang", "ja"); pg.wait_for_timeout(600)
        pg.click('#quickPhrases button:nth-child(3)'); pg.wait_for_timeout(800)
        log = pg.inner_text("#chatLog")
        ok("일본어 번역 표시", "ありがとう" in log, log[-60:])
        pg.select_option("#chatLang", "en"); pg.wait_for_timeout(600)
        pg.fill("#chatInput", "바보 같은 실수였어"); pg.click("#chatSend"); pg.wait_for_timeout(700)
        ok("마스킹 전송", "**" in pg.inner_text("#chatLog"), pg.inner_text("#chatLog")[-60:])
        pg.screenshot(path=os.path.join(OUT, "flow-chat.png"))
        pg.click("#chatHandle"); pg.wait_for_timeout(300)

        # 4) 설정: 테마 저장 + 어린이 모드 해제/복구
        pg.click("#btnSettings"); pg.wait_for_timeout(300)
        pg.click('#themeGrid .theme-card[data-theme="cbb"]'); pg.wait_for_timeout(300)
        pg.uncheck("#setChild"); pg.wait_for_timeout(100)
        pg.check("#setChild")
        pg.select_option("#setCurfew", "22")
        pg.click("#setSave"); pg.wait_for_timeout(800)
        ok("테마 저장(localStorage)", pg.evaluate("localStorage.getItem('porong_theme')") == "cbb")
        ok("종료 시각 22:00 반영", pg.evaluate("window.__porong.S.me.curfew.hour") == 22,
           str(pg.evaluate("window.__porong.S.me.curfew")))
        pg.screenshot(path=os.path.join(OUT, "flow-cbb-phone.png"))

        # 5) 새로고침 후 자동 재입장(토큰 유지)
        pg.reload(wait_until="networkidle")
        pg.wait_for_selector("#game:not(.hidden)", timeout=8000)
        pg.wait_for_timeout(800)
        ok("새로고침 후 자동 재입장", pg.evaluate("window.__porong.S.me && window.__porong.S.me.id") == "p_sprout",
           str(pg.evaluate("window.__porong.S.me && window.__porong.S.me.id")))
        ok("테마 유지", pg.evaluate("document.body.dataset.theme") == "cbb", pg.evaluate("document.body.dataset.theme"))
        ok("재입장 후 코인 유지", pg.evaluate("window.__porong.S.me.coins") > 0)

        ok("콘솔 에러 없음", not errs, "; ".join(errs[:3]))
        b.close()

    fails = [r for r in results if not r[0]]
    for good, name, detail in results:
        print(f"  {'✓' if good else '✗'} {name}" + (f" — {detail}" if not good and detail else ""))
    print(f"\n결과: {len(results)-len(fails)} 통과 / {len(fails)} 실패")
    sys.exit(0 if not fails else 1)

main()
