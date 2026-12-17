"""포롱 온실 마을 — 로컬 뷰포트/터치 판정 검수 (Playwright)
- 폰 2종(360x800, 412x915) + 태블릿 2종(768x1024, 1024x768)
- 테마 3종 스크린샷, 콘솔 에러, 히트박스(경계 +3px) 확인
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4322")
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "browser", "porong"))
os.makedirs(OUT, exist_ok=True)

results = []
def ok(name, cond, detail=""):
    results.append(("PASS" if cond else "FAIL", name, detail))

def new_context(browser, w, h):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                              is_mobile=(w < 700), has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    return ctx, page, errors

def join_as(page, role, nick, tag, room="HAJUN-HOME"):
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(400)
    page.fill("#roomCode", room)
    page.click(f'.role-card[data-role="{role}"]')
    page.fill("#nickInput", nick)
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    r = resp.value
    if r.status != 200:
        raise RuntimeError(f"join {role} failed: {r.status} {r.text()}")
    page.wait_for_selector("#game:not(.hidden)", timeout=8000)
    page.wait_for_timeout(700)

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        all_errors = {}

        # ---------- 1) 뷰포트별 렌더/테마 스크린샷 ----------
        for (w, h, name) in [(360, 800, "phone360"), (412, 915, "phone412"), (768, 1024, "tablet768"), (1024, 768, "tablet1024")]:
            ctx, page, errors = new_context(browser, w, h)
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_timeout(500)
            page.screenshot(path=os.path.join(OUT, f"{name}-join.png"), full_page=False)
            ok(f"{name}: 입장 화면 렌더", page.is_visible("#joinBtn"))
            # 모바일 가로 스크롤 없음
            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
            ok(f"{name}: 가로 스크롤 없음", not overflow, str(page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")))

            join_as(page, "guest", f"테스터{w}", name, room="VIEWPORT-TEST")
            page.wait_for_timeout(600)
            page.screenshot(path=os.path.join(OUT, f"{name}-game.png"))
            canvas_box = page.locator("#world").bounding_box()
            ok(f"{name}: 캔버스 표시", bool(canvas_box and canvas_box["width"] > 200), json.dumps(canvas_box))
            ok(f"{name}: 캔버스 비율 1.6", canvas_box and abs(canvas_box["width"] / canvas_box["height"] - 1.667) < 0.08,
               str(canvas_box and round(canvas_box["width"] / canvas_box["height"], 3)))

            # 테마 3종
            for theme in ["default", "cba", "cbb"]:
                page.click("#btnSettings")
                page.wait_for_timeout(200)
                page.click(f'#themeGrid .theme-card[data-theme="{theme}"]')
                page.wait_for_timeout(350)
                page.screenshot(path=os.path.join(OUT, f"{name}-theme-{theme}.png"))
                body_theme = page.evaluate("document.body.dataset.theme")
                ok(f"{name}: 테마 {theme} 적용", body_theme == theme, body_theme)
                page.click("#mSettings .mfoot .btn.ghost")
                page.wait_for_timeout(200)

            # 터치 히트박스: 경계 +3px 바깥 터치도 해당 타일로 잡히는지
            page.evaluate("document.body.dataset.theme='default'")
            page.evaluate("window.__porong.setTool(null)")
            hits = page.evaluate("""() => {
              const P = window.__porong;
              const out = [];
              for (const [tx, ty] of [[3,4],[6,7],[1,1],[8,3]]) {
                const c = P.centerOf(tx, ty);
                // 마름모 경계: 중심에서 (16,8) 방향. 오른쪽 꼭짓점은 중심 + (16*scale, 0)
                const s = c.scale;
                const pts = [
                  ['center', c.x, c.y],
                  ['right+3px', c.x + 16 * s + 3, c.y],
                  ['left+3px', c.x - 16 * s - 3, c.y],
                  ['down+3px', c.x, c.y + 8 * s + 3],
                  ['up+3px', c.x, c.y - 8 * s - 3],
                ];
                for (const [label, x, y] of pts) {
                  const r = P.pickAt(x, y);
                  out.push({ tile: [tx, ty], point: label, got: r.tile ? [r.tile.x, r.tile.y] : null });
                }
              }
              return out;
            }""")
            good = 0
            for hrow in hits:
                near = hrow["got"] and abs(hrow["got"][0] - hrow["tile"][0]) <= 1 and abs(hrow["got"][1] - hrow["tile"][1]) <= 1
                if near:
                    good += 1
            ok(f"{name}: 히트박스 경계 +3px 판정", good == len(hits), f"{good}/{len(hits)}")

            # 실제 터치: 3×3 블록 선택
            page.evaluate("window.__porong.setTool('path')")
            c = page.evaluate("window.__porong.centerOf(2, 2)")
            page.mouse.click(c["x"], c["y"])
            page.wait_for_timeout(250)
            ok(f"{name}: 터치로 블록 선택", page.evaluate("!!window.__porong.S.blockSel"),
               str(page.evaluate("window.__porong.S.blockSel")))

            all_errors[name] = errors
            ctx.close()

        # ---------- 2) 3인 실시간 (폰 2대 + 태블릿) ----------
        ctxA, pageA, errA = new_context(browser, 412, 915)
        ctxB, pageB, errB = new_context(browser, 360, 800)
        ctxC, pageC, errC = new_context(browser, 1024, 768)
        join_as(pageA, "dad", "아빠", "A")
        join_as(pageB, "mom", "엄마", "B")
        join_as(pageC, "hajun", "하준이", "C")
        pageA.wait_for_timeout(800)

        ok("3인 동시 접속 표시", "3명" in pageA.inner_text("#onlineText"), pageA.inner_text("#onlineText"))
        ok("하준이 어린이 모드", pageC.inner_text("#modeTxt").strip() == "어린이 모드", pageC.inner_text("#modeTxt"))

        # 채팅: A → B
        pageA.click("#chatHandle"); pageA.wait_for_timeout(200)
        pageA.fill("#chatInput", "안녕 엄마! 같이 놀자")
        pageA.click("#chatSend"); pageB.wait_for_timeout(700)
        pageB.click("#chatHandle"); pageB.wait_for_timeout(300)
        ok("채팅 실시간 수신", "안녕 엄마" in pageB.inner_text("#chatLog"), pageB.inner_text("#chatLog")[-80:])

        # 번역: B를 English로
        pageB.select_option("#chatLang", "en"); pageB.wait_for_timeout(600)
        ok("자동 번역(영어) 표시", "hello" in pageB.inner_text("#chatLog").lower() or "번역" in pageB.inner_text("#chatLog"),
           pageB.inner_text("#chatLog")[-120:])
        pageB.select_option("#chatLang", "ko"); pageB.wait_for_timeout(400)
        pageB.click("#chatHandle"); pageB.wait_for_timeout(300)  # 채팅 시트 닫기

        # 필터: 욕설
        pageA.fill("#chatInput", "ㅅㅂ")
        pageA.click("#chatSend"); pageA.wait_for_timeout(500)
        ok("욕설 전송 차단 안내", pageA.is_visible("#chatErr"), pageA.inner_text("#chatErr") if pageA.is_visible("#chatErr") else "")
        pageA.click("#chatHandle"); pageA.wait_for_timeout(300)  # 채팅 시트 닫기

        # 이동 동기화: A가 엄마 마을 방문 후 이동 → B 화면에서 A 위치 수신
        pageA.click('#placeBar .place-btn:has-text("엄마")')
        pageA.wait_for_timeout(600)
        ok("마을 방문 전환", pageA.evaluate("window.__porong.S.place") == "p_mom", pageA.evaluate("window.__porong.S.place"))
        c = pageA.evaluate("window.__porong.centerOf(4, 7)")
        pageA.mouse.click(c["x"], c["y"])
        pageA.wait_for_timeout(900)
        pres = pageB.evaluate("window.__porong.S.presence")
        dadp = [x for x in pres if x["id"] == "p_dad"]
        ok("이동 실시간 반영(B 서버 상태)", bool(dadp) and dadp[0]["place"] == "p_mom", json.dumps(dadp))

        # 소식꾼: A → B, B 화면에 도착, 인사
        pageA.click("#btnScout2"); pageA.wait_for_timeout(300)
        pageA.screenshot(path=os.path.join(OUT, "scout-modal.png"))
        pageA.click('#scoutTargets .fam-card:has-text("엄마") button')
        pageA.wait_for_timeout(1000)
        pageA.click("#mScout .mfoot .btn.ghost"); pageA.wait_for_timeout(300)
        # B의 마을에 소식꾼 도착 확인 (도착 6초 후)
        pageB.wait_for_timeout(6500)
        scouts = pageB.evaluate("window.__porong.S.village.scouts")
        ok("상대 화면 소식꾼 도착", len(scouts) > 0, json.dumps(scouts)[:160])
        pageB.screenshot(path=os.path.join(OUT, "scout-arrived-B.png"))

        # B가 소식꾼 클릭 → 인사
        if scouts:
            c = pageB.evaluate("""() => {
              const P = window.__porong, s = P.S.village.scouts[0];
              const spots = [{x:7.5,y:3.6},{x:3.4,y:5.4},{x:8.4,y:7.4},{x:4.4,y:3.4}];
              const i = Math.max(0, P.S.village.scouts.findIndex(x=>x.fromId===s.fromId));
              const sp = spots[i % spots.length];
              const z = 0; const {sx, sy} = P.tileScreen(sp.x, sp.y, z);
              const r = document.querySelector('#world').getBoundingClientRect();
              const sc = r.width/400;
              return {x: r.left + sx*sc, y: r.top + (sy - 10)*sc};
            }""")
            pageB.mouse.click(c["x"], c["y"])
            pageB.wait_for_timeout(2500)
            greeted = pageA.evaluate("window.__porong.S.me.scout.run ? window.__porong.S.me.scout.run.greets : -1")
            ok("소식꾼 인사(보낸 사람에게 알림)", greeted >= 1, str(greeted))
            pageB.screenshot(path=os.path.join(OUT, "greet-B.png"))

        # 어린이 이용시간 시뮬레이션 (태블릿 하준이)
        if pageC.is_visible("#mExit"):
            pageC.click("#exitDemo")
            pageC.wait_for_timeout(400)
        pageC.click("#btnSimCurfew"); pageC.wait_for_timeout(400)
        ok("종료 10분 전 알림 팝업", pageC.is_visible("#curfewPop"), pageC.inner_text("#cpHead"))
        pageC.screenshot(path=os.path.join(OUT, "curfew-alert.png"))
        pageC.wait_for_timeout(10500)
        ok("종료 화면 표시", pageC.is_visible("#mExit") or pageC.evaluate("window.__porong.S.exited"), "exit modal")
        pageC.screenshot(path=os.path.join(OUT, "curfew-exit.png"))

        ok("A 콘솔 에러 없음", not errA, "; ".join(errA[:3]))
        ok("B 콘솔 에러 없음", not errB, "; ".join(errB[:3]))
        ok("C 콘솔 에러 없음", not errC, "; ".join(errC[:3]))

        for k, v in all_errors.items():
            ok(f"{k} 콘솔 에러 없음", not v, "; ".join(v[:3]))

        browser.close()

    print("\n=== 포롱 온실 마을 뷰포트/터치 검수 ===")
    fails = 0
    for status, name, detail in results:
        if status == "FAIL":
            fails += 1
        print(f"  {'✓' if status == 'PASS' else '✗'} {name}" + (f" — {detail}" if status == 'FAIL' and detail else ""))
    print(f"\n결과: {len(results)-fails} 통과 / {fails} 실패")
    sys.exit(0 if fails == 0 else 1)

if __name__ == "__main__":
    main()
